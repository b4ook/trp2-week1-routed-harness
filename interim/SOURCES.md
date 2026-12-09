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
- To be added after the first tuning runs on the VPS (planned 9–10 Dec): whether `pi.setModel` applies at the next LLM call, and reported cache usage after an effort change on Sonnet 5.5 (S4).
