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

## Other failures found while building

- First end-to-end try hung: Pi in print mode waited on an open stdin. Fixed by running with `< /dev/null`, as Harbor's adapter does.
