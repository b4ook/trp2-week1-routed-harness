# World: Copperline agent platform (draft for Sim Hours import)

> Draft source for the Sim Hours authoring skill. Converted to the Sim Hours format at import; this file is the human-readable version.

## Company
Copperline, a payments company in Toronto, 220 engineers. Internal Tooling team (6 people) owns the agent platform. Engineers run the Pi coding agent (`@earendil-works/pi-coding-agent` 1.8.0) for most changes. Before the router, every session ran pinned to one frontier model at default effort.

## People and owners
| Who | Role | Owns / sees |
|---|---|---|
| Priya N. | Tooling lead | Router policy file sign-off, rollout, kill switch |
| Marcus O. | Tooling engineer, on call this week | Router plugin code, traces, `/route` |
| Aisha B. | Platform FinOps analyst | Cost dashboard, monthly provider invoices |
| Dev K. | Payments team engineer | Daily Pi user on `payments/` and `ledger/` |
| Lena S. | Security engineer | Floors for `payments/`, `auth/`; prompt-injection reviews |
| VP Engineering | Sponsor | Wants: readable, switch-off-able, proven savings |

## Systems
- **Pi + routed-harness plugin** (ours). Hooks: `model_select`, `thinking_level_select`, `turn_end`, `tool_result`, `session_before_compact`/`session_compact`, `before_provider_request` (used only for sub-task requests). Changes model with `pi.setModel`, effort with `pi.setThinkingLevel` (Pi extensions).
- **Policy file** `policy/routing-policy.yaml` v0.x, described in POLICY.md: allowed models, per-task cost ceiling, latency target, minimum tier for `payments/`, `ledger/`, `auth/`, step-up / step-down / no-switch rules. Engine output is advice; floors apply after it.
- **Decision engines** behind one interface `suggest(features) -> {model_tier, effort, confidence}`:
  - `rules` (no ML): session features only.
  - `laya` (Laya open-weight decision model, local sidecar, 512-token input; used because Jev is unavailable). Laya is the open decision model we use in our own runs; `rules` is the no-ML baseline.
- **Switch-cost estimator**: before any model change, `stay_cost = prefix × read_rate(current)` if cache warm (now − last_call < TTL) else `prefix × write_rate(current)`; `switch_cost = prefix × write_rate(new)` (or base rate where no write premium). Both logged.
- **Model pool via OpenRouter** (prices per 1M tokens, OpenRouter API, read 9 Dec 2026):
  | Tier | Model | Input | Output | Cache read | Cache write | Cache TTL |
  |---|---|---|---|---|---|---|
  | strong | anthropic/claude-sonnet-5.5 | $2.00 | $10.00 | $0.10 (0.05×) | $2.50 (1.25×) | 5 min, refreshed on use (Prompt caching prices A) |
  | mid | openai/gpt-6.1-terra | $1.00 | $5.00 | $0.05 (0.05×) | $1.25 (1.25×) | 30 min min. (Prompt caching prices B) |
  | cheap | deepseek/deepseek-v4.1-flash | $0.12 | $0.48 | $0.002 | none | provider-managed |
- **Gateway**: OpenRouter, one org key, per-request usage returned in response.
- **Traces**: `traces/*.jsonl`, one record per decision: engine inputs/outputs, policy rule fired, stay/switch estimates, reported usage (`cache_read_input_tokens`, `cache_creation_input_tokens`, `input_tokens` for Anthropic; `cached_tokens`, `cache_write_tokens` for OpenAI), outcome.
- **`/route`**: plain-words explanation of last N decisions. **Receipt** at task end: model mix, cost, cache hit rate, estimated cost had it stayed pinned to Sonnet 5.5 (labelled estimate). **`/route off`**: pins to Sonnet 5.5, disables plugin.
- **Cost dashboard** (Aisha): daily spend per model, cache hit rate per model, cost per merged PR, "estimate vs reported" drift panel from traces.
- **CI**: repo tests on each PR; failing-test count is one of the router's step-up signals.
- **Alerts**: (1) per-task cost > policy ceiling; (2) daily cache hit rate < 60%; (3) estimate/reported drift > 25% over 50 decisions.

## Our own test environment (differs from Copperline's)
Copperline's pool above is the world's. My own tuning and held-out runs use OpenRouter free models only: `nvidia/nemotron-3-ultra-550b-a55b:free` (strong) and `google/gemma-4-26b-a4b-it:free` (cheap), costed at the paid list prices of the same models as shadow prices, limited to 20 requests/min and 50/day (Gateway free-tier limits). Where the world departs from my runs is listed in KNOWN_GAPS.md at the final.

## Known Pi / provider behaviour the world rests on
- A model switch loses the old model's cache: a new model cannot read another model's cache (brief; Prompt caching prices B: "A different model ... won't share the cache").
- Pi drops another model's thinking blocks after a switch (brief, Pi extensions).
- Pi compaction (`reason`: manual / threshold / overflow) replaces history with a summary; the prefix changes, so the cache resets (Pi extensions).
- Anthropic: changing thinking configuration always invalidates message-block cache; changing `effort` can (Prompt caching prices A). OpenAI: changing top-level `reasoning.effort` can break the prefix (Prompt caching prices B).
- Whether `pi.setModel` during a run applies to the very next LLM call is not stated in the docs; we test it (see DESIGN.md).
