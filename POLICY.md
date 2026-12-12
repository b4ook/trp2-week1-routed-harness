# Routing policy 1.0.0

The policy is the file `policy/routing-policy.json`. This page says what each part means. The plugin refuses to start if the file has a missing field, an unknown field, or a tier that names a model the policy doesn't allow, so a typo can't quietly turn a rule off.

## The models

Two models are allowed, both through OpenRouter's free tier:

| Tier | Name | Model | Thinking |
|---|---|---|---|
| 1 | cheap | `google/gemma-4-26b-a4b-it:free` | medium |
| 2 | strong | `nvidia/nemotron-3-ultra-550b-a55b:free` | medium |
| 3 | strong-high | `nvidia/nemotron-3-ultra-550b-a55b:free` | high |

The free tier costs nothing, so every cost is computed at the paid list prices of the same models: $0.09 in and $0.27 out per million tokens for the cheap model, $0.60 and $2.40 for the strong one.

## The order of the rules

Before every call, an engine suggests a tier. Then these rules run in this order. The first rule that settles the call wins, except floors, which always run last.

1. **Routing off.** If routing is off (`/route off` or `ROUTED_HARNESS=off`), every call goes to the strong model at medium thinking (configuration A's model).
2. **Summaries stay.** A compaction summary or another call made outside the main loop stays on the current model.
3. **Retries stay.** A retry after a failed call stays on the same model.
4. **Engine advice.** The engine's suggestion is the starting point. On the first call of a task, it decides (subject to floors).
5. **Step up on trouble.** Within the last 6 turns: 2 failed commands, or 2 failing test runs, or 3 edits to the same file, or 4 turns with no edit, raise the tier by at least one. A step-up for trouble doesn't have to pay for itself in cache cost, because a wrong answer costs more than a cache rebuild.
6. **Step down only when it's earned.** The tier only goes down after 3 clean turns in a row (no errors, no failing tests).
7. **Cost ceiling.** Once a task has spent $0.50 at list prices, it moves to the cheapest tier.
8. **Latency target.** If the last call took longer than 30 seconds, it moves down one tier (unless it's stepping up for trouble).
9. **Minimum dwell.** No change within 3 turns of the last change. This stops back-and-forth switching.
10. **Payback.** A switch for cost or speed must pay for itself within 5 calls. The plugin prices the next call both ways: staying on a warm cache pays the cache-read price on the whole prompt; switching pays the full price on the whole prompt, because another model can't read this model's cache. If the cache is already cold (expired after 5 minutes, or reset by a compaction), switching costs nothing extra, so a step-down is allowed.
11. **Floors, last.** Work that touches `payments/`, `auth/`, `ledger/` or `migrations/`, in the task text or in any file read or edited, never runs below the strong model. Because floors run after the engine and after every other rule, nothing can route below them.

## Other settings

- **Changing only the thinking level** (tier 2 to 3) is assumed to keep the cache (`effort_change_keeps_cache: true`). This is an assumption about these two free models, and the traces log the reported cached tokens so it can be checked.
- **Cache price multipliers** are assumed: cache reads at 0.1× the input price, cache writes at 1.0×, cache life 5 minutes. KNOWN_GAPS.md says why.
- **Expected output per call** is 800 tokens, used only in the before-switch estimate.

## Sub-tasks

When the working model hands a self-contained piece of work to the `routed_subtask` tool, it writes a spec: the goal, the files, the facts it can rely on, and when it's done. The same engine and the same rules pick the model for that spec, floors included. The sub-task runs in its own Pi process with no shared history, and only its final report comes back.
