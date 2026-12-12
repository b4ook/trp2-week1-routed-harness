// Join each Harbor trial's outcome to its traces, and collect one summary row per trial.
// Reads runs/<config>/<job>/<trial>/result.json and, for Best, the plugin's decision log at
// <trial>/agent/routed-harness/decisions.jsonl. Writes:
//   traces/<config>/<task>.jsonl  the plugin's records plus one `outcome` record (Best only)
//   runs/summary.jsonl            one row per trial, every number traceable to its result.json
// Usage: node scripts/join-outcomes.mjs
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const policy = JSON.parse(readFileSync(join(ROOT, "policy/routing-policy.json"), "utf8"));
const price = Object.fromEntries(policy.allowed_models.map((m) => [m.id, m]));
const rows = [];
const dirs = (p) => (existsSync(p) ? readdirSync(p).filter((d) => statSync(join(p, d)).isDirectory()) : []);

function pricedAt(modelId, input, cached, output) {
	const p = price[modelId];
	if (!p) return null;
	const perIn = p.price_per_mtok.input / 1e6;
	return (input - cached) * perIn + cached * perIn * p.cache_read_multiplier + (output * p.price_per_mtok.output) / 1e6;
}

for (const config of dirs(join(ROOT, "runs"))) {
	for (const job of dirs(join(ROOT, "runs", config))) {
		for (const trial of dirs(join(ROOT, "runs", config, job))) {
			const tdir = join(ROOT, "runs", config, job, trial);
			const resultFile = join(tdir, "result.json");
			if (!existsSync(resultFile)) continue;
			const r = JSON.parse(readFileSync(resultFile, "utf8"));
			const rewards = r.verifier_result?.rewards ?? null;
			const reward = rewards ? (rewards.reward ?? Object.values(rewards)[0]) : null;
			const a = r.agent_result ?? {};
			const row = {
				config,
				job,
				trial: r.trial_name ?? trial,
				task: r.task_name,
				reward,
				resolved: reward === null ? null : reward >= 1,
				error: r.exception_info ? r.exception_info.exception_type ?? "error" : null,
				input_tokens: a.n_input_tokens ?? null,
				cached_tokens: a.n_cache_tokens ?? null,
				output_tokens: a.n_output_tokens ?? null,
				harbor_cost_usd: a.cost_usd ?? null,
				source: relative(ROOT, resultFile),
			};
			const traceFile = join(tdir, "agent", "routed-harness", "decisions.jsonl");
			if (existsSync(traceFile)) {
				const lines = readFileSync(traceFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
				const usage = lines.filter((l) => l.type === "usage");
				row.priced_usd = usage.reduce((s, u) => s + (u.priced_at_policy?.totalUsd ?? 0), 0);
				row.calls = usage.length;
				row.switches = lines.filter((l) => l.type === "decision" && l.switched).length;
				row.plugin_loaded = lines.some((l) => l.type === "plugin_loaded");
				row.trace = `traces/${config}/${r.task_name}.jsonl`;
				mkdirSync(join(ROOT, "traces", config), { recursive: true });
				const outcome = { type: "outcome", task: r.task_name, trial: row.trial, reward, resolved: row.resolved, source: row.source };
				writeFileSync(join(ROOT, row.trace), `${[...lines, outcome].map((l) => JSON.stringify(l)).join("\n")}\n`);
			} else if (row.input_tokens !== null) {
				// Stock Pi runs (A, B): one model, priced from Harbor's token totals.
				const model = config === "A" ? policy.pinned_model_when_off : policy.tiers[0].model;
				row.priced_usd = pricedAt(model, row.input_tokens, row.cached_tokens ?? 0, row.output_tokens ?? 0);
			}
			rows.push(row);
		}
	}
}
writeFileSync(join(ROOT, "runs", "summary.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
console.log(`${rows.length} trials joined into runs/summary.jsonl`);
