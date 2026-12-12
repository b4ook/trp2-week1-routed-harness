/**
 * Plain-words output for the engineer: the /route explanation and the end-of-task receipt.
 */
import { reportedCost } from "./cost.ts";
import type { Decision } from "./decide.ts";
import type { Policy } from "./policy.ts";

const RULE_WORDS: Record<string, string> = {
	stay: "nothing called for a change, so it stayed",
	routing_off: "routing is off, so it used the pinned model",
	direct_request_stays: "this was a summary or extension call, so it stayed",
	"no_switch:retry": "this was a retry, so it stayed on the same model",
	"no_switch:min_dwell": "it switched too recently, so it stayed",
	"no_switch:payback": "switching would not pay back the cache rebuild, so it stayed",
	"step_down:clean_turns": "recent turns were clean, so it stepped down",
	"step_down_blocked:not_enough_clean_turns": "the engine suggested stepping down, but there were not enough clean turns yet",
	cost_ceiling: "the task reached its cost ceiling, so it moved to the cheapest allowed tier",
	latency_target: "the last call was slower than the latency target, so it stepped down",
	cache_cold_switch_allowed: "the cache was already cold, so the switch cost nothing extra",
};

function ruleWords(rule: string): string {
	if (RULE_WORDS[rule]) return RULE_WORDS[rule];
	if (rule.startsWith("step_up:")) return `the session showed trouble (${rule.slice(8).replaceAll(",", ", ")}), so it stepped up`;
	if (rule.startsWith("floor:")) return `the work touches ${rule.slice(6)}, so the policy floor applied`;
	if (rule.startsWith("engine:")) return `it followed the ${rule.slice(7)} engine's advice`;
	return rule;
}

export interface LoggedDecision {
	decision: Decision;
	adviceReason?: string;
	engine: string;
	turn: number;
}

export function explainDecision(d: LoggedDecision): string {
	const x = d.decision;
	let line = `Turn ${d.turn}: ${x.model} (${x.thinking}). ${ruleWords(x.rule)[0].toUpperCase()}${ruleWords(x.rule).slice(1)}.`;
	if (d.adviceReason) line += ` Engine ${d.engine}: ${d.adviceReason}`;
	if (x.estimate) {
		const e = x.estimate;
		line += ` Next call estimate: stay $${e.stay.totalUsd.toFixed(5)}${e.stay.cacheWarm ? " (warm)" : " (cold)"}, switch $${e.switch.totalUsd.toFixed(5)}; over ${e.horizonCalls} calls ${e.switchPays ? "switching pays" : "staying is cheaper"}.`;
	}
	return line;
}

export interface CallUsage {
	model: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	latencyMs?: number;
}

export interface Receipt {
	calls: number;
	switches: number;
	model_mix: Record<string, { calls: number; input_tokens: number; output_tokens: number; cost_usd: number }>;
	cost_usd: { cached_input: number; uncached_input: number; output: number; total: number };
	cache_hit_rate: number | null;
	estimated_cost_if_pinned_to_a_usd: number;
	estimate_note: string;
}

export function buildReceipt(policy: Policy, calls: CallUsage[], switches: number): Receipt {
	const mix: Receipt["model_mix"] = {};
	const cost = { cached_input: 0, uncached_input: 0, output: 0, total: 0 };
	let pinned = 0;
	let cachedTokens = 0;
	let promptTokens = 0;
	for (const c of calls) {
		const r = reportedCost(policy, c.model, c);
		const m = (mix[c.model] ??= { calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 });
		m.calls++;
		m.input_tokens += c.input + c.cacheRead + c.cacheWrite;
		m.output_tokens += c.output;
		m.cost_usd += r.totalUsd;
		cost.cached_input += r.cachedInputUsd;
		cost.uncached_input += r.uncachedInputUsd;
		cost.output += r.outputUsd;
		cost.total += r.totalUsd;
		pinned += reportedCost(policy, policy.pinned_model_when_off, c).totalUsd;
		cachedTokens += c.cacheRead;
		promptTokens += c.input + c.cacheRead + c.cacheWrite;
	}
	return {
		calls: calls.length,
		switches,
		model_mix: mix,
		cost_usd: cost,
		cache_hit_rate: promptTokens > 0 ? cachedTokens / promptTokens : null,
		estimated_cost_if_pinned_to_a_usd: pinned,
		estimate_note:
			"Estimate: the same token counts priced at configuration A's model. A pinned run would have a different cache pattern and a different number of calls.",
	};
}

export function receiptText(r: Receipt): string {
	const mix = Object.entries(r.model_mix)
		.map(([m, v]) => `${m}: ${v.calls} calls, $${v.cost_usd.toFixed(4)}`)
		.join("; ");
	const hit = r.cache_hit_rate === null ? "n/a" : `${(r.cache_hit_rate * 100).toFixed(1)}%`;
	return `Routing receipt: ${r.calls} calls, ${r.switches} switches. ${mix}. Cost $${r.cost_usd.total.toFixed(4)} (cached in $${r.cost_usd.cached_input.toFixed(4)}, uncached in $${r.cost_usd.uncached_input.toFixed(4)}, out $${r.cost_usd.output.toFixed(4)}). Cache hit rate ${hit}. Pinned to A (estimate): $${r.estimated_cost_if_pinned_to_a_usd.toFixed(4)}.`;
}
