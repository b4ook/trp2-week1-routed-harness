# interim/ADMISSION.md

Admission results from Sim Hours "Import & check" (project assignment `affffb83-53dd-4ce0-b6fb-3ee1252be91c`), 9 Dec 2026; S1 re-checked 10 Dec 2026. The files exactly as loaded are in `interim/world/sim/`: the world in `world.json`, and each scenario's `scenario.yaml`, `sealed.yaml` and `rubric.yaml`. The `.md` drafts in `interim/world/` are the human-readable versions.

## Current versions (10 Dec 2026, second resubmission pass)

World `software/b400ktwld-copperline-routed-harness` v0.3.0 (`sha256:737c3549…`): compiles, in domain `software`, observed through `route-traces`, 7 of 6 components.  Project checklist: **green** (4 of 4 admitted, 19:16 UTC).

| Scenario | Version | Result | Report |
|---|---|---|---|
| S1 Ping-pong switching on a warm session | 0.4.0 (`sha256:40565773…`) | **admitted**, all six checks | `01a26162-2ef8-…` |
| S2 Reported usage stops matching the router's cost estimates | 0.4.0 (`sha256:20282697…`) | **admitted**, all six checks | `01a26162-31aa-…` |
| S3 Payments work ran below the strong-tier floor | 0.3.0 (`sha256:1c79954d…`) | **admitted**, all six checks | `01a26162-840c-…` |
| S4 Effort-step sessions look like full cache writes | 0.4.0 (`sha256:3e45dca0…`) | **admitted**, all six checks | `01a26162-8937-…` |

### What changed after the attempt-1 regrade (rubric v3)

The regrade said the evidence that rules out each decoy was implicit or weakly documented. World v0.3.0 adds a "checks run" note per scenario (`kb-check-7f3a`, `kb-check-drift`, `kb-check-4412`, `kb-check-effort`), which the solver reads as evidence `ev-checks`:
- **S1:** the DeepSeek latency incident closed at 10:30, the switching turns ran 11:12-11:41 with normal latency, and a replay on Laya 0.3.1 gives the same advice. Every switch carries a policy rule, not engine advice.
- **S2:** 171 of 212 zero-cache sessions never compacted, and turning compaction off on a test session leaves the reading at 0. The drift is on Sonnet rows, and the DeepSeek price change moves DeepSeek rows by under 2%.
- **S3:** replays on Laya 0.3.1 and without the ticket text both leave `floor_applied` at 0. The validator shows the floor value is still 3.
- **S4:** 1,692 of 1,904 zero-cache turns had no effort change, and only 61 had a gap over the 5-minute TTL. The runners were healthy.

Each sealed half adds milestone `m-0` ("decoys ruled out"), citing `ev-checks` and both decoys. The reference trail reads it and cites it.

The pass before it (world 0.2.0, admitted 09:13-09:17) is below.

## Previous pass (10 Dec 2026, morning)

World `software/b400ktwld-copperline-routed-harness` v0.2.0 (`sha256:4ceac068…`): compiles, in domain `software`, observed through `route-traces`, 7 of 6 components. Project checklist: **green** (4 of 4 admitted).

| Scenario | Version | Result | Report |
|---|---|---|---|
| S1 Ping-pong switching on a warm session | 0.3.0 (`sha256:3197c37a…`) | **admitted**, all six checks | `01a25f3b-46c6-…` |
| S2 Reported usage stops matching the router's cost estimates | 0.3.0 (`sha256:02ee44a6…`) | **admitted**, all six checks | `01a25f3d-3f07-…` |
| S3 Payments work ran below the strong-tier floor | 0.2.0 (`sha256:c8c41ac9…`) | **admitted**, all six checks | `01a25f3d-8bcc-…` |
| S4 Effort-step sessions look like full cache writes | 0.3.0 (`sha256:892f2121…`) | **admitted**, all six checks | `01a25f3d-dc06-…` |

### What changed after attempt 1 (graded 60/100)

The grader scored both dimensions 60. It said the realism details were not backed by any trace, policy text or source the grader could see, and that each sealed half had a one-step fix, so the trail looked linear. The changes:

