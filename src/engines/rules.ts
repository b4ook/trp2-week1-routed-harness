/**
 * Rules engine: no language model. Reads the size of the task and the shape of the session.
 * Its suggestion is advice only; step-up, step-down and floors are policy rules in decide.ts.
 */
import type { Engine, EngineAdvice, EngineInput } from "./types.ts";

const HARD_WORDS = /\b(race condition|concurren\w*|deadlock|refactor|regression|segfault|memory leak|thread|async|performance|security)\b/i;

export const rulesEngine: Engine = {
	name: "rules",
	usesLlm: false,
	suggest({ features, currentTier, minTier, maxTier }: EngineInput): EngineAdvice {
		const f = features;
		// First call: judge the task text alone.
		if (f.turns === 0) {
			const long = f.taskText.length > 4000;
			const hard = HARD_WORDS.test(f.taskText);
			const tier = long || hard ? Math.min(maxTier, minTier + 1) : minTier;
			return {
				engine: "rules",
				tier,
				confidence: long || hard ? 0.7 : 0.55,
				reason: long || hard ? "The task text is long or names hard work." : "The task text looks ordinary.",
				detail: { task_chars: f.taskText.length, hard_words: hard },
			};
		}
		// Later calls: suggest the current tier unless the session shape says otherwise.
		if (f.failingTestRuns + f.failedCommands >= 2) {
			return { engine: "rules", tier: Math.min(maxTier, currentTier + 1), confidence: 0.65, reason: "Recent commands or tests failed.", detail: { failures: f.failingTestRuns + f.failedCommands } };
		}
		if (f.cleanTurnsInARow >= 3 && f.passingTestRuns > 0) {
			return { engine: "rules", tier: Math.max(minTier, currentTier - 1), confidence: 0.6, reason: "Tests pass and recent turns are clean.", detail: { clean_turns: f.cleanTurnsInARow } };
		}
		return { engine: "rules", tier: currentTier, confidence: 0.5, reason: "Nothing in the session calls for a change." };
	},
};
