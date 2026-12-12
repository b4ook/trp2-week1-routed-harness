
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
