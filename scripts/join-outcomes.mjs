// Join each Harbor trial's outcome to its traces, and collect one summary row per trial.
// Reads runs/<config>/<job>/<trial>/result.json and, for Best, the plugin's decision log at
// <trial>/agent/routed-harness/decisions.jsonl. Writes:
//   traces/<config>/<task>.jsonl  the plugin's records plus one `outcome` record (Best only)
//   runs/summary.jsonl            one row per trial, every number traceable to its result.json
// Usage: node scripts/join-outcomes.mjs
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
// Two held-out passes: the OpenRouter :free pair (runs/heldout-openrouter/, stopped by the daily
// free-call limit) and the Gemini + Mistral pair (runs/A, runs/B, runs/Best). Each is priced at
// its own policy.
const PASSES = [
	{ pair: "openrouter-free", base: "runs/heldout-openrouter", policyFile: "policy/routing-policy-openrouter.json" },
	{ pair: "gemini-mistral", base: "runs", policyFile: "policy/routing-policy.json" },
];
let policy;
let price = {};
const rows = [];
const dirs = (p) => (existsSync(p) ? readdirSync(p).filter((d) => statSync(join(p, d)).isDirectory()) : []);

function pricedAt(modelId, input, cached, output) {
	const p = price[modelId];
	if (!p) return null;
	const perIn = p.price_per_mtok.input / 1e6;
	const cachedInputUsd = cached * perIn * p.cache_read_multiplier;
	const uncachedInputUsd = (input - cached) * perIn;
	const outputUsd = (output * p.price_per_mtok.output) / 1e6;
	return { cachedInputUsd, uncachedInputUsd, outputUsd, totalUsd: cachedInputUsd + uncachedInputUsd + outputUsd };
}

// Per-call latencies for stock Pi (A, B): Pi's JSON event stream in the agent logs carries each
// assistant message with its durationMs. Scans every *.jsonl / *.txt under <trial>/agent.
function piCallLatencies(agentDir) {
	const out = [];
	const walk = (d) => {
		for (const f of existsSync(d) ? readdirSync(d) : []) {
			const p = join(d, f);
			if (statSync(p).isDirectory()) { if (f !== "routed-harness") walk(p); continue; }
			if (!/\.(jsonl|txt|json)$/.test(f)) continue;
			for (const line of readFileSync(p, "utf8").split("\n")) {
				if (!line.startsWith("{")) continue;
				try {
					const e = JSON.parse(line);
					const m = e.type === "message_end" ? e.message : null;
					if (m?.role === "assistant" && typeof m.durationMs === "number") out.push(m.durationMs);
				} catch {}
			}
		}
	};
	walk(agentDir);
	return out;
}
const median = (xs) => {
	if (!xs.length) return null;
	const s = [...xs].sort((a, b) => a - b);
	return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// Only the three held-out configurations; runs/tuning/ never reaches RESULTS.md.
for (const pass of PASSES) {
policy = JSON.parse(readFileSync(join(ROOT, pass.policyFile), "utf8"));
price = Object.fromEntries(policy.allowed_models.map((m) => [m.id, m]));
for (const config of dirs(join(ROOT, pass.base)).filter((c) => ["A", "B", "Best"].includes(c))) {
	for (const job of dirs(join(ROOT, pass.base, config))) {
		for (const trial of dirs(join(ROOT, pass.base, config, job))) {
			const tdir = join(ROOT, pass.base, config, job, trial);
			const resultFile = join(tdir, "result.json");
			if (!existsSync(resultFile)) continue;
			const r = JSON.parse(readFileSync(resultFile, "utf8"));
			const rewards = r.verifier_result?.rewards ?? null;
			const reward = rewards ? (rewards.reward ?? Object.values(rewards)[0]) : null;
			const a = r.agent_result ?? {};
			const row = {
				pair: pass.pair,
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
				wall_clock_s: r.started_at && r.finished_at ? (Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000 : null,
				source: relative(ROOT, resultFile),
			};
			const traceFile = join(tdir, "agent", "routed-harness", "decisions.jsonl");
			if (existsSync(traceFile)) {
				const lines = readFileSync(traceFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
				const usage = lines.filter((l) => l.type === "usage");
				const sum = (k) => usage.reduce((s, u) => s + (u.priced_at_policy?.[k] ?? 0), 0);
				row.priced_usd = sum("totalUsd");
				row.cached_input_usd = sum("cachedInputUsd");
				row.uncached_input_usd = sum("uncachedInputUsd");
				row.output_usd = sum("outputUsd");
				row.calls = usage.length;
				row.median_call_latency_ms = median(usage.map((u) => u.latency_ms).filter((x) => typeof x === "number"));
				row.switches = lines.filter((l) => l.type === "decision" && l.switched).length;
				row.plugin_loaded = lines.some((l) => l.type === "plugin_loaded");
				row.trace = `traces/${pass.pair}/${config}/${String(r.task_name).split("/").pop()}.jsonl`;
				mkdirSync(join(ROOT, "traces", pass.pair, config), { recursive: true });
				const outcome = { type: "outcome", task: r.task_name, trial: row.trial, reward, resolved: row.resolved, source: row.source };
				writeFileSync(join(ROOT, row.trace), `${[...lines, outcome].map((l) => JSON.stringify(l)).join("\n")}\n`);
			} else if (row.input_tokens !== null) {
				// Stock Pi runs (A, B): one model, priced from Harbor's token totals.
				const model = config === "A" ? policy.pinned_model_when_off : policy.tiers[0].model;
				const pr = pricedAt(model, row.input_tokens, row.cached_tokens ?? 0, row.output_tokens ?? 0);
				row.priced_usd = pr?.totalUsd ?? null;
				row.cached_input_usd = pr?.cachedInputUsd ?? null;
				row.uncached_input_usd = pr?.uncachedInputUsd ?? null;
				row.output_usd = pr?.outputUsd ?? null;
				row.switches = 0;
				const lat = piCallLatencies(join(tdir, "agent"));
				row.calls = lat.length || null;
				row.median_call_latency_ms = median(lat);
			}
			rows.push(row);
		}
	}
}
}
writeFileSync(join(ROOT, "runs", "summary.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
console.log(`${rows.length} trials joined into runs/summary.jsonl`);
