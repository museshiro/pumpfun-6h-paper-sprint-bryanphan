# Pump.fun 6H Paper Sprint — Two-Tier Burst Sniper

[![Pump.fun 6H Paper Sprint](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![Rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/museshiro/pumpfun-6h-paper-sprint-bryanphan/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![Reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/museshiro/pumpfun-6h-paper-sprint-bryanphan/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)

Entry for the [Pump.fun 6H Paper Sprint: Free Entry, Top 10 Paid](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e) competition on [make.fun](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e).

## What it does

A deterministic paper-trading bot for the `pumpfun-replay` template. It trades 10 SOL
of paper money on a 6-hour replay of pump.fun bonding-curve events, ranked by net PnL.

Two tiers, one idea: most pump.fun coins die within minutes; the ones that pay are
launches whose opening tape already looks like real demand.

- **Tier A** buys a real ticket on a confirmed burst: 8–25 trades in, price up
  ≥ +150% from create, ≥ 80% buys, ≥ 3 distinct buyers, ≥ 0.3 SOL bought, real
  reserve ≥ 2 SOL, creator bought modestly and hasn't sold. Staged exits: half at
  +20%, full take-profit +25%, stop-loss −5%, trailing stop armed at +15%.
- **Tier B** buys a 0.015 SOL ticket on a weaker but still buy-heavy tape (+50%,
  ≥ 70% buys) so the entry holds round trips on enough coins in a short 6-hour
  final window. It costs ~0.0005 SOL per coin on dev data.

Fully deterministic: no clock, no randomness, no network. Two runs of the same data
produce byte-identical action logs.

## Results (dev window, `grade-local`)

**+0.851 SOL** net PnL (90% interval +0.203 .. +1.485 SOL), 205 fills over 95 coins,
95 round trips, win rate 38.9%, max drawdown 0.030. Without the top 3 coins:
+0.44 SOL. At 2x fees: +0.601 SOL. Guardrails met (95 qualifying coins).
Stress test over 20 rebuilt copies of the dev window: median +0.21 SOL, p10 −0.71,
p90 +0.48, 6 of 20 copies lost money — the dev score leans on this window's own
coins, so treat the median as the honest expectation for fresh data. Determinism
verified: the L1 regrade reproduced the action log byte for byte. See `STRATEGY.md`
for the full parameters.

## Layout

- `main.ts` — entrypoint (`node main.ts`, run by the grader).
- `strategy.ts` — the strategy.
- `vendor/makefun-bot.ts` — the kit's SDK shim, byte-identical.
- `tools/` — local research tooling (simulator, sweeps); not part of the entry.
- `STRATEGY.md` — parameters, backtest results, robustness notes.

## License

MIT — see `LICENSE`.
