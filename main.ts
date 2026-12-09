// Pump.fun 6H Paper Sprint entry: a burst sniper with staged exits.
// Run by the grader as `node /bot/main.ts`; the strategy lives in strategy.ts, the
// protocol in the vendored SDK shim (vendor/makefun-bot.ts, a byte-identical copy of the
// kit's sdk/ts/makefun-bot.ts).
//
// The entrypoint only wires the strategy into the harness. It writes nothing itself:
// the harness owns /output and the action log. It never deletes anything, and it
// performs no I/O beyond the stdin/stdout conversation the shim runs.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

const strategy = createStrategy(DEFAULT_PARAMS);

await runBot({
  onBatch: (state, batch) => strategy.onBatch(state, batch),
});
