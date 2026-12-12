/**
 * The policy applied to an engine's advice. Pure: same inputs, same decision, so a policy
 * change can be replayed against past traces (scripts/replay.ts).
 *
 * Order (POLICY.md lists the same order):
 *  1. routing off      -> pinned model
 *  2. direct request   -> stay (compaction summaries and extension calls)
 *  3. retry            -> stay on the model that failed (no_switch.never_switch_mid_retry)
 *  4. engine advice    -> candidate tier
 *  5. step-up signals  -> raise the candidate
 *  6. step-down rule   -> lower only after enough clean turns
 *  7. cost ceiling     -> lowest tier once the task's spend reaches the ceiling
 *  8. latency target   -> one tier down when the last call was slower than the target
 *  9. minimum dwell    -> no switch within min_dwell_turns of the last one
 * 10. payback          -> a cost-driven switch must pay back over the horizon
 * 11. floors           -> last, so nothing above can go below a floor
 */
import { type CacheState, estimateSwitch, type SwitchEstimate } from "./cost.ts";
import type { EngineAdvice } from "./engines/types.ts";
import type { SessionFeatures } from "./features.ts";
import { maxTier, minTier, type Policy, tierByNumber } from "./policy.ts";

export type RouteReason = "user" | "continuation" | "retry" | "direct" | "subtask";

export interface RouterState {
	off: boolean;
	tier: number;
	/** Turn index of the last switch (model or effort). -Infinity before the first. */
	lastSwitchTurn: number;
	spentUsd: number;
	switches: number;
	decisions: number;
}

export interface DecisionInput {
	policy: Policy;
	advice: EngineAdvice | undefined;
	features: SessionFeatures;
	state: RouterState;
	cache: CacheState;
	reason: RouteReason;
	/** True on the first call of a session or sub-task: there is no model to stay on. */
	first: boolean;
}

export interface Decision {
	tier: number;
	model: string;
	thinking: string;
	/** The rule that decided the final tier. */
	rule: string;
	/** Every rule that changed or held the candidate, in order. */
	rules: string[];
	candidateFromEngine?: number;
	floor: { checked: true; tier: number; matched: string[]; applied: boolean };
	estimate?: SwitchEstimate;
	switched: boolean;
	kind: "none" | "model" | "effort";
}

export function floorFor(policy: Policy, paths: readonly string[], taskText: string): { tier: number; matched: string[] } {
	let tier = minTier(policy);
	const matched: string[] = [];
	for (const rule of policy.sensitive_paths) {
		const hit = paths.some((p) => p.includes(rule.pattern)) || taskText.includes(rule.pattern);
		if (hit) {
			matched.push(rule.pattern);
			tier = Math.max(tier, rule.min_tier);
		}
	}
	return { tier, matched };
}

