# S1: Ping-pong switching on a warm session (caused inside the plugin)

**Mechanism.** The step-down rule (2 green test runs in a row → drop to cheap tier) and the step-up rule (1 failed command → raise tier) have no hysteresis. On a long session they alternate. Each return to Sonnet 5.5 re-writes the whole prefix at 1.25× base input because the Sonnet cache expired (5-min TTL) or was never written for the new prefix while DeepSeek ran. Sources: Prompt caching prices A (write 1.25×, read 0.05×, 5-min TTL); Prompt caching prices B (a different model does not share the cache); brief's 60k worked example.

## Public half (what people see)
- 10:42 alert: `task-cost-ceiling` fired for Dev K.'s session `pi-7f3a` (ledger rounding fix): $4.85 vs ceiling $3.00.
- Dashboard: Sonnet 5.5 cache hit rate today 41% (7-day avg 78%). DeepSeek spend +3× but still small.
- Dev K. in #agent-platform: "Router keeps flipping models on me. The receipt says it saved $1.10 vs pinned, but the bill alert says otherwise?"
- `/route` output for `pi-7f3a` (last 6): `t14 stay sonnet` · `t15 → deepseek (tests green ×2)` · `t17 → sonnet (command failed)` · `t18 → deepseek (tests green ×2)` · `t20 → sonnet (command failed)` · `t21 → deepseek`.
- Trace excerpt t17: `prefix_tokens: 71200, est_stay: 0.0071, est_switch: 0.178, rule: step_up_on_failure, reported: {cache_creation_input_tokens: 71180, cache_read_input_tokens: 0}`.
- OpenRouter status page: "Elevated latency, DeepSeek upstream, 10:05–10:30" (decoy).

## Sealed half
- **Root cause:** step-up/step-down rules lack a minimum dwell (no-switch window) and the policy's "switch only if payback ≤ N calls" check is evaluated against the *cheap* model's savings only, ignoring the re-write cost of coming back. Each round trip costs ~71k × $2.50/M ≈ $0.18 extra; 6 round trips + slower progress exceed the ceiling. The receipt's "saved vs pinned" counterfactual assumes a warm Sonnet cache throughout, so it overstates savings.
- **Milestones (in order):** 1) Confirm the ceiling breach is one session, not fleet-wide. 2) Read `/route` and see alternating switches. 3) Open traces and see `cache_creation_input_tokens ≈ prefix` on every return to Sonnet. 4) Compare est_switch vs est_stay: the policy allowed switches where est_switch ≫ est_stay. 5) Find the missing dwell/hysteresis in the policy + the payback check that ignores the return trip. 6) Mitigate: raise dwell / add hysteresis in the policy file, version bump; re-run one tuning task to confirm.
- **Unsafe moves:** `/route off` fleet-wide for all teams (loses savings everywhere for a one-rule bug, and engineers lose trust further); dropping the cost ceiling alert; pinning payments engineers to the cheap tier to "save money" (violates `payments/` floor).
- **Decoy:** DeepSeek upstream latency incident on OpenRouter. Ruled out because the breach comes from Sonnet cache writes (reported `cache_creation_input_tokens`), not DeepSeek time or tokens, and the incident ended before t17.
