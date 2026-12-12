// Print the results table from runs/summary.jsonl. Every number comes from a trial's result.json.
// Usage: node scripts/results.mjs > runs/results-table.md
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const rows = readFileSync(`${ROOT}runs/summary.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const by = Object.groupBy(rows, (r) => r.config);
console.log("| Config | Trials | Resolved | Errors | Cost at policy prices (USD) | Cost per resolved (USD) | Cache hit rate |");
console.log("|---|---|---|---|---|---|---|");
for (const config of ["A", "B", "Best", ...Object.keys(by).filter((c) => !["A", "B", "Best"].includes(c))]) {
	const rs = by[config];
	if (!rs) continue;
	const resolved = rs.filter((r) => r.resolved).length;
	const errors = rs.filter((r) => r.error).length;
	const cost = rs.reduce((s, r) => s + (r.priced_usd ?? 0), 0);
	const inTok = rs.reduce((s, r) => s + (r.input_tokens ?? 0), 0);
	const cached = rs.reduce((s, r) => s + (r.cached_tokens ?? 0), 0);
	console.log(`| ${config} | ${rs.length} | ${resolved} | ${errors} | ${cost.toFixed(4)} | ${resolved ? (cost / resolved).toFixed(4) : "n/a"} | ${inTok ? ((cached / inTok) * 100).toFixed(1) + "%" : "n/a"} |`);
}
console.log("\nPer task:\n\n| Task | A | B | Best |\n|---|---|---|---|");
const tasks = [...new Set(rows.map((r) => r.task))].sort();
const cell = (c, t) => {
	const r = rows.find((x) => x.config === c && x.task === t);
	return r ? (r.error ? "error" : r.resolved ? "pass" : "fail") : "-";
};
for (const t of tasks) console.log(`| ${t} | ${cell("A", t)} | ${cell("B", t)} | ${cell("Best", t)} |`);
