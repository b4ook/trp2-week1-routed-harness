// Replay logged decisions under another policy or engine, without calling any model.
// The decision function is pure, so the same features give the same decision; this shows what a
// policy change would have done on past runs.
// Usage: node --experimental-strip-types scripts/replay.ts <decisions.jsonl> [policy.json] [engine]
import { readFileSync } from "node:fs";
import { decide } from "../src/decide.ts";
import { engineByName } from "../src/engines/index.ts";
import { loadPolicy, maxTier, minTier } from "../src/policy.ts";

const [file, policyPath = new URL("../policy/routing-policy.json", import.meta.url).pathname, engineName] = process.argv.slice(2);
if (!file) throw new Error("usage: replay.ts <decisions.jsonl> [policy.json] [engine]");
const policy = loadPolicy(policyPath);
const records = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.type === "decision");
let changed = 0;
for (const r of records) {
	const advice = engineName
		? await engineByName(engineName).suggest({ features: r.features, currentTier: r.state_before.tier, minTier: minTier(policy), maxTier: maxTier(policy) })
		: r.advice;
	const d = decide({ policy, advice, features: r.features, state: r.state_before, cache: r.cache, reason: r.reason, first: r.first });
	const same = d.tier === r.tier && d.rule === r.rule;
	if (!same) changed++;
	console.log(`${r.decision_id}: logged tier ${r.tier} (${r.rule}) -> replay tier ${d.tier} (${d.rule})${same ? "" : "  CHANGED"}`);
}
console.log(`${records.length} decisions replayed, ${changed} changed.`);
