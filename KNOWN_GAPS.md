# Known gaps

What this submission does not do, or has not shown yet. Each line says what would close it.

## Not yet run

- **No benchmark runs yet.** A, B and Best have not run on the held-out tasks, so RESULTS.md holds no numbers. The runner is installed and checked on the VPS (see README, "Where it runs"); the held-out ids were not in hand before the deadline, so `runs/heldout-ids.txt` is still empty and no run was started. Closing it needs the ids, then `scripts/run-config.sh` A, B and Best on the VPS.
- **No Harbor trace yet.** The plugin is shown loading and routing in Pi 1.8.0 against a local mock of OpenRouter (`traces/selftest-mock/`), not inside a Harbor trial. The first Best trial's `plugin_loaded` record will close this.
- **Harbor adapter untested in a trial.** `harbor_ext/routed_pi.py` imports cleanly under Harbor 0.28.0, but its `install()` has not run in a container yet.
- **Free-tier limits.** 50 requests a day on the free models is fewer than one task of A, B and Best each on most SWE-rebench tasks need. The held-out set may need to be small, or run over several days, or with credit added.

## Assumptions not checked against the provider

- **Cache prices.** The policy assumes cache reads at 0.1× and writes at 1.0× the input price, with a 5-minute life, for both free models. OpenRouter's free endpoints may not cache at all, or may price it differently. The usage records log the raw usage object, so the first run shows what the provider reports.
- **Effort change keeps the cache.** `effort_change_keeps_cache: true` is assumed for these models. The traces will show whether cached tokens survive a tier 2 to 3 step.
- **Sticky routing.** The plugin sends `session_id` in the request body. I have not confirmed that OpenRouter reads it there rather than only as the `x-session-id` header.
- **Mock, not provider.** The next-call check uses a mock that reports made-up cached tokens; its cost numbers mean nothing. It only shows which model each call reached.

## Design limits

- **Laya not used.** The interim design named Laya (a local decision model) as one engine. The final ships two engines without any LLM, `rules` and `logistic`, because there was no time to run Laya as a sidecar. The engine interface is the same, so a Laya engine can be added without a policy change.
- **Hand-set weights.** The logistic engine's weights are set by hand, not fitted. With run data they can be fitted with `scripts/replay.ts` style replays.
- **Policy file is JSON, not YAML.** The interim said `routing-policy.yaml`. JSON keeps the plugin free of dependencies.
- **Test detection is by pattern.** Failing and passing test runs are recognised from the command and its output (pytest, npm test and the like). An unusual test runner looks like an ordinary command.
- **Cost ceiling and latency target are untuned.** $0.50 per task and 30 seconds per call are first guesses.
- **Sub-task tool untested with a live model.** Its tier choice is unit-tested through the same decision function; the child process has not run against a real provider.
