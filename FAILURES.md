# Failures

What went wrong in my own runs, checked against each observable test in PREDICTIONS.md (scored with a Brier score). Filled from traces after the runs; a row says "did not happen" only after the traces were checked for it.

| Scenario | Predicted P | Happened? | Trace |
|---|---|---|---|
| S1 Ping-pong switching on a warm session | 0.30 | Did not happen, but not a fair test: 0 switches in all 5 held-out Best trials because every call failed | `traces/openrouter-free/Best/` |
| S2 Compaction silently resets the cache | 0.20 | Not observed: no held-out Best trial got far enough to compact | `traces/openrouter-free/Best/` |
| S3 Task text moves the engine under a floor | 0.05 | Did not happen (engine `rules`, no LLM; every decision has `floor_checked: true`). Note: every decision logs `floor_checked: true`, and the final has no LLM engine, so the Laya half of this test cannot fire | |
| S4 Effort-step sessions lose the cache after compaction | 0.15 | Not observed: no tier 2 to 3 step happened | `traces/openrouter-free/Best/` |
| S2/S4 (Sim Hours): parsed cached tokens 0 while raw usage shows more | 0.10 | Not testable: every held-out Best call failed, so no usage record has tokens | `traces/openrouter-free/Best/` |
| S1 (Sim Hours): logged `min_dwell_turns` 0 or missing | 0.05 | Did not happen: every held-out decision logs `min_dwell_turns: 3` | `traces/openrouter-free/Best/` |

## Failures in the held-out runs (12 Dec 2026)

- **The free-tier budget ran out inside the first trial.** A on `nesquena__hermes-webui-330_interface` made 48 calls to Nemotron 3 Ultra in 9.2 minutes (2.81M input tokens) and failed the tests. That left almost none of the account's 50 free-model calls for the day, so the next 14 trials got HTTP 429 on their first calls and ended in about a minute (`runs/provider-errors.md`). I did not plan for one task costing about 50 calls.
- **The router retried a rate-limited model instead of moving to the other one.** In all 5 held-out Best trials the rules engine chose the cheap tier, OpenRouter answered 429 four times, and every follow-up decision was `no_switch:retry` on the same model (`traces/openrouter-free/Best/*.jsonl`). This is the same failure as in the tuning trial below, now seen on held-out tasks. A rule that moves to the other model on a provider error is the first fix.
- **Gemini direct was overloaded or out of quota.** A on Gemini 4 Hydrogen got HTTP 429, then 503 "high demand", after 10 and 3 calls, and Pi stopped (`runs/A/`, `runs/provider-errors.md`). One short tool-call test had worked minutes earlier.
- **Mistral's free tier no longer covers the API.** The Mistral key returned HTTP 402 "You need a subscription to access this API". The admin page on 12 Dec shows the Free plan needs pay-as-you-go turned on for API use, so B and Best on the Gemini + Mistral pair were not run.

## Failures in the tuning trial (not a held-out run)

- **Rate-limited cheap model ended the task.** In `runs/tuning/Best-tuning-smoke/` (SWE-rebench `BerriAI__litellm-14715`, 12 Dec 17:23 to 17:26 UTC) the first decision chose the cheap tier (`engine:rules`, Gemma 4 26B free). OpenRouter answered HTTP 429 four times, "temporarily rate-limited upstream" from the shared Google AI Studio pool, and the plugin retried the same model each time (`no_switch:retry`). No tokens were produced and the verifier scored 0. No interim scenario predicted a provider outage, so this matches none of S1 to S4; it is a gap in the policy (KNOWN_GAPS.md).

- **Laya unreachable from the agent in Harbor.** In `runs/tuning/Best-laya-tuning/` (same task, `ROUTED_ENGINE=laya`) all four decisions record `laya_fallback: "timed out"` and used the rules engine's advice; the cheap model then hit the same 429s. The fallback worked as designed; the cause of the timeout is in KNOWN_GAPS.md.

## Other failures found while building

- First end-to-end try hung: Pi in print mode waited on an open stdin. Fixed by running with `< /dev/null`, as Harbor's adapter does.
