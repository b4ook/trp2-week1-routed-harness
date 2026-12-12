# Results

**Short version: no configuration solved any held-out task, and the comparison of A, B and Best did not happen in any useful sense.** Seventeen held-out trials ran on 12 December 2026. One of them (A on the first task) did real work and failed the task's tests. The other sixteen were stopped by the providers' free-tier limits before the agent could do much. So these numbers say nothing about whether routing saves money at the same pass rate. They do show how the free tiers fail under a coding agent, which is the main finding.

Every number below comes from `runs/summary.jsonl`, which `scripts/join-outcomes.mjs` builds from each trial's `result.json` (path in the `source` field) and, for Best, the plugin's `decisions.jsonl`. The table is `node scripts/results.mjs` output, pasted unchanged. Error counts per trial are in `runs/provider-errors.md`. Held-out ids: HELDOUT.md. Tuning trials (`runs/tuning/`) are left out.

## What ran

1. **First pass, OpenRouter `:free` (17:45 to 18:10 UTC).** A = Nemotron 3 Ultra, B = Gemma 4 26B, Best = the plugin routing between them (engine `rules`). All 5 tasks × 3 configurations = 15 trials, one at a time, on the VPS.
   - A on `nesquena__hermes-webui-330_interface` ran for 9.2 minutes, made 48 model calls with no provider error (2.81M input tokens, 93% of them cached), and its patch failed the verifier (reward 0). That is the only trial in which a model worked on a task.
   - Those 48 calls used up almost all of the account's 50 free-model calls for the day. Every later trial got HTTP 429 on its first calls (`runs/provider-errors.md`; the one log I read in full, Best on `pyinfra-dev__pyinfra-1679_interface`, names the `free-models-per-day` limit) and ended in about a minute with no output. B on the first task got a few answers and then 429s.
   - The Best trials loaded the plugin (`plugin_loaded` in every trace). The rules engine started each task on the cheap tier, every call got a 429, and the policy retried the same model (`no_switch:retry`) until Pi gave up. 0 switches.
2. **Second pass, Gemini direct (18:21 to 18:23 UTC).** After the OpenRouter quota ran out, the pair moved to Gemini 4 Hydrogen (Google AI Studio, A) and Mistral Small (Mistral API, B), following the tutors' "Free API keys" note. A ran on the first two tasks. Google answered with HTTP 429 errors (and, on the second task, 503 "high demand") after 10 and 3 calls, and Pi stopped. Both failed (reward 0). Mistral rejected the key with HTTP 402: on 12 December its Free plan needs pay-as-you-go billing for API access, which breaks the $0 rule. So B and Best never ran on this pair.

## How the numbers are made

- **Passed:** Harbor verifier reward ≥ 1.
- **Actual spend:** $0 on every trial (free tiers only).
- **Reference cost:** the same tokens priced at each model's list price in the policy file that applied (`policy/routing-policy-openrouter.json` for the first pass, `policy/routing-policy.json` for the second): input × input price + output × output price, with cached input at the cache-read price. This is an estimate of what the tokens would have cost, not money saved.
- **Cost per passed task** is n/a everywhere because nothing passed.
- **Errors** counts Harbor exceptions; every trial ended normally from Harbor's side, so it is 0. Provider errors are in `runs/provider-errors.md`.
- **Latency per call** for trials whose calls all failed is the time to an error, not to an answer.

## Table

### Nemotron 3 Ultra (A) / Gemma 4 26B (B), both OpenRouter :free

Actual spend: $0 on every trial (free tiers). Costs below are reference prices for the same tokens.

| Config | Passed / trials | Errors | Cost per passed task (USD): cached in / uncached in / output / total | Reference cost, all trials (USD) | Cache hit rate | Median latency per LLM call (s) | Median wall-clock per task (min) | Switches |
|---|---|---|---|---|---|---|---|---|
| A | 0 / 5 | 0 | n/a / n/a / n/a / n/a | 0.3146 | 93.4% | 0.1 | 1.1 | 0 |
| B | 0 / 5 | 0 | n/a / n/a / n/a / n/a | 0.0009 | 0.0% | 0.1 | 0.9 | 0 |
| Best | 0 / 5 | 0 | n/a / n/a / n/a / n/a | 0.0000 | n/a | 0.0 | 0.9 | 0 |

Per task:

| Task | A | B | Best |
|---|---|---|---|
| swe-rebench/copier-org__copier-2646 | fail | fail | fail |
| swe-rebench/nesquena__hermes-webui-330_interface | fail | fail | fail |
| swe-rebench/olofk__fusesoc-776_interface | fail | fail | fail |
| swe-rebench/pyinfra-dev__pyinfra-1679_interface | fail | fail | fail |
| swe-rebench/sigma67__ytmusicapi-909_interface | fail | fail | fail |

### Gemini 4 Hydrogen (A, Google) / Mistral Small (B, Mistral)

Actual spend: $0 on every trial (free tiers). Costs below are reference prices for the same tokens.

| Config | Passed / trials | Errors | Cost per passed task (USD): cached in / uncached in / output / total | Reference cost, all trials (USD) | Cache hit rate | Median latency per LLM call (s) | Median wall-clock per task (min) | Switches |
|---|---|---|---|---|---|---|---|---|
| A | 0 / 2 | 0 | n/a / n/a / n/a / n/a | 0.0708 | 74.7% | 1.1 | 0.9 | 0 |

Per task:

| Task | A | B | Best |
|---|---|---|---|
| swe-rebench/nesquena__hermes-webui-330_interface | fail | - | - |
| swe-rebench/pyinfra-dev__pyinfra-1679_interface | fail | - | - |

## What this does and does not show

- It does not show that Best is cheaper or better than A or B, or the opposite. Fifteen of seventeen trials never reached a working model.
- It does show a real weakness of this router: it treats a provider error as "retry the same model". With A and B on separate quotas, a router that moved to the other model on a 429 might have kept the Best trials going. That rule is the first fix (KNOWN_GAPS.md).
- The one working A trial shows why the budget ran out: a single SWE-rebench task took 48 calls and 2.8M input tokens. A free tier of 50 calls a day cannot cover even one task in all three configurations.
