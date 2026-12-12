# Design

## What it is

A Pi 1.8.0 extension that registers a virtual model, `openrouter/routed-auto`. Pi calls the extension's `route()` before every LLM request, and `route()` returns the physical model and thinking level for that one request. So a decision takes effect on the very next call, not the next user turn. `scripts/next-call-check.sh` checks this end to end: Pi with the plugin runs against a local mock of OpenRouter, and every call the plugin decided arrived at the mock with the decided model, including the call right after a switch (`traces/selftest-mock/RESULT.txt`).

## Three parts, kept apart

1. **Features** (`src/features.ts`) are read from the conversation Pi passes to `route()`: turns, failed commands, failing and passing test runs, edits per file, turns without an edit, clean turns in a row, paths seen, task text, last-call latency and the prompt size (from the provider's reported usage on the last call when there is one, otherwise a characters/4 estimate). Nothing is kept outside the transcript except the current tier and the turn of the last switch, which go into Pi's router state on the session branch, so they survive compaction.
2. **Engines** (`src/engines/`) read features and suggest a tier with a confidence and one sentence of reason. There are three, swappable with `ROUTED_ENGINE` and no policy change: `rules` (task length and hard words on the first call, failures and clean turns later) and `logistic` (a hand-set logistic score of the same features) call no LLM; `laya` asks a local Laya 0.6.0 sidecar (`laya-serve`, one forward pass of a frozen encoder, CPU) to choose a tier from the task text and the session signals in plain words, with a calibrated probability and an explicit abstain. When Laya abstains, errors, or does not answer within 4 s, the `laya` engine returns the `rules` engine's advice and records `laya_fallback` with the reason, so routing never waits on the sidecar. Engines never see the policy.
3. **Policy** (`src/decide.ts` applying `policy/routing-policy.json`) turns advice into a decision. It is a pure function, so `scripts/replay.ts` can rerun logged decisions under another policy or engine with no model calls. Floors run last, after the engine and every other rule. The unit tests check that an engine answering "cheapest" on a `ledger/` task still gets the strong model.

## Pricing a switch

Before any switch, `src/cost.ts` prices the next call both ways from the prompt size, whether the cache is warm, and the policy's prices including the cache-write premium. The cache counts as warm only if the last call was on the same model, less than the TTL ago, and no compaction happened since. Pi drops another model's thinking blocks when the history goes to a different model, so a switch always rebuilds the prompt: the estimate charges the target model's full write price on the whole prefix. Staying pays the cache-read price. The two are compared over a 5-call horizon. Cost-driven switches must win that comparison; trouble-driven step-ups don't have to. After the call, the usage the provider reported (input, cached, cache-write and output tokens, plus the raw usage object) is logged against the decision and priced again, so the estimate and the actual can be compared per call.

## Context integrity

Two events reset the cache and the plugin treats both as cold: a model switch (another model's thinking blocks are dropped), and a compaction (`session_compact` marks the next call cold and writes a `compaction` record). Retries and compaction summaries never switch. Each OpenRouter request carries a stable `session_id` per Pi session (`before_provider_request`), so OpenRouter's sticky provider routing keys on the session and not on the opening messages that compaction rewrites.

## Two levels of routing

Between calls, `route()` as above. Within a task, the `routed_subtask` tool takes a written spec (goal, files, facts, done when). The same engine and policy choose the model from the spec alone, floors on the spec's files included, and the sub-task runs in a separate `pi --mode json --no-session` process pinned to that model. The parent's cache is untouched, and only the final report comes back.

## Step-up and step-down

Step up on any of four run signals in a 6-turn window: failed commands, failing test runs, repeated edits to one file, turns without an edit. Step down only after 3 clean turns, and with a warm cache only if the switch pays back. A 3-turn minimum dwell between changes limits back-and-forth switching (PREDICTIONS S1).

## For the engineer

`/route` explains the last five decisions in words, with the estimate. `/route receipt` and the end-of-task `receipt` record give the model mix, cached and uncached cost, cache hit rate, and an estimate, labelled as one, of the same tokens priced on configuration A's model. `/route off` or `ROUTED_HARNESS=off` switches routing off in one step.

## Traces

`decisions.jsonl` per session: `plugin_loaded` (Pi version, policy version, engine), `decision` (features, cache state, engine advice, every rule that fired, `floor_checked`, the estimate, `min_dwell_turns` as loaded), `usage` (reported and raw usage, cost at policy prices, latency), `compaction`, `subtask`, `provider_error` and `receipt`. In Harbor they land in `/logs/agent/routed-harness/`, which Harbor copies into each trial's agent logs. `scripts/join-outcomes.mjs` adds the verifier's reward as an `outcome` record and copies each trace to `traces/<config>/<task>.jsonl`.

## Harbor

Harbor 0.28.0's Pi adapter has no option for user extensions. `harbor_ext/routed_pi.py` subclasses it, installs Pi 1.8.0 the stock way, and copies the plugin into both folders Pi discovers extensions from. Best runs with `ROUTED_TAKEOVER=1`, which selects `openrouter/routed-auto` at session start, so Harbor only has to accept a catalog model name.