export function decide(input: DecisionInput): Decision {
	const { policy, advice, features: f, state, cache, reason, first } = input;
	const lo = minTier(policy);
	const hi = maxTier(policy);
	const current = state.tier;
	const rules: string[] = [];
	const floor = floorFor(policy, f.pathsSeen, f.taskText);

	const finish = (tier: number, rule: string, estimate?: SwitchEstimate): Decision => {
		let final = tier;
		let finalRule = rule;
		let applied = false;
		if (!state.off && final < floor.tier) {
			final = floor.tier;
			applied = true;
			finalRule = `floor:${floor.matched.join(",")}`;
			rules.push(finalRule);
		}
		const t = tierByNumber(policy, final);
		const prev = tierByNumber(policy, current);
		const kind = first || final === current ? "none" : t.model === prev.model ? "effort" : "model";
		let est = estimate;
		if (kind !== "none" && !est) {
			est = estimateSwitch(policy, prev.model, t.model, f.prefixTokens, cache, kind === "effort");
		}
		return {
			tier: final,
			model: state.off ? policy.pinned_model_when_off : t.model,
			thinking: t.thinking,
			rule: finalRule,
			rules,
			candidateFromEngine: advice?.tier,
			floor: { checked: true, tier: floor.tier, matched: floor.matched, applied },
			estimate: est,
			switched: kind !== "none",
			kind,
		};
	};

	if (state.off) {
		rules.push("routing_off");
		const pinned = policy.tiers.find((t) => t.model === policy.pinned_model_when_off) ?? tierByNumber(policy, current);
		return { ...finish(pinned.tier, "routing_off"), model: policy.pinned_model_when_off, switched: false, kind: "none" };
	}
	if (reason === "direct" && !first) {
		rules.push("direct_request_stays");
		return finish(current, "direct_request_stays");
	}
	if (reason === "retry" && policy.no_switch.never_switch_mid_retry && !first) {
		rules.push("no_switch:retry");
		return finish(current, "no_switch:retry");
	}

	// 4. Engine advice.
	let candidate = advice ? Math.min(hi, Math.max(lo, advice.tier)) : first ? policy.start_tier : current;
	let rule = advice ? `engine:${advice.engine}` : "engine_unavailable";
	rules.push(rule);
	if (first) return finish(candidate, rule);

	// 5. Step-up signals from the run.
	const su = policy.step_up;
	const signals: string[] = [];
	if (f.failedCommands >= su.failed_commands_in_window) signals.push("failed_commands");
	if (f.failingTestRuns >= su.failing_test_runs_in_window) signals.push("failing_tests");
	if (f.maxSameFileEdits >= su.same_file_edits_in_window) signals.push("same_file_edits");
	if (f.turnsWithoutProgress >= su.turns_without_progress) signals.push("no_progress");
	const steppingUp = signals.length > 0 && current < hi;
	if (steppingUp) {
		candidate = Math.max(candidate, current + 1);
		rule = `step_up:${signals.join(",")}`;
		rules.push(rule);
	}

	// 6. Step-down only after enough clean turns.
	if (!steppingUp && candidate < current) {
		if (f.cleanTurnsInARow >= policy.step_down.passing_turns_in_a_row) {
			rule = "step_down:clean_turns";
			rules.push(rule);
		} else {
			candidate = current;
			rule = "step_down_blocked:not_enough_clean_turns";
			rules.push(rule);
		}
	}

	// 7. Cost ceiling.
	if (state.spentUsd >= policy.cost_ceiling_usd_per_task && candidate > lo) {
		candidate = lo;
		rule = "cost_ceiling";
		rules.push(rule);
	}

	// 8. Latency target.
	if (!steppingUp && f.lastCallLatencyMs !== undefined && f.lastCallLatencyMs > policy.latency_target_ms && candidate > lo && candidate >= current) {
		candidate = Math.max(lo, current - 1);
		rule = "latency_target";
		rules.push(rule);
	}

	if (candidate === current) return finish(current, rule === `engine:${advice?.engine}` ? "stay" : rule);

	// 9. Minimum dwell.
	const sinceSwitch = f.turns - state.lastSwitchTurn;
	if (sinceSwitch < policy.no_switch.min_dwell_turns) {
		rules.push("no_switch:min_dwell");
		return finish(current, "no_switch:min_dwell");
	}

	// 10. Payback for cost-driven switches.
	const from = tierByNumber(policy, current);
	const to = tierByNumber(policy, candidate);
	const estimate = estimateSwitch(policy, from.model, to.model, f.prefixTokens, cache, from.model === to.model);
	const qualityDriven = steppingUp && su.ignores_payback;
	if (!qualityDriven && !estimate.switchPays) {
		const cold = !estimate.stay.cacheWarm;
		if (!(policy.step_down.only_when_cache_cold_or_payback && cold)) {
			rules.push("no_switch:payback");
			return finish(current, "no_switch:payback", estimate);
		}
		rules.push("cache_cold_switch_allowed");
	}

	return finish(candidate, rule, estimate);
}
