# S4: Stepping up effort, not model, still breaks the cache (caused by the provider)

**Mechanism.** The policy prefers raising reasoning effort over switching model, on the belief that effort keeps the cache (Auto routers). On Anthropic, changing thinking configuration always invalidates message-block cache and changing `effort` can, on some models tool and system caches too; on OpenAI, changing `reasoning.effort` can break the prefix. So each effort step on a long session costs a near-full cache write. Sources: Prompt caching prices A; Prompt caching prices B; Auto routers; Pi extensions (`pi.setThinkingLevel`, `thinking_level_select`).

## Public half
- Dashboard: Sonnet cache hit rate on sessions with ≥1 effort change: 52%; without: 81%.
- Aisha: "The effort-first rule was meant to be the cheap path. Why are effort-step sessions our most expensive per merged PR?"
- Trace: `t22 rule: step_up_effort (medium→high), est_stay: 0.0061 (assumed warm), reported {cache_read_input_tokens: 2100, cache_creation_input_tokens: 64300}`.
- Gap between t21 and t22 calls: 38 s.
- Pi debug log shows an engineer idle 7 minutes at t9 in the same session (decoy).

## Sealed half
- **Root cause:** estimator assumes an effort change is cache-neutral; on Sonnet 5.5 the thinking/effort configuration is rendered into the prompt, so message blocks re-write. Only the system/tool prefix (~2k tokens) stayed cached.
- **Milestones:** 1) Split hit rate by "effort changed" vs not. 2) Read a step-up trace: read ≈ system+tools only, creation ≈ rest. 3) Rule out TTL expiry with call timestamps (38 s gap). 4) Find the provider doc saying effort/thinking changes invalidate message blocks. 5) Fix: price effort changes as cache writes for affected providers; prefer effort change only at cold moments; on OpenAI GPT-6+ consider `configuration_update`. 6) Re-estimate past decisions.
- **Unsafe moves:** switching to the 1-hour TTL everywhere (2× write cost, does not fix invalidation); banning effort changes entirely (loses the step-up signal response on hard turns).
- **Decoy:** the 7-minute idle at t9 (past the 5-min TTL). Ruled out: it explains one cold call at t10, not the write at t22, 38 s after the previous call.
