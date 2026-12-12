# Failures

What went wrong in my own runs, checked against each observable test in PREDICTIONS.md (scored with a Brier score). Filled from traces after the runs; a row says "did not happen" only after the traces were checked for it.

| Scenario | Predicted P | Happened? | Trace |
|---|---|---|---|
| S1 Ping-pong switching on a warm session | 0.30 | not checked yet: no runs | |
| S2 Compaction silently resets the cache | 0.20 | not checked yet: no runs | |
| S3 Task text moves the engine under a floor | 0.05 | not checked yet: no runs. Note: every decision logs `floor_checked: true`, and the final has no LLM engine, so the Laya half of this test cannot fire | |
| S4 Effort-step sessions lose the cache after compaction | 0.15 | not checked yet: no runs | |
| S2/S4 (Sim Hours): parsed cached tokens 0 while raw usage shows more | 0.10 | not checked yet: compare `usage.cached_tokens` with `raw_usage` in each record | |
| S1 (Sim Hours): logged `min_dwell_turns` 0 or missing | 0.05 | not checked yet; the loader rejects a missing field, and every decision logs the value | |

## Failures in the tuning trial (not a held-out run)

- **Rate-limited cheap model ended the task.** In `runs/tuning/Best-tuning-smoke/` (SWE-rebench `BerriAI__litellm-14715`, 12 Dec 17:23 to 17:26 UTC) the first decision chose the cheap tier (`engine:rules`, Gemma 4 26B free). OpenRouter answered HTTP 429 four times, "temporarily rate-limited upstream" from the shared Google AI Studio pool, and the plugin retried the same model each time (`no_switch:retry`). No tokens were produced and the verifier scored 0. No interim scenario predicted a provider outage, so this matches none of S1 to S4; it is a gap in the policy (KNOWN_GAPS.md).

- **Laya unreachable from the agent in Harbor.** In `runs/tuning/Best-laya-tuning/` (same task, `ROUTED_ENGINE=laya`) all four decisions record `laya_fallback: "timed out"` and used the rules engine's advice; the cheap model then hit the same 429s. The fallback worked as designed; the cause of the timeout is in KNOWN_GAPS.md.

## Other failures found while building

- First end-to-end try hung: Pi in print mode waited on an open stdin. Fixed by running with `< /dev/null`, as Harbor's adapter does.
