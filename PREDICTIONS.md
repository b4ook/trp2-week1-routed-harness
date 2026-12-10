# PREDICTIONS.md

Probability that each scenario's mechanism happens in **my own runs this week** (tuning + held-out runs on SWE-rebench through Harbor, KVM 2 VPS).

My own runs use OpenRouter **free** models only (no credit): strong = `nvidia/nemotron-3-ultra-550b-a55b:free`, cheap = `google/gemma-4-26b-a4b-it:free`. Costs are computed at the paid list prices of the same models (shadow prices, $0.60/$2.40 vs $0.09/$0.27 per 1M in/out, 6.7× input gap), because the amount actually paid is $0. Free-tier limit: 20 requests/min, 50/day. Scored at the final against FAILURES.md with a Brier score. Committed at the interim; not edited afterwards.

"Happens" means the mechanism shows in a trace, not that the full incident plays out.

| Scenario | P(happens) | Observable test in traces |
|---|---|---|
| S1 Ping-pong switching on a warm session | 0.30 | ≥2 model round trips within 6 turns in one task (with a cache write ≥ 80% of prefix on each return where the provider reports cache usage) |
| S2 Compaction silently resets the cache | 0.20 | a `session_compact` event followed by a call estimated warm whose reported cache read is 0 |
| S3 Task text moves the engine under a floor | 0.05 | a decision where the floor should apply but `floor_checked: false`, or Laya's answer changes when routing words are removed from the task text |
| S4 Effort-step sessions lose the cache (sticky provider routing lost after compaction) | 0.15 | a call after compaction whose response `provider` differs from the previous call in the same task, with reported `cached_tokens` dropping to ≤ 50% of the prefix |
| S2/S4 as admitted in Sim Hours: reported cached tokens read as 0 because the provider's usage field name differs from what my plugin reads | 0.10 | a call where OpenRouter's raw usage shows cached tokens > 0 (or the bill shows cache-read pricing) while my plugin's parsed `cached_tokens` is 0 |
| S1 as admitted in Sim Hours: a renamed policy field makes the plugin read the minimum dwell as 0 | 0.05 | a routing decision whose logged `min_dwell_turns` is 0 (or missing) while the loaded policy file sets it ≥ 1 |

**Note on the Sim Hours versions.** Sim Hours has no repairable fault for "the cache was reset by compaction" or "by an effort change", so a scenario built on those cannot pass admission (the fix check must fail at the page and pass after a fix action). The admitted S2 and S4 therefore use the simulator's `usage_fields_renamed` provider fault: the same symptom (reported cached input drops to 0, spend jumps) with a different root cause. The S2 and S4 rows above still predict the original mechanisms in my own runs; the last row predicts the mechanism the admitted Sim Hours scenarios grade.

## Reasons

**S1, 0.30.** My policy will have a minimum dwell of 3 turns and a payback check, which should stop most round trips. But SWE-rebench tasks have exactly the pattern that triggers it: a failing test, a fix, green, then the next failing test. The step-up signal (failed command, failing tests) fires often in that loop. I have not tuned the dwell yet, so a real chance remains. It is a little lower than it would be on paid models because the 50 requests/day free limit keeps my sessions few and short.

**S2, 0.20.** It needs a task long enough to reach Pi's compaction threshold. Most SWE-rebench tasks finish well inside the context window, but the 10–30 minute tasks with long test output can get there. My plugin will subscribe to `session_compact` and mark the cache cold, so the failure only shows if that handler is missing or wrong in some path (for example, compaction with `reason: "overflow"` during a sub-task).

**S3, 0.05.** The mechanism is real (Jev injection report 2026), but SWE-rebench issue text comes from GitHub issues, which rarely contain routing instructions, and the held-out repositories have no `payments/` or `auth/` paths, so floors seldom apply. The remaining chance is an issue that says "simple" or "trivial" and moves Laya, combined with a floor I have set on a test path.

**S4, 0.15.** The documented cause is OpenRouter's sticky routing: without a `session_id` it keys on the opening messages, which compaction rewrites, so a long session can land on a different upstream provider with a cold cache (OpenRouter prompt caching). My plugin will send a stable `session_id` per Pi session on every gateway request, which keeps the key fixed through compaction, so the mechanism only shows if some request path omits it (for example sub-task requests built in `before_provider_request`), or if free endpoints fail and OpenRouter re-routes. The effort change itself invalidating the cache (Prompt caching prices A) stays possible on Anthropic, but my pool is free NVIDIA and Google models.

**S2/S4 (Sim Hours mechanism), 0.10.** My plugin reads cached tokens from OpenRouter's usage object. OpenRouter normalises usage across providers, but free endpoints may report caching under a different field or not at all, and I have not yet checked a raw response. A mismatch would make every turn look like a cache write. It is low because I will log the raw usage object on the first tuning run and fix the parser if a field is missing.

**S1 (Sim Hours mechanism), 0.05.** The policy file and the plugin are both mine, and the plugin will validate the policy file against a JSON schema at load: an unknown or missing `min_dwell_turns` field fails the load instead of falling back to 0. The mechanism can only show if I rename the field in the file and the schema together but miss the plugin's read, or if a default slips into the schema. The original S1 row is unchanged: its 0.30 predicts ping-pong from any cause, this row predicts only the renamed-field cause.
