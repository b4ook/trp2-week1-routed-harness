/**
 * Logistic engine: no language model. A logistic score over session features gives the
 * probability that the next piece of work needs the strong tier. The weights are set by hand
 * from the tuning runs' reasoning, not trained (KNOWN_GAPS.md), and are logged with each answer.
 */
import type { Engine, EngineAdvice, EngineInput } from "./types.ts";

export const WEIGHTS = {
	bias: -1.2,
	task_kchars: 0.25,
	failed_commands: 0.6,
	failing_tests: 0.8,
	same_file_edits: 0.35,
	turns_without_progress: 0.2,
	clean_turns: -0.4,
	passing_tests: -0.5,
} as const;

export function strongProbability(input: EngineInput): number {
	const f = input.features;
	const z =
		WEIGHTS.bias +
		WEIGHTS.task_kchars * Math.min(f.taskText.length / 1000, 8) +
		WEIGHTS.failed_commands * f.failedCommands +
		WEIGHTS.failing_tests * f.failingTestRuns +
		WEIGHTS.same_file_edits * f.maxSameFileEdits +
		WEIGHTS.turns_without_progress * Math.min(f.turnsWithoutProgress, 10) +
		WEIGHTS.clean_turns * Math.min(f.cleanTurnsInARow, 5) +
		WEIGHTS.passing_tests * f.passingTestRuns;
	return 1 / (1 + Math.exp(-z));
}

export const logisticEngine: Engine = {
	name: "logistic",
	usesLlm: false,
	suggest(input: EngineInput): EngineAdvice {
		const p = strongProbability(input);
		const span = input.maxTier - input.minTier;
		// p below 0.5 suggests the lowest tier; above, tiers spread evenly up to the top one.
		const tier = p < 0.5 ? input.minTier : Math.min(input.maxTier, input.minTier + Math.max(1, Math.ceil((p - 0.5) * 2 * span)));
		return {
			engine: "logistic",
			tier,
			confidence: Math.abs(p - 0.5) * 2,
			reason: `Estimated ${(p * 100).toFixed(0)}% chance the next step needs the strong model.`,
			detail: { p_strong: Number(p.toFixed(4)) },
		};
	},
};
