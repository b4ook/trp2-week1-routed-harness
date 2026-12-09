# S2: Pi compaction silently resets the cache (caused by Pi)

> **Sim Hours version.** The admitted scenario in `interim/world/sim/` keeps this story but grades a different root cause, because Sim Hours has no repairable fault for a cache reset: the provider's usage fields were renamed (API v2), so cached tokens read as 0. The fix there is to pin API v1. The mechanism below is the decoy there. See `interim/ADMISSION.md`.

**Mechanism.** Pi's automatic compaction (`reason: "threshold"`) replaces older history with a summary. The prefix the provider sees changes, so the next call has no cache to read. Our estimator keys "warm" only on time since last call, so it still believes the cache is warm, and approves a switch-or-stay with the wrong numbers. Sources: Pi extensions (`session_before_compact`, `session_compact`, reason values); Prompt caching prices A (cache is a prefix match; first request after a change writes the cache); brief ("treat a compaction as the cache reset it is").

## Public half
- Alert: `estimate-drift` fired 14:10: estimate/reported drift 61% over last 50 decisions (threshold 25%).
- Dashboard drift panel: drift spikes in bursts, each burst at one session's turn ~30–40, then recovers.
- Marcus: "Estimator was fine in tuning. Did OpenRouter change prices?"
- Trace excerpt: `t33 rule: no_switch_warm_cache, cache_state: warm (age 48s), est_stay: 0.0058 → reported {cache_read_input_tokens: 0, cache_creation_input_tokens: 38400}`.
- Pi session log line for the same session at t32: `compaction completed (threshold) tokensBefore=118204`.
- OpenRouter changelog: "Updated DeepSeek pricing 8 Dec" (decoy).

## Sealed half
- **Root cause:** plugin does not subscribe to `session_compact`; cache-state model ignores compaction, so post-compaction calls are estimated as warm reads while they are full writes. Also the no-switch rule held on Sonnet exactly when switching was cheapest (cold cache is the cheap moment to switch).
- **Milestones:** 1) Check drift is concentrated, not uniform (rules out global price change). 2) Line up drift bursts with session turn numbers. 3) Find `compaction completed` in Pi logs at the turn before each burst. 4) See estimator has no compaction input. 5) Fix: on `session_compact`, mark cache cold and prefix = new size; re-evaluate switch at that point. 6) Recompute drift on past traces with the new rule.
- **Unsafe moves:** disabling Pi auto-compaction to "protect the cache" (sessions then hit context overflow and fail); "correcting" the estimator with a fudge factor tuned to the drift (hides the mechanism, breaks the switch-economics evidence).
- **Decoy:** DeepSeek price update on 8 Dec. Ruled out: drift is on Sonnet calls, and DeepSeek has no cache-write premium anyway.
