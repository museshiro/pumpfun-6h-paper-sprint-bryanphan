// Burst sniper for the pump.fun bonding-curve replay (agent-fun/replay/v2).
//
// Two tiers, one idea: most pump.fun coins die within minutes; the ones that pay are the
// launches whose opening tape already looks like real demand, not a creator cluster. This
// bot watches every coin from its CreateEvent and only ever buys inside the coin's first
// 40 trades, when the tape can still be read cheaply.
//
// Tier A (the money tier) buys a real ticket on a confirmed burst: at least 8 trades in,
// price up >= +150% from create, >= 80% of trades buys, >= 3 distinct non-creator buyers,
// >= 0.3 SOL bought, a real reserve >= 2 SOL, a creator who bought in modestly and has
// not sold, and no big early dump. One buy per mint, at most 5 positions. Exits are
// staged: half leaves at +20%, the rest rides a +25% take-profit, a -5% stop-loss and a
// trailing stop armed at +15% (15% give-back); losers are cut fast and anything held
// 150 slots is closed.
//
// Tier B (the coverage tier) buys a 0.02 SOL ticket on a weaker but still buy-heavy tape
// (>= 10 trades, +50% run-up, >= 70% buys, >= 0.1 SOL bought, reserve >= 3 SOL). It
// exists because the final window is only 6 hours: the entry must hold round trips on at
// least 20 coins there, and a 6-hour window holds roughly a quarter of the dev window's
// coins. Tier B costs about 0.0005 SOL per coin (measured on dev data) and buys the
// guardrail margin; at most 2 Tier B positions are open at once so Tier A always has room.
//
// Pure function of the batches it is fed: no clock, no randomness, no I/O, no network.
// Iteration is only over insertion-ordered maps fed by the batch stream, so two runs of
// the same data produce byte-identical action logs.

