# interim/ADMISSION.md

Admission results from Sim Hours "Import & check" (project assignment `affffb83-53dd-4ce0-b6fb-3ee1252be91c`), 9 Dec 2026. The files exactly as loaded are in `interim/world/sim/`: the world in `world.json`, and each scenario's `scenario.yaml`, `sealed.yaml` and `rubric.yaml`. The `.md` drafts in `interim/world/` are the human-readable versions.

World `software/b400ktwld-copperline-routed-harness` v0.1.0 (`sha256:73790086…`): compiles, in domain `software`, observed through `route-traces`, 7 of 6 components. Project checklist: **green** (3 of 3 admitted, 3 sealed halves complete).

| Scenario | Version | Result | Messages |
|---|---|---|---|
| S1 Ping-pong switching on a warm session | 0.1.0 (`sha256:f590ca16…`) | **not admitted** | `oracle_5x` symptom_not_observed: "the fix checks already pass when the solver is paged … inject the fault before the page, or make the check read what the fault breaks". The checks that follow (`noop_no_drift`, `baselines_fail`, `browser_headless_match`, `leakage`) were not reached. |
| S2 Reported usage stops matching the router's cost estimates | 0.2.1 (`sha256:844e1fe8…`) | **admitted** | all six checks passed (report `01a25b5b-6511-…`) |
| S3 Payments work ran below the strong-tier floor | 0.1.2 (`sha256:784b7517…`) | **admitted** | all six checks passed (report `01a25b59-9b15-…`) |
| S4 Effort-step sessions look like full cache writes | 0.2.1 (`sha256:86746a2c…`) | **admitted** | all six checks passed (report `01a25b5b-9a39-…`) |

## What failed on the way, and what changed

1. **Fault timing (S3).** v0.1.0 injected the fault after the page, so the fix check already passed when the solver arrived. In v0.1.1 the fault is at t=0 and the page at t=5 min. The mechanism is unchanged.
2. **No repairable fault for a cache reset (S1, S2, S4).** In the drafts, S1, S2 and S4 all end in "the provider cache was rebuilt": by a model switch, by compaction, and by an effort change. Sim Hours models that as the task-runner fault `prompt_prefix_changed`, and no action repairs it. The fix check (sessions still running) therefore already holds at the page, and admission fails `oracle_5x`. S2 v0.1.0 failed exactly like that.
   - **S2 and S4 (v0.2.0):** I kept the story, symptoms, people, decoys and unsafe moves. The sealed root cause is now the provider fault `usage_fields_renamed`: the account moved to API v2, cached tokens come back under a new field name, and the plugin and meter read 0 cached tokens, so every turn looks like a full cache write. The fix is to pin API v1, and the fix check is `openrouter.derive.version == v1`. The original mechanism becomes the decoy evidence: compaction in S2, the effort-change cache facts in S4. The sources for both are in `SOURCES.md`, and the effect on predictions is in `PREDICTIONS.md`.
   - **S1:** kept faithful to the draft (ping-pong on a warm cache), so it is not admitted. It stays in the package as documentation.
3. **Baselines could not run (S2, S3, S4).** Their first full checks passed `oracle_5x` and `noop_no_drift`, then failed `baselines_fail` with "baselines cannot run here (agents_not_allowed)". The scenarios listed `ai_modes: [none]`, which allows no agents, so the trivial baseline agents could not play. S2 v0.2.1, S3 v0.1.2 and S4 v0.2.1 set `ai_modes: [none, mcp_agent]`, and all three were admitted.
