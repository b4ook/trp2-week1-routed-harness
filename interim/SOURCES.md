# interim/SOURCES.md

For each mechanism, where it is documented or observed. Aliases as in the brief's References.

| Mechanism | Used in | Source (alias) | What it says |
|---|---|---|---|
| Cache write 1.25× (5 min) / 2× (1 h) base input; read 0.05× on Sonnet 5.5 and Opus 5.5; 5-minute default TTL refreshed on use, measured from request start | World, S1, S2, S4 | Prompt caching prices A | Pricing and lifetime sections |
| Changing thinking configuration always invalidates message-block cache; changing `effort` can invalidate message blocks and on some models system/tool caches | S4 | Prompt caching prices A | Invalidation table |
| Usage fields `cache_creation_input_tokens`, `cache_read_input_tokens`, `input_tokens` | World, all traces | Prompt caching prices A | Usage section |
| A different model does not share the cache; changing `reasoning.effort` can break the prefix; GPT-6+ `configuration_update` keeps it; 30-min min TTL on GPT-5.6+; write 1.25× | World, S1, S4 | Prompt caching prices B | Caching guide |
| A router prefers changing effort because a model switch rebuilds the cache | S4 (the belief that fails) | Auto routers | OpenRouter announcement |
| `pi.setModel`, `pi.setThinkingLevel`, `model_select`, `thinking_level_select`, `before_provider_request`, `session_before_compact` / `session_compact` with reason manual/threshold/overflow | World, S2 | Pi extensions | Extension API |
| Pi drops another model's thinking blocks after a switch | World | Brief (Requirements, Context integrity) | Stated in the brief; to be confirmed in our own trace |
| One injected sentence moved a decision model's choice on 73.5% of tickets | S3 | Jev injection report 2026 | Vendor blog reporting an independent test |
| Laya: local open-weight decision model, returns choices with probabilities, 512-token input | World, S3 | Laya docs (horadecodar.com.br/laya-roteador-de-modelos; llmreference.com/model/laya) | Not in the brief's list; cited by URL |
| OpenRouter model prices (Sonnet 5.5, GPT-6.1 Terra, DeepSeek V4.1 Flash; free Nemotron 3 Ultra and Gemma 4 26B and their paid list prices) | World, PREDICTIONS | OpenRouter `/api/v1/models`, read 9 Dec 2026 | Per-token prices incl. cache read/write |
| Sim Hours S2/S4 fault: the provider's usage object renames cached-token fields (API v2, `cached_tokens` → `cache_read_input_tokens`), so a reader that never pinned a version sees 0 cached tokens; repaired by pinning v1 | Sim Hours S2, S4 (as admitted) | Sim Hours `software/llm-provider@1.0.0` fault `usage_fields_renamed`; usage field names as in Prompt caching prices A | A simulator mechanism standing in for "reported cache reads drop to 0". Not a documented OpenRouter event; the real-world cause each scenario argues for (compaction in S2, effort change in S4) is kept as the decoy/milestone evidence and still rests on Pi extensions and Prompt caching prices A/B |
| OpenRouter sticky provider routing: default key = hash of first system + first non-system message, per account/model/conversation, 60-min inactivity expiry, re-route on provider error; caller-set `session_id` / `x-session-id` used as the key; manual `provider.order` disables sticky routing; cache reads in `usage.prompt_tokens_details.cached_tokens` | S4 (real-world mechanism) | OpenRouter prompt caching (https://openrouter.ai/docs/features/prompt-caching), read 9 Dec 2026 | Prompt caching page, sticky routing section |
| Free models: 20 requests/min, 50/day with under $10 credit purchased | World, PREDICTIONS | Gateway free-tier limits | Limits table |

## Observed by me

Read in the published source of `@earendil-works/pi-coding-agent@1.8.0` and its `@earendil-works/pi-ai` dependency (installed from npm on 10 Dec 2026, `npm i @earendil-works/pi-coding-agent@1.8.0`):

| What I observed | Where | Used in |
|---|---|---|
| On every request Pi rewrites the history for the target model: thinking blocks from any other model (different provider, API or model id) are dropped; tool calls from another model lose their `thoughtSignature`, and their ids may be renormalised. Thinking blocks from the *same* model are kept. | `pi-ai/dist/api/transform-messages.js`, lines 84–125 (`isSameModel` check) | World (what a switch loses); S1 |
| Consequence: a switch rewrites the earlier assistant turns as the new model sees them, so the new model's prefix differs from anything cached. Switching *back* to the first model restores that model's own thinking blocks, so its old prefix can still match its cache if the return comes within the cache lifetime; only the turns the other model wrote are new. | same file, per-message `isSameModel` | S1 (the round-trip cost is the turns in between plus any expired TTL, not always the whole prefix) |
| A virtual model's `route()` is called once per request, with `reason` user / continuation / retry / direct, and returns the physical model and thinking level for that one request. So a routing decision takes effect at the next LLM call, not the next user turn. Compaction summaries arrive as `direct` requests. Router state is stored on the session branch and survives compaction. | `pi-coding-agent/dist/core/virtual-models.d.ts`; example `examples/extensions/jev-router.ts` | World (plugin design); S2 |
| Pi 1.8.0's OpenRouter catalog lists both free models I use (`nvidia/nemotron-3-ultra-550b-a55b:free`, `google/gemma-4-26b-a4b-it:free`) and hosted decision models (e.g. `~typesafe/jev-latest`, `perplexity/pplx-decider-v1.3:free`), but not Laya, so Laya runs as a local sidecar. | `pi-ai/dist/providers/data/openrouter.json` | World; PREDICTIONS |

Still to observe in live runs: reported cached tokens on the free endpoints, and whether they change after an effort step.
