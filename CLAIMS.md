# Claims

Each claim says how sure I am and what backs it. A claim with no run behind it says so.

| Claim | Confidence | Evidence |
|---|---|---|
| A routing decision takes effect on the next LLM call, not the next user turn | High | `scripts/next-call-check.sh` against a local mock: 4 of 4 calls reached the decided model, including the call right after a switch (`traces/selftest-mock/RESULT.txt`, `mock-requests.jsonl`) |
| The plugin loads in Pi 1.8.0 and its `plugin_loaded` record names the Pi version | High for plain Pi, not yet shown in Harbor | `traces/selftest-mock/decisions.jsonl`, first line |
| No engine can route below a floor | High | Floors run last in `src/decide.ts`; unit test "floor: applies after the engine" |
| The two engines swap with no policy change, and neither calls an LLM | High | `ROUTED_ENGINE`; unit test "engines: both engines run without an LLM" |
| Every switch is priced before it happens, and reported usage is logged after | High for the code path, untested on the real provider | `estimate` on every switching `decision` record; `usage` records with raw usage |
| A policy change can be replayed on past traces without model calls | High | `scripts/replay.ts` on the mock trace: 4 decisions, 0 changed under the same policy |
| Best costs less than A at a similar pass rate | **Not supported yet** | No runs. RESULTS.md will say what the runs show, either way |
| The minimum dwell and payback rules prevent ping-pong switching | Untested on real tasks | Unit tests only; PREDICTIONS gives 0.30 that it still happens |
