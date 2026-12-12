# Known gaps

What this submission does not do, or has not shown yet. Each line says what would close it.

## Not yet run

- **The held-out comparison is not usable.** 17 held-out trials ran (RESULTS.md), but only one reached a working model and none passed. The free tiers ran out (OpenRouter 50 calls a day, used up by one A trial) or were overloaded (Gemini 503/429), and Mistral's free plan no longer covers the API. Closing it needs a model budget that covers about 50 calls per task × 3 configurations × 5 tasks, from two providers, or several days of free quota.
- **B and Best never ran on the Gemini + Mistral pair.** The code, policy and runner support it (`policy/routing-policy.json`, `harbor_ext/keyed_pi.py`), but the Mistral key needs billing.
- **One tuning trial only.** A single Best trial on a non-held-out task (`runs/tuning/Best-tuning-smoke/`, SWE-rebench `BerriAI__litellm-14715`) shows the plugin loaded inside Harbor (`plugin_loaded`, Pi 1.8.0, engine `rules`) and the adapter's `install()` working in a container. It produced no usable model output: every call to the free Gemma endpoint returned HTTP 429 (FAILURES.md), so it says nothing about cost or pass rate.
- **Provider errors do not trigger a switch.** On a 429 the policy retries the same model (`no_switch:retry`) instead of stepping to another allowed model, so a rate-limited cheap model ends the task. Seen in all 5 held-out Best trials. Closing it needs a policy rule for provider errors, and it should be priced like any other switch.
- **Free-tier limits.** Confirmed: one A trial used 48 of OpenRouter's 50 free calls for the day.

## Assumptions not checked against the provider

- **Cache prices.** The policy assumes cache reads at 0.1× and writes at 1.0× the input price, with a 5-minute life, for both free models. OpenRouter's free endpoints may not cache at all, or may price it differently. The usage records log the raw usage object, so the first run shows what the provider reports.
- **Effort change keeps the cache.** `effort_change_keeps_cache: true` is assumed for these models. The traces will show whether cached tokens survive a tier 2 to 3 step.
- **Sticky routing.** The plugin sends `session_id` in the request body. I have not confirmed that OpenRouter reads it there rather than only as the `x-session-id` header.
- **Mock, not provider.** The next-call check uses a mock that reports made-up cached tokens; its cost numbers mean nothing. It only shows which model each call reached.

## Design limits

- **Laya added late, and not reached from inside a Harbor trial.** The `laya` engine was added on the last day. It is unit-tested against a stand-in server, and the sidecar answers on the VPS (`traces/laya-probe/`). In the one Best trial with `ROUTED_ENGINE=laya` (`runs/tuning/Best-laya-tuning/`) every Laya call from the agent timed out and the engine fell back to `rules` as designed; the sidecar's log shows no request arriving, while a `curl` from the same container as root did reach it. So Harbor's agent-side network rules most likely drop the call even with `--allow-agent-host 172.17.0.1`; this is not confirmed. `rules` stays the engine named as best. Its tier criteria are plain-language descriptions, not fitted on labelled sessions, and its answers on our tasks are uncalibrated.
- **Hand-set weights.** The logistic engine's weights are set by hand, not fitted. With run data they can be fitted with `scripts/replay.ts` style replays.
- **Policy file is JSON, not YAML.** The interim said `routing-policy.yaml`. JSON keeps the plugin free of dependencies.
- **Test detection is by pattern.** Failing and passing test runs are recognised from the command and its output (pytest, npm test and the like). An unusual test runner looks like an ordinary command.
- **Cost ceiling and latency target are untuned.** $0.50 per task and 30 seconds per call are first guesses.
- **Sub-task tool untested with a live model.** Its tier choice is unit-tested through the same decision function; the child process has not run against a real provider.