import { BPS, type Batch, type BotState, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  // ---- Tier A: confirmed burst, full ticket ----
  /** First N trades of a coin are the only ones that can trigger a Tier A buy. */
  entryTradesA: number;
  /** Fewest trades seen before a Tier A buy may be decided. */
  minTradesA: number;
  /** Oldest age (slots since create) at which a Tier A buy may still be decided. */
  maxAgeSlotsA: number;
  /** Price now over create price, in bps of the ratio (17_500 = price x1.75, i.e. +75%). */
  minRunupBpsA: number;
  /** Buys as a share of trades seen so far, in bps (8_000 = 80%). */
  minBuyShareBpsA: number;
  /** Distinct non-creator buyers seen before entry, at least. */
  minBuyersA: number;
  /** Lamports bought by others before entry, at least. */
  minBuyVolumeLamportsA: number;
  /** Lamports bought by others before entry, at least, for the bigger ticket. */
  strongBuyVolumeLamportsA: number;
  /** Real SOL reserve (lamports) at decision time, at least. */
  minRealSolLamportsA: number;
  /** Creator's own buys in the create slot, at most. */
  maxDevBuyLamportsA: number;
  /** Lamports sold by others, as bps of lamports bought by others, at most. */
  maxSellRatioBpsA: number;
  /** Largest single non-creator sell seen, as bps of the real reserve before it, at most. */
  maxBigSellBpsA: number;
  /** Skip the coin when the creator has sold before entry. */
  skipDevSoldA: boolean;
  /** Base ticket per coin (lamports); each buy is still capped at 1% of real reserve. */
  baseStakeLamportsA: number;
  /** Extra ticket when the early buy volume reaches strongBuyVolumeLamportsA. */
  strongStakeBonusLamportsA: number;
  /** Smallest single buy worth paying the tx fee for. */
  minBuyLamportsA: number;
  /** Slippage allowed on buys (bps). */
  buySlippageBpsA: number;
  /** First take-profit: sell tp1PartBps of the position once it is worth tp1Bps over cost. */
  tp1BpsA: number;
  tp1PartBpsA: number;
  /** Exit when the position is worth this much over its cost (bps). */
  tpBpsA: number;
  /** Exit when the position is worth this much under its cost (bps). */
  slBpsA: number;
  /** Trailing stop: once up at least trailArmBps, exit on a fall of trailBps from best value. */
  trailArmBpsA: number;
  trailBpsA: number;
  /** Exit after holding this many slots. */
  maxHoldSlotsA: number;
  /** Exit when the creator sells while held (and had not sold before we opened). */
  exitOnDevSellA: boolean;
  /** Exit when no trade has hit the coin for this many slots. */
  staleSlotsA: number;
  // ---- Tier B: coverage tier, 0.02 SOL ticket ----
  /** Most Tier B positions open at once (Tier A always has room). */
  maxOpenB: number;
  /** First N trades that can trigger a Tier B buy. */
  entryTradesB: number;
  /** Fewest trades seen before a Tier B buy may be decided. */
  minTradesB: number;
  /** Oldest age (slots since create) at which a Tier B buy may still be decided. */
  maxAgeSlotsB: number;
  /** Price now over create price, in bps of the ratio (15_000 = +50%). */
  minRunupBpsB: number;
  /** Buys as a share of trades seen so far, in bps (7_000 = 70%). */
  minBuyShareBpsB: number;
  /** Distinct non-creator buyers seen before entry, at least. */
  minBuyersB: number;
  /** Lamports bought by others before entry, at least. */
  minBuyVolumeLamportsB: number;
  /** Real SOL reserve (lamports) at decision time, at least. */
  minRealSolLamportsB: number;
  /** Creator's own buys in the create slot, at most. */
  maxDevBuyLamportsB: number;
  /** Lamports sold by others, as bps of lamports bought by others, at most. */
  maxSellRatioBpsB: number;
  /** Largest single non-creator sell seen, as bps of the real reserve before it, at most. */
  maxBigSellBpsB: number;
  /** Skip the coin when the creator has sold before entry. */
  skipDevSoldB: boolean;
  /** Tier B ticket (lamports); still capped at 1% of real reserve. */
  stakeLamportsB: number;
  /** Slippage allowed on buys (bps). */
  buySlippageBpsB: number;
  /** Exit when the position is worth this much over its cost (bps). */
  tpBpsB: number;
  /** Exit when the position is worth this much under its cost (bps). */
  slBpsB: number;
  /** Exit after holding this many slots. */
  maxHoldSlotsB: number;
  /** Exit when the creator sells while held (and had not sold before we opened). */
  exitOnDevSellB: boolean;
}

export const DEFAULT_PARAMS: Params = {
  entryTradesA: 25,
  minTradesA: 8,
  maxAgeSlotsA: 2400,
  minRunupBpsA: 25_000,
  minBuyShareBpsA: 8_000,
  minBuyersA: 3,
  minBuyVolumeLamportsA: 300_000_000,
  strongBuyVolumeLamportsA: 1_000_000_000,
  minRealSolLamportsA: 2_000_000_000,
  maxDevBuyLamportsA: 1_500_000_000,
  maxSellRatioBpsA: 2_500,
  maxBigSellBpsA: 500,
  skipDevSoldA: true,
  baseStakeLamportsA: 300_000_000,
  strongStakeBonusLamportsA: 100_000_000,
  minBuyLamportsA: 10_000_000,
  buySlippageBpsA: 10_000,
  tp1BpsA: 2_000,
  tp1PartBpsA: 5_000,
  tpBpsA: 2_500,
  slBpsA: 500,
  trailArmBpsA: 1_500,
  trailBpsA: 1_500,
  maxHoldSlotsA: 150,
  exitOnDevSellA: true,
  staleSlotsA: 900,
  maxOpenB: 2,
  entryTradesB: 40,
  minTradesB: 10,
  maxAgeSlotsB: 2400,
  minRunupBpsB: 15_000,
  minBuyShareBpsB: 7_000,
  minBuyersB: 2,
  minBuyVolumeLamportsB: 100_000_000,
  minRealSolLamportsB: 3_000_000_000,
  maxDevBuyLamportsB: 1_500_000_000,
  maxSellRatioBpsB: 5_000,
  maxBigSellBpsB: 1_000,
  skipDevSoldB: true,
  stakeLamportsB: 15_000_000,
  buySlippageBpsB: 10_000,
  tpBpsB: 800,
  slBpsB: 500,
  maxHoldSlotsB: 120,
  exitOnDevSellB: true,
};

