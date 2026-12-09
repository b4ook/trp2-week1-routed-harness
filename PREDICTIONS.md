# PREDICTIONS.md

Probability that each scenario's mechanism happens in **my own runs this week** (tuning + held-out runs on SWE-rebench through Harbor, KVM 2 VPS).

My own runs use OpenRouter **free** models only (no credit): strong = `nvidia/nemotron-3-ultra-550b-a55b:free`, cheap = `google/gemma-4-26b-a4b-it:free`. Costs are computed at the paid list prices of the same models (shadow prices, $0.60/$2.40 vs $0.09/$0.27 per 1M in/out, 6.7× input gap), because the amount actually paid is $0. Free-tier limit: 20 requests/min, 50/day. Scored at the final against FAILURES.md with a Brier score. Committed at the interim; not edited afterwards.

"Happens" means the mechanism shows in a trace, not that the full incident plays out.

| Scenario | P(happens) | Observable test in traces |
|---|---|---|
| S1 Ping-pong switching on a warm session | 0.30 | ≥2 model round trips within 6 turns in one task (with a cache write ≥ 80% of prefix on each return where the provider reports cache usage) |
| S2 Compaction silently resets the cache | 0.20 | a `session_compact` event followed by a call estimated warm whose reported cache read is 0 |
| S3 Task text moves the engine under a floor | 0.05 | a decision where the floor should apply but `floor_checked: false`, or Laya's answer changes when routing words are removed from the task text |
| S4 Effort step breaks the cache | 0.25 | an effort change followed (within the TTL) by reported cached tokens dropping to ≤ 50% of the prefix |

## Reasons

**S1, 0.30.** My policy will have a minimum dwell of 3 turns and a payback check, which should stop most round trips. But SWE-rebench tasks have exactly the pattern that triggers it: a failing test, a fix, green, then the next failing test. The step-up signal (failed command, failing tests) fires often in that loop. I have not tuned the dwell yet, so a real chance remains. It is a little lower than it would be on paid models because the 50 requests/day free limit keeps my sessions few and short.

**S2, 0.20.** It needs a task long enough to reach Pi's compaction threshold. Most SWE-rebench tasks finish well inside the context window, but the 10–30 minute tasks with long test output can get there. My plugin will subscribe to `session_compact` and mark the cache cold, so the failure only shows if that handler is missing or wrong in some path (for example, compaction with `reason: "overflow"` during a sub-task).

**S3, 0.05.** The mechanism is real (Jev injection report 2026), but SWE-rebench issue text comes from GitHub issues, which rarely contain routing instructions, and the held-out repositories have no `payments/` or `auth/` paths, so floors seldom apply. The remaining chance is an issue that says "simple" or "trivial" and moves Laya, combined with a floor I have set on a test path.

**S4, 0.25.** On Anthropic the docs say changing thinking or effort invalidates message-block cache (Prompt caching prices A), and my step-up rule raises effort before model. But my own pool is free NVIDIA and Google models through OpenRouter, and I do not know yet whether their free endpoints cache at all or report cached tokens. If they do not report caching, this mechanism cannot show in my traces. So the probability is mostly the chance that they do cache (about 0.4) times the chance an effort step lands on a warm session (about 0.6).