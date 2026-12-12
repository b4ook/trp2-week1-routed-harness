// Print the results table from runs/summary.jsonl. Every number comes from a trial's result.json.
// Usage: node scripts/results.mjs > runs/results-table.md
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const rows = readFileSync(`${ROOT}runs/summary.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const by = Object.groupBy(rows, (r) => r.config);
const med = (xs) => {
	const s = xs.filter((x) => typeof x === "number").sort((a, b) => a - b);
	if (!s.length) return null;
	return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const usd = (x) => (x === null || x === undefined ? "n/a" : x.toFixed(4));
console.log("| Config | Passed / trials | Errors | Cost per passed task (USD): cached in / uncached in / output / total | Cache hit rate | Median latency per LLM call (s) | Median wall-clock per task (min) | Switches |");
console.log("|---|---|---|---|---|---|---|---|");
for (const config of ["A", "B", "Best", ...Object.keys(by).filter((c) => !["A", "B", "Best"].includes(c))]) {
	const rs = by[config];
	if (!rs) continue;
	const resolved = rs.filter((r) => r.resolved).length;
	const errors = rs.filter((r) => r.error).length;
	const sum = (k) => rs.reduce((s, r) => s + (r[k] ?? 0), 0);
	const per = (k) => (resolved ? usd(sum(k) / resolved) : "n/a");
	const inTok = sum("input_tokens");
	const cached = sum("cached_tokens");
	// Median of the per-trial medians: per-call latencies are summarised per trial in summary.jsonl.
	const lat = med(rs.map((r) => r.median_call_latency_ms));
	const wall = med(rs.map((r) => r.wall_clock_s));
	console.log(`| ${config} | ${resolved} / ${rs.length} | ${errors} | ${per("cached_input_usd")} / ${per("uncached_input_usd")} / ${per("output_usd")} / ${per("priced_usd")} | ${inTok ? ((cached / inTok) * 100).toFixed(1) + "%" : "n/a"} | ${lat === null ? "n/a" : (lat / 1000).toFixed(1)} | ${wall === null ? "n/a" : (wall / 60).toFixed(1)} | ${sum("switches")} |`);
}
console.log("\nPer task:\n\n| Task | A | B | Best |\n|---|---|---|---|");
const tasks = [...new Set(rows.map((r) => r.task))].sort();
const cell = (c, t) => {
	const r = rows.find((x) => x.config === c && x.task === t);
	return r ? (r.error ? "error" : r.resolved ? "pass" : "fail") : "-";
};
for (const t of tasks) console.log(`| ${t} | ${cell("A", t)} | ${cell("B", t)} | ${cell("Best", t)} |`);