interface Coin {
  mint: Pubkey;
  createSlot: number;
  creator: Pubkey;
  /** Create-time reserves: the run-up is measured against them. */
  vq0: bigint;
  vt0: bigint;
  devBuy: bigint;
  trades: number;
  buys: number;
  buyers: Set<Pubkey>;
  bought: bigint;
  soldByOthers: bigint;
  bigSellBps: bigint;
  devSold: boolean;
  lastTradeSlot: number;
  /** A buy of either tier was already sent for this mint. */
  boughtOnce: boolean;
  /** Never buy it again (exited, or aged out of every entry window). */
  done: boolean;
  complete: boolean;
}

interface Held {
  tier: 1 | 2;
  openedSlot: number;
  txPaid: bigint;
  best: bigint;
  devSoldAtOpen: boolean;
  tookTp1: boolean;
}

export interface Strategy {
  onBatch(state: BotState, batch: Batch): OrderInput[];
}

/** Curve fees charged on a sale (protocol 95 + creator 30 bps fallback). */
const FEE_BPS = 125n;

/** What selling `tokens` against (vq, vt) would pay after curve fees. */
function sellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - (q * FEE_BPS + BPS - 1n) / BPS;
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Strategy {
  const P = params;
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  /** Mints with a sell in flight. */
  const selling = new Set<Pubkey>();
  /** Tier of the buy in flight for a mint (deleted when its fill arrives). */
  const buyTier = new Map<Pubkey, 1 | 2>();

  function readEvents(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        coins.set(e.mint, {
          mint: e.mint,
          createSlot: e.slot,
          creator: e.creator,
          vq0: BigInt(e.virtual_quote_reserves),
          vt0: BigInt(e.virtual_token_reserves),
          devBuy: 0n,
          trades: 0,
          buys: 0,
          buyers: new Set(),
          bought: 0n,
          soldByOthers: 0n,
          bigSellBps: 0n,
          devSold: false,
          lastTradeSlot: e.slot,
          boughtOnce: false,
          done: false,
          complete: false,
        });
      } else if (e.event === 'TradeEvent') {
        const c = coins.get(e.mint);
        if (c === undefined) continue;
        const sol = BigInt(e.sol_amount);
        c.trades += 1;
        c.lastTradeSlot = e.slot;
        const isDev = e.user === c.creator;
        if (e.is_buy) {
          c.buys += 1;
          c.bought += sol;
          if (isDev && e.slot === c.createSlot) c.devBuy += sol;
          else if (!isDev) c.buyers.add(e.user);
        } else if (isDev) {
          c.devSold = true;
        } else {
          c.soldByOthers += sol;
          const rqBefore = BigInt(e.real_quote_reserves) + sol;
          if (rqBefore > 0n) {
            const bps = (sol * BPS) / rqBefore;
            if (bps > c.bigSellBps) c.bigSellBps = bps;
          }
        }
      } else {
        const c = coins.get(e.mint);
        if (c !== undefined) {
          c.complete = true;
          c.done = true;
        }
      }
    }
  }

  function hasPendingBuy(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'buy') return true;
    return false;
  }

  function hasPendingSell(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'sell') return true;
    return false;
  }

  /** Open Tier B positions (held + buys in flight). */
  function openBCount(state: BotState): number {
    let n = 0;
    for (const h of held.values()) if (h.tier === 2) n += 1;
    for (const [mint, t] of buyTier) if (t === 2 && !held.has(mint) && hasPendingBuy(state, mint)) n += 1;
    return n;
  }

  return {
    onBatch(state, batch) {
      readEvents(batch);
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) {
        marks.set(m.mint, { vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });
      }

      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) {
          held.delete(f.mint);
          selling.delete(f.mint);
          continue;
        }
        const h = held.get(f.mint);
        if (f.status !== 'rejected' && h !== undefined) h.txPaid += BigInt(f.tx_fee_lamports);
        if (f.side === 'buy' && f.status === 'filled' && h === undefined) {
          held.set(f.mint, {
            tier: buyTier.get(f.mint) ?? 1,
            openedSlot: f.slot,
            txPaid: BigInt(f.tx_fee_lamports),
            best: 0n,
            devSoldAtOpen: coins.get(f.mint)?.devSold ?? false,
            tookTp1: false,
          });
        }
        if (f.side === 'buy') buyTier.delete(f.mint);
      }
      for (const mint of [...selling]) if (!hasPendingSell(state, mint)) selling.delete(mint);
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !hasPendingBuy(state, mint)) held.delete(mint);
      }

      // Exits first: a position that must leave gets its sell before any new buy.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;
        const c = coins.get(mint);
        let h = held.get(mint);
        if (h === undefined) {
          h = { tier: 1, openedSlot: state.slot, txPaid: tx, best: 0n, devSoldAtOpen: c?.devSold ?? false, tookTp1: false };
          held.set(mint, h);
        }
        let mk = marks.get(mint);
        if (mk === undefined) {
          const cv = state.curves.get(mint);
          if (cv === undefined) continue;
          mk = { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
        }
        const value = sellValue(pos.token_amount, mk.vq, mk.vt) - tx;
        const basis = pos.cost_lamports + h.txPaid;
        if (value > h.best) h.best = value;
        if (basis <= 0n) continue;
        let exit = false;
        if (h.tier === 1) {
          // Stage 1: bank half at +20%, then let the rest run.
          if (!h.tookTp1 && value * BPS >= basis * (BPS + BigInt(P.tp1BpsA))) {
            const part = (pos.token_amount * BigInt(P.tp1PartBpsA)) / BPS;
            if (part > 0n && part < pos.token_amount) {
              orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10_000 });
              selling.add(mint);
              h.tookTp1 = true;
              h.best = 0n;
              continue;
            }
          }
          if (value * BPS >= basis * (BPS + BigInt(P.tpBpsA))) exit = true;
          if (value * BPS <= basis * (BPS - BigInt(P.slBpsA))) exit = true;
          if (h.best * BPS >= basis * (BPS + BigInt(P.trailArmBpsA)) && value * BPS <= h.best * (BPS - BigInt(P.trailBpsA))) {
            exit = true;
          }
          if (state.slot - h.openedSlot >= P.maxHoldSlotsA) exit = true;
          if (c !== undefined) {
            if (P.exitOnDevSellA && c.devSold && !h.devSoldAtOpen) exit = true;
            if (state.slot - c.lastTradeSlot >= P.staleSlotsA) exit = true;
          }
        } else {
          // Tier B: quick in, quick out — no staging, no trailing.
          if (value * BPS >= basis * (BPS + BigInt(P.tpBpsB))) exit = true;
          if (value * BPS <= basis * (BPS - BigInt(P.slBpsB))) exit = true;
          if (state.slot - h.openedSlot >= P.maxHoldSlotsB) exit = true;
          if (c !== undefined && P.exitOnDevSellB && c.devSold && !h.devSoldAtOpen) exit = true;
        }
        if (!exit) continue;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        selling.add(mint);
        if (c !== undefined) c.done = true;
      }

      // Entries, Tier A first (it gets the position slots), then Tier B.
      let free = state.freeCashLamports() - tx * BigInt(orders.length);
      let open = state.committedPositionCount();
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete || c.boughtOnce) continue;
        const age = state.slot - c.createSlot;
        if (age > P.maxAgeSlotsA) {
          c.done = true;
          continue;
        }
        if (c.trades === 0) continue;
        if (c.trades < P.minTradesA) continue;
        if (c.trades > P.entryTradesA) continue;
        if (open >= state.hello.caps.max_open_positions) continue;
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold && P.skipDevSoldA) {
          c.done = true;
          continue;
        }
        // The burst gate: every condition must hold.
        if (c.buys * 10_000 < c.trades * P.minBuyShareBpsA) continue;
        if (c.buyers.size < P.minBuyersA) continue;
        if (c.bought < BigInt(P.minBuyVolumeLamportsA)) continue;
        if (c.devBuy > BigInt(P.maxDevBuyLamportsA)) continue;
        if (c.bought > 0n && c.soldByOthers * BPS > c.bought * BigInt(P.maxSellRatioBpsA)) continue;
        if (c.bigSellBps > BigInt(P.maxBigSellBpsA)) continue;
        const rq = curve.real_quote_reserves;
        if (rq < BigInt(P.minRealSolLamportsA)) continue;
        const runup = (curve.virtual_quote_reserves * c.vt0 * BPS) / (curve.virtual_token_reserves * c.vq0);
        if (runup < BigInt(P.minRunupBpsA)) continue;
        // Adaptive stake: strong early buy volume earns the bigger ticket.
        let stake = BigInt(P.baseStakeLamportsA);
        if (c.bought >= BigInt(P.strongBuyVolumeLamportsA)) stake += BigInt(P.strongStakeBonusLamportsA);
        const capBuy = state.maxBuyLamports(c.mint);
        const amount = stake < capBuy ? stake : capBuy;
        if (amount < BigInt(P.minBuyLamportsA)) continue;
        if (free < amount + tx) continue;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBpsA });
        buyTier.set(c.mint, 1);
        free -= amount + tx;
        c.boughtOnce = true;
        open += 1;
      }

      // Tier B: coverage buys, only while fewer than maxOpenB of them are open.
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete || c.boughtOnce) continue;
        const age = state.slot - c.createSlot;
        if (age > P.maxAgeSlotsB) continue;
        if (c.trades < P.minTradesB || c.trades > P.entryTradesB) continue;
        if (open >= state.hello.caps.max_open_positions) continue;
        if (openBCount(state) >= P.maxOpenB) break;
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold && P.skipDevSoldB) continue;
        if (c.buys * 10_000 < c.trades * P.minBuyShareBpsB) continue;
        if (c.buyers.size < P.minBuyersB) continue;
        if (c.bought < BigInt(P.minBuyVolumeLamportsB)) continue;
        if (c.devBuy > BigInt(P.maxDevBuyLamportsB)) continue;
        if (c.bought > 0n && c.soldByOthers * BPS > c.bought * BigInt(P.maxSellRatioBpsB)) continue;
        if (c.bigSellBps > BigInt(P.maxBigSellBpsB)) continue;
        const rq = curve.real_quote_reserves;
        if (rq < BigInt(P.minRealSolLamportsB)) continue;
        const runup = (curve.virtual_quote_reserves * c.vt0 * BPS) / (curve.virtual_token_reserves * c.vq0);
        if (runup < BigInt(P.minRunupBpsB)) continue;
        const capBuy = state.maxBuyLamports(c.mint);
        const amount = BigInt(P.stakeLamportsB) < capBuy ? BigInt(P.stakeLamportsB) : capBuy;
        if (amount < 10_000_000n) continue;
        if (free < amount + tx) continue;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBpsB });
        buyTier.set(c.mint, 2);
        free -= amount + tx;
        c.boughtOnce = true;
        open += 1;
      }
      return orders;
    },
  };
}