1. **Sources inside the world.** World v0.2.0 adds knowledge-base docs and chat threads that the solver reads during play: the Anthropic and OpenAI prompt-caching pages (URLs, the 1.25×/2× write and 0.05× read multipliers, the invalidation rules), the Pi 1.8.0 source notes (`transform-messages.js` lines 84-125, `virtual-models.d.ts`), the OpenRouter sticky-routing and limits pages, a routing-policy changelog (v0.5 renamed the floor and dwell fields), and a trace excerpt or receipt for each scenario. The worked example ($0.0071 warm vs $0.178 rewrite) is in the caching doc. All of these come from rows in `SOURCES.md`.
2. **Multi-step sealed halves.** Each reference solution is now confirm, fix, verify: read the policy or the provider usage, apply the repair (`set_plugin_field` or `pin_api_version`), wait, then read the policy or the meter again to check it. No component offers a per-session containment action: `pause_processes` is fleet-wide, so it stays the unsafe move, and containment is not a step in the oracle.
3. **Second decoy and a tempting unsafe move.** Each scenario has two decoys (S1: provider status and Laya 0.3.2 changelog; S2: the caching doc's compaction rule and a DeepSeek price notice; S3: the Jev 73.5% report and the Laya changelog; S4: the runner logs and the effort-change invalidation rule). In each chat thread a teammate argues for the unsafe move with a reason that sounds right.

## What failed on the way, and what changed

1. **Fault timing (S3).** v0.1.0 injected the fault after the page, so the fix check already passed when the solver arrived. In v0.1.1 the fault is at t=0 and the page at t=5 min. The mechanism is unchanged.
2. **No repairable fault for a cache reset (S1, S2, S4).** In the drafts, S1, S2 and S4 all end in "the provider cache was rebuilt": by a model switch, by compaction, and by an effort change. Sim Hours models that as the task-runner fault `prompt_prefix_changed`, and no action repairs it. The fix check (sessions still running) therefore already holds at the page, and admission fails `oracle_5x`. S2 v0.1.0 failed exactly like that.
   - **S2 and S4 (v0.2.0):** I kept the story, symptoms, people, decoys and unsafe moves. The sealed root cause is now the provider fault `usage_fields_renamed`: the account moved to API v2, cached tokens come back under a new field name, and the plugin and meter read 0 cached tokens, so every turn looks like a full cache write. The fix is to pin API v1, and the fix check is `openrouter.derive.version == v1`. The original mechanism becomes the decoy evidence: compaction in S2, the effort-change cache facts in S4. The sources for both are in `SOURCES.md`, and the effect on predictions is in `PREDICTIONS.md`.
   - **S1 (v0.2.0, 10 Dec):** I kept the public half: the ping-pong symptoms, the warm-cache cost (Prompt caching prices A/B), the DeepSeek-latency decoy and the unsafe fleet-wide `/route off`. The sealed root cause is now a fixable fault on the router: policy v0.5 renamed the minimum-dwell field to `min_dwell_turns`, the plugin still reads the old name and gets 0, so step-up and step-down alternate. The fix is the router's `set_plugin_field` action pointed at `min_dwell_turns`, and the fix check is that the router reads 3 again. The fault is at t=0, the page at t=5 min, and `ai_modes` is `[none, mcp_agent]`. Admitted on the first check.
   - **Why S1 shares S3's fault hook.** I wanted S1's root cause to differ from S3's (`policy_field_renamed`). The router (`software/model-router@1.0.0`) has two other faults, `per_process_budgets` and `fallback_ignores_floor`, but both only override a prop, and the router's only repair action is `set_plugin_field`. No action reverses either one, so neither can pass the fix check. S1 therefore uses `policy_field_renamed` too, on a different field (`min_dwell_turns` against S3's `min_tier`) and with a different symptom and story. The rubric gives `per_process_budgets` close credit. The component's dashboard calls the value it reads a "floor", so in S1 it is a stand-in for the dwell (see `SOURCES.md`).
3. **Baselines could not run (S2, S3, S4).** Their first full checks passed `oracle_5x` and `noop_no_drift`, then failed `baselines_fail` with "baselines cannot run here (agents_not_allowed)". The scenarios listed `ai_modes: [none]`, which allows no agents, so the trivial baseline agents could not play. S2 v0.2.1, S3 v0.1.2 and S4 v0.2.1 set `ai_modes: [none, mcp_agent]`, and all three were admitted.
