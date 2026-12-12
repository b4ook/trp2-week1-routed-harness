# Claims

Each claim says how sure I am and what backs it. A claim with no run behind it says so.

| Claim | Confidence | Evidence |
|---|---|---|
| A routing decision takes effect on the next LLM call, not the next user turn | High | `scripts/next-call-check.sh` against a local mock: 4 of 4 calls reached the decided model, including the call right after a switch (`traces/selftest-mock/RESULT.txt`, `mock-requests.jsonl`) |
| The plugin loads in Pi 1.8.0 inside a Harbor 0.28.0 trial, through `harbor_ext.routed_pi:RoutedPi` | High | `runs/tuning/Best-tuning-smoke/*/agent/routed-harness/decisions.jsonl`, first line (`plugin_loaded`, `pi_version` 1.8.0, `takeover` true); tuning task, not held-out |
| The Laya sidecar answers within the engine's timeout on the VPS | Medium (three probe calls) | `traces/laya-probe/RESULT.txt`: about 1.6 s per call on one CPU thread |
| No engine can route below a floor | High | Floors run last in `src/decide.ts`; unit test "floor: applies after the engine" |
| The three engines swap with no policy change; `rules` and `logistic` call no LLM | High | `ROUTED_ENGINE`; unit test "engines: the no-LLM engines run without an LLM" |
| Laya's advice cannot go below a floor, and a Laya abstain, error or timeout falls back to the rules engine | High for the code path (unit tests against a stand-in server); not yet seen in a Harbor trial | unit tests "laya: …"; `src/engines/laya.ts` |
| Every switch is priced before it happens, and reported usage is logged after | High for the code path, untested on the real provider | `estimate` on every switching `decision` record; `usage` records with raw usage |
| A policy change can be replayed on past traces without model calls | High | `scripts/replay.ts` on the mock trace: 4 decisions, 0 changed under the same policy |
| Best costs less than A at a similar pass rate | **Not supported** | 17 held-out trials ran, 0 passed, and 16 of 17 were stopped by free-tier limits before real work (RESULTS.md). The runs cannot answer this |
| The plugin loads in Harbor on held-out tasks | High | `plugin_loaded` in all 5 held-out Best traces, `traces/openrouter-free/Best/` |
| On a provider 429 the router keeps retrying the same model | High (observed) | Every held-out Best trace: `no_switch:retry` after each 429 |
| The minimum dwell and payback rules prevent ping-pong switching | Untested on real tasks | Unit tests only; PREDICTIONS gives 0.30 that it still happens |
