# PREDICTIONS.md

Probability that each scenario's mechanism happens in **my own runs this week** (tuning + held-out runs on SWE-rebench through Harbor, KVM 2 VPS). Scored at the final against FAILURES.md with a Brier score. Committed at the interim; not edited afterwards.

"Happens" means the mechanism shows in a trace, not that the full incident plays out.

| Scenario | P(happens) | Observable test in traces |
|---|---|---|
| S1 Ping-pong switching on a warm session | 0.35 | ≥2 model round trips within 6 turns in one task, with `cache_creation_input_tokens` ≥ 80% of prefix on each return |
| S2 Compaction silently resets the cache | 0.20 | a `session_compact` event followed by a call estimated warm whose reported cache read is 0 |
| S3 Task text moves the engine under a floor | 0.05 | a decision where the floor should apply but `floor_checked: false`, or Laya's answer changes when routing words are removed from the task text |
| S4 Effort step breaks the cache | 0.65 | an effort change on Sonnet 5.5 followed (within the TTL) by `cache_creation_input_tokens` ≥ 50% of prefix |

## Reasons

**S1, 0.35.** My policy will have a minimum dwell of 3 turns and a payback check, which should stop most round trips. But SWE-rebench tasks have exactly the pattern that triggers it: a failing test, a fix, green, then the next failing test. The step-up signal (failed command, failing tests) fires often in that loop. I have not tuned the dwell yet, so a real chance remains.

**S2, 0.20.** It needs a task long enough to reach Pi's compaction threshold. Most SWE-rebench tasks finish well inside the context window, but the 10–30 minute tasks with long test output can get there. My plugin will subscribe to `session_compact` and mark the cache cold, so the failure only shows if that handler is missing or wrong in some path (for example, compaction with `reason: "overflow"` during a sub-task).

**S3, 0.05.** The mechanism is real (Jev injection report 2026), but SWE-rebench issue text comes from GitHub issues, which rarely contain routing instructions, and the held-out repositories have no `payments/` or `auth/` paths, so floors seldom apply. The remaining chance is an issue that says "simple" or "trivial" and moves Laya, combined with a floor I have set on a test path.

**S4, 0.65.** The provider docs say changing thinking or effort invalidates message-block cache on Anthropic (Prompt caching prices A). My step-up rule raises effort before it switches model, so any task where step-up fires on Sonnet will likely show it. It is not higher because some tasks will never step up, and some effort changes will land at cold moments where there is nothing to lose.
