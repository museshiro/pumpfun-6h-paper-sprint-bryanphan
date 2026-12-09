# Strategy: Two-Tier Burst Sniper

Paper-trading bot for the Pump.fun 6H Paper Sprint (`agent-fun/replay/v2`). It trades
10 SOL of paper money on a replay of pump.fun bonding-curve events. Everything is
deterministic: no clock, no randomness, no network, no I/O outside the harness protocol.
Two runs of the same data produce byte-identical action logs.

## Idea

Most pump.fun coins die within minutes. The ones that pay are launches whose opening
tape already looks like real demand, not a creator cluster. The bot watches every coin
from its `CreateEvent` and only buys inside the coin's first 40 trades, when the tape
can still be read cheaply.

## Tier A — the money tier

A real ticket on a confirmed burst. All conditions must hold at decision time:

| Parameter | Value | Meaning |
|---|---|---|
| `minTradesA` / `entryTradesA` | 8–25 trades | decide only once the tape has shape, only in the first 25 trades |
| `maxAgeSlotsA` | 2400 slots | no stale launches |
| `minRunupBpsA` | 25_000 (+150%) | price at least 2.5x the create price |
| `minBuyShareBpsA` | 8_000 (80%) | at least 80% of trades so far are buys |
| `minBuyersA` | 3 | at least 3 distinct non-creator buyers |
| `minBuyVolumeLamportsA` | 0.3 SOL | at least 0.3 SOL bought by others |
| `minRealSolLamportsA` | 2 SOL | real reserve at least 2 SOL |
| `maxDevBuyLamportsA` | 1.5 SOL | creator's own create-slot buys at most 1.5 SOL |
| `maxSellRatioBpsA` | 2_500 (25%) | others' sells at most 25% of others' buys |
| `maxBigSellBpsA` | 500 (5%) | no single non-creator sell above 5% of reserve |
| `skipDevSoldA` | true | skip when the creator has sold |

Stake: 0.3 SOL, +0.1 SOL when early buy volume reaches 1 SOL; every buy is capped
at 1% of the real reserve (the harness cap), minimum buy 0.01 SOL. One buy per mint,
at most 5 open positions.

Exits (Tier A): sell half at +20% (bank the burst); full take-profit at +25%;
stop-loss at −5%; trailing stop armed at +15% with a 15% give-back; time-stop after
150 slots; exit at once when the creator sells; exit when no trade hits the coin for
900 slots.

## Tier B — the coverage tier

A 0.015 SOL ticket on a weaker but still buy-heavy
tape: at least 10 trades, +50% run-up, at least 70% buys, at least 2 distinct
buyers, at least 0.1 SOL bought, reserve at least 3 SOL, same dev/sell filters
(looser: sell ratio 50%, big sell 10%). Exits: +8% take-profit, −5% stop-loss,
120-slot time-stop, exit on creator sell. At most 2 Tier B positions open at once,
so Tier A always has room.

Why a second tier: the final window is only 6 hours, roughly a quarter of the dev
window's coins. The entry must hold round trips of at least 0.01 SOL on at least
20 coins there. Tier B costs about 0.0005 SOL per coin on dev data and buys the
guardrail margin.

## Backtest (dev data)

Tuned with the kit's local simulator (`tools/sim.ts`, an independent re-implementation
of the replay model) and verified with the kit CLI `grade-local` on the dev window
(`--driver process --worktree`, 2026-12-09).

**`grade-local` (authoritative):**

- Net PnL: **+0.851 SOL** (return +8.5%), 90% bootstrap interval **+0.203 .. +1.485 SOL**
- Trading: **205 fills over 95 coins, 95 round trips**, win rate 38.9%,
  max drawdown **0.030**
- Top 3 coins made 30% of the gains; without them net PnL is **+0.44 SOL**
- Fees: 0.220 SOL curve + 0.022 SOL tx; **at 2x fees net PnL +0.601 SOL**
- Guardrails: **met** — 95 coins hold a round trip of at least 0.01 SOL, drawdown ok
- Determinism: **L1 regrade reproduced byte for byte** (two executions identical)
- Stress (20 block surrogates of the dev window): median **+0.21 SOL**,
  p10 **−0.71**, p90 **+0.48**; 6 of 20 copies lost money; the dev score sits above
  all 20 copies, so it leans on this window's own coins — the median, not the dev
  score, is the honest expectation for fresh 6-hour data

**Local simulator (same defaults):** net +0.855 SOL, 205 fills, 95 coins, max
drawdown 0.030, +0.440 SOL excluding the top 3 coins, +0.697 SOL at 2x fees,
halves +0.055 / +0.799 SOL. The simulator tracks the real grader to within
0.005 SOL on net PnL.

## Robustness notes

- The tight −5% stop-loss is what makes the median coin survive: looser stops let
  losers bleed while winners are capped by the take-profit. With a −10% stop the
  same entry set loses money on dev data.
- The run-up threshold peaks around +150%: looser lets in too many fading bursts,
  tighter starves the coin count.
- The two halves of the dev window disagree (the first half is much colder), so the
  dev net is not a forecast for the final 6-hour window — the stress test in the
  grade-local report is the honest spread.
- Sizing is capped by the harness at 1% of real reserve, so the ticket is usually
  the reserve cap, not the nominal stake; the bot never risks more than a few
  percent of capital on one coin.

## Files

- `main.ts` — entrypoint: wires the strategy into the harness shim.
- `strategy.ts` — the strategy (two tiers, all parameters in `DEFAULT_PARAMS`).
- `vendor/makefun-bot.ts` — byte-identical copy of the kit's `sdk/ts/makefun-bot.ts`.
- `tools/sim.ts`, `tools/sweep.ts` — local research tooling (not part of the entry).
