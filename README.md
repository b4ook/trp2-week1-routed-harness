# routed-harness

A [Pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) extension that routes each LLM call of a coding session between the models a written policy allows, prices every switch before it makes it, and logs every decision as JSONL. TRP2 Week 1 final, "Routed Harness".

## Versions

| Part | Version |
|---|---|
| Pi (`@earendil-works/pi-coding-agent`) | 1.8.0 (pinned in `scripts/run-config.sh` with `--ak version=1.8.0`) |
| Harbor | 0.28.0 |
| Harbor adapter | A and B: `harbor_ext.keyed_pi:KeyedPi`, Harbor's stock `pi` adapter with only the model-name parsing and key passing changed so Pi's own `google`/`mistral` providers get their keys (no plugin). Best: `harbor_ext.routed_pi:RoutedPi`, the same plus this plugin copied into Pi's extension folders |
| Node | 22.6 or later (the tests use `--experimental-strip-types`) |
| Policy | `policy/routing-policy.json` 2.0.0 (Mistral Small cheap, Gemini 4 Hydrogen strong). `policy/routing-policy-openrouter.json` 1.0.0 is the OpenRouter `:free` pair used in the first held-out pass and by the unit tests |

## Install

```bash
git clone https://github.com/b4ook/trp2-week1-routed-harness
cd trp2-week1-routed-harness
npm install -g @earendil-works/pi-coding-agent@1.8.0
pi install ./            # or: pi -e ./src/index.ts
```

The plugin has no npm dependencies of its own. It uses only Node built-ins and the packages Pi provides to extensions (`typebox` for the sub-task tool's schema).

## Run

Interactively, with routing:

```bash
export GEMINI_API_KEY=... MISTRAL_API_KEY=...   # your own keys, in your own shell
export OPENROUTER_API_KEY=...                   # the virtual model is registered under openrouter
pi --provider openrouter --model routed-auto
```

Inside Pi: `/route` explains the last five decisions, `/route receipt` prints the task receipt, `/route off` pins the model, `/route on` resumes routing. `ROUTED_HARNESS=off` starts with routing off.

On the benchmark, one configuration at a time (ids in `runs/heldout-ids.txt`):

```bash
pip install harbor==0.28.0
scripts/run-config.sh A      # stock Pi, strong model
scripts/run-config.sh B      # stock Pi, cheap model
scripts/run-config.sh Best   # Pi + this plugin
PAIR=openrouter scripts/run-config.sh A   # the earlier OpenRouter :free pair
node scripts/join-outcomes.mjs && node scripts/results.mjs
```

## Where it runs

The runner is installed on a Hostinger KVM 2 VPS (Ubuntu 24.04, x86_64, 2 vCPU, 8 GB), self-contained under `/opt/trp2-harness`:

| Path | What it is |
|---|---|
| `node/` | Node 22.24 and Pi 1.8.0 (`npm install -g` with the prefix set here, nothing system-wide) |
| `venv/` | Python 3.12 virtual environment with `harbor==0.28.0`, made with `uv` (`bin/uv`) |
| `repo/` | This repository, branch `final-build`, cloned with a read-only deploy key |
| `env.sh` | Puts the above on `PATH` and loads `.env` |
| `.env` | `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, mode 600, root only, never committed |
| `laya-venv/` | Laya 0.6.0 with CPU-only torch, served by the `laya-sidecar` systemd unit on 172.17.0.1:8765 (Docker bridge only, 1 CPU, 2.5 GB cap) |

On 12 Dec 2026 the unit tests (25/25), the next-call check against the mock and the Harbor adapter import all passed there. Trials use the host's Docker, one at a time (`N_CONCURRENT=1`), next to other services on the same machine; nothing listens on a port and no firewall or DNS change was needed.

```bash
cd /opt/trp2-harness && . ./env.sh && cd repo
scripts/run-config.sh A   # then B, then Best
ROUTED_ENGINE=laya scripts/run-config.sh Best   # Best with the Laya engine (start scripts/laya-sidecar.sh first)
```

Removing it: `rm -rf /opt/trp2-harness`, remove the SWE-rebench images Harbor pulled, and delete the deploy key on GitHub.

## Held-out results in one line

17 held-out trials on 12 Dec 2026, 0 passed. 16 were stopped by free-tier limits (OpenRouter's 50 calls a day, Gemini 503/429) before real work, so the runs cannot say whether routing pays. RESULTS.md has the table and the story.

## Checks you can run without a key

```bash
npm test                                   # 27 unit tests: policy validation, floors, step-up/down, dwell, payback, engine swap, Laya engine and its fallback, receipt
PI_BIN=pi scripts/next-call-check.sh       # Pi + plugin against a local mock of OpenRouter: does each decision reach its own call?
node --experimental-strip-types scripts/replay.ts traces/selftest-mock/decisions.jsonl [policy.json] [engine]
```

## Layout

| Path | What it is |
|---|---|
| `src/index.ts` | Extension entry: the virtual model `openrouter/routed-auto`, event handlers, `/route` |
| `src/decide.ts` | The policy applied to an engine's advice (pure function, replayable) |
| `src/engines/` | Three decision engines behind one interface: `rules` and `logistic` (no LLM), and `laya` (local Laya 0.6.0 sidecar, falls back to `rules`) |
| `scripts/laya-sidecar.sh` | Starts `laya-serve` as a capped systemd unit bound to the Docker bridge, for `ROUTED_ENGINE=laya` |
| `src/cost.ts` | Switch pricing before, reported cost after |
| `src/features.ts` | Run signals read from the conversation |
| `src/subtask.ts` | The `routed_subtask` tool: second-level routing with a written spec |
| `src/trace.ts`, `src/explain.ts` | JSONL traces, `/route` text and the receipt |
| `policy/` | The policy file. `POLICY.md` explains it |
| `harbor_ext/keyed_pi.py`, `harbor_ext/routed_pi.py` | Harbor agents for A/B and for Best |
| `scripts/` | Run, join, results, replay and next-call scripts |
| `runs/`, `traces/` | Run outputs and decision traces. Held-out results: RESULTS.md, `runs/summary.jsonl`, `runs/provider-errors.md`. Each trial's Pi transcript (`agent/pi.txt`, `agent/pi/`, `trajectory.json`) stays on the VPS and is not committed |

## Credit

The virtual-model routing pattern follows Pi's own example `examples/extensions/jev-router.ts`, and the sub-task process handling follows `examples/extensions/subagent/`, both shipped with Pi 1.8.0 under the MIT licence. No code was copied from another routing project. The `laya` engine calls Laya (pip `laya[serve]==0.6.0`, Apache-2.0, by Embedding Space) over its HTTP API; no Laya code is copied. Jev is not used (no access).
