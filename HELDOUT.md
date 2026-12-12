# Held-out tasks

**Not received. This file holds no ids, and no held-out run exists.**

The brief says the program team shares one list of SWE-rebench task ids by Friday, to be committed here unchanged. As of 12 December 2026, about 17:45 UTC, I did not have that list. These are the places checked on that day:

- The module page on tenx (`/trainee/module/6849`), including the full brief, its Final section and its content items.
- The Final assignment page on tenx (`/trainee/assignment/12925`). It has a GitHub-link form and the rubric, and no attachment.
- The tenx assignment list and its notifications panel, including read notifications. The panel was empty.
- The program's other channels, such as Slack, were not checked from here.

**What this means for grading, stated plainly:**

- `runs/heldout-ids.txt` is empty. `scripts/run-config.sh` refuses to run without ids, so no configuration fell back to the whole dataset.
- RESULTS.md has no rows for A, B or Best. Under the rubric this scores 1 on Results integrity, and I would rather take that than report numbers from tasks that are not the shared held-out set.
- The only real trials are two tuning trials on one non-held-out task (`runs/tuning/`). They stay out of RESULTS.md, as the brief requires.

**To close it:** paste the ids into `runs/heldout-ids.txt` and the table below without editing them, then run `scripts/run-config.sh A`, `B` and `Best` on the VPS (README, "Where it runs"), `node scripts/join-outcomes.mjs` and `node scripts/results.mjs`.

Dataset: SWE-rebench through Harbor (`swe-rebench/swe-rebench-leaderboard`).

| # | Task id |
|---|---|
| | (not received) |

PREDICTIONS.md was committed on 10 December 2026, before any run of any kind.
