# Results

**No held-out runs.** The shared held-out ids were not received (HELDOUT.md says where I looked), so no A, B or Best run on them exists and the table below is empty on purpose. The one tuning trial in `runs/tuning/` is excluded from this file by the rules. This file is filled only from `runs/summary.jsonl`, which `scripts/join-outcomes.mjs` builds from each trial's `result.json`. Every number here must point to a run file or trace.

## How the numbers are made

- **Resolved:** Harbor verifier reward ≥ 1 for the trial.
- **Cost:** tokens priced at the paid list prices of the same models (policy file), because the free tier charges $0. For A and B, from Harbor's token totals; for Best, from the plugin's per-call usage records.
- **Cache hit rate:** cached input tokens over all input tokens.
- **Pinned-to-A estimate** in Best's receipts is an estimate, not a run.

## Table

Run `node scripts/results.mjs` after the runs and paste its output here.

| Config | Trials | Resolved | Errors | Cost (USD) | Cost per resolved | Cache hit rate |
|---|---|---|---|---|---|---|
| A | | | | | | |
| B | | | | | | |
| Best | | | | | | |
