/**
 * Laya engine: asks a local Laya sidecar (pip laya 0.6.0, `laya-serve`) to pick a tier.
 * Laya is a non-autoregressive decision model: one forward pass of a frozen encoder, a typed
 * choice with calibrated probabilities, and an explicit abstain. It runs on the same machine
 * (CPU), so no task text leaves the host. Like every engine it only advises: it never sees the
 * policy, and decide.ts applies floors after it answers.
 *
 * When Laya abstains, is slow or is down, the engine answers with the rules engine's advice and
 * says so in `detail.laya_fallback`, so routing never waits on the sidecar.
 *
 * LAYA_URL (default http://127.0.0.1:8765) and LAYA_TIMEOUT_MS (default 4000) configure it.
 */
import { rulesEngine } from "./rules.ts";
import type { Engine, EngineAdvice, EngineInput } from "./types.ts";

const TASK_CHARS = 4000;

/** Plain-language criteria per tier, lowest to highest; Laya reads these as the choice options. */
function criteria(minTier: number, maxTier: number): Record<string, string> {
	const out: Record<string, string> = {};
	for (let t = minTier; t <= maxTier; t++) {
		if (t === minTier) out[`tier_${t}`] = "Cheapest model: a small, ordinary, well-specified change, or a session that is going smoothly with tests passing.";
		else if (t === maxTier) out[`tier_${t}`] = "Strongest model: hard debugging, concurrency, security or performance work, or a session with repeated failures and no progress.";
		else out[`tier_${t}`] = "Middle model: work of ordinary difficulty that needs some reasoning, or a session with an occasional failure.";
	}
	return out;
}

/** The text Laya reads: the task, then the session signals, in plain words. */
export function layaState(input: EngineInput): string {
	const f = input.features;
	return [
		`Task: ${f.taskText.slice(0, TASK_CHARS)}`,
		`Session so far: ${f.turns} turns; current tier ${input.currentTier}; ${f.failedCommands} failed commands and ${f.failingTestRuns} failing test runs recently; ${f.passingTestRuns} passing test runs; the same file edited up to ${f.maxSameFileEdits} times; ${f.turnsWithoutProgress} turns without progress; ${f.cleanTurnsInARow} clean turns in a row.`,
	].join("\n");
}

async function fallback(input: EngineInput, why: string, extra: Record<string, number | string | boolean> = {}): Promise<EngineAdvice> {
	const advice = await rulesEngine.suggest(input);
	return {
		...advice,
		engine: "laya",
		reason: `Laya ${why}; used the rules engine: ${advice.reason}`,
		detail: { ...(advice.detail ?? {}), ...extra, laya_fallback: why },
	};
}

export const layaEngine: Engine = {
	name: "laya",
	usesLlm: true,
	async suggest(input: EngineInput): Promise<EngineAdvice> {
		const url = `${(process.env.LAYA_URL ?? "http://127.0.0.1:8765").replace(/\/$/, "")}/v1/systemone`;
		const timeoutMs = Number(process.env.LAYA_TIMEOUT_MS ?? 4000);
		const body = {
			state: layaState(input),
			questions: { tier: { type: "choice", instructions: "Which model tier should handle the next step of this coding task?", criteria: criteria(input.minTier, input.maxTier) } },
		};
		const t0 = Date.now();
		let res: Response;
		try {
			res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
		} catch (error) {
			return fallback(input, (error as Error)?.name === "TimeoutError" ? "timed out" : "was unreachable", { laya_ms: Date.now() - t0 });
		}
		const ms = Date.now() - t0;
		if (!res.ok) return fallback(input, `answered HTTP ${res.status}`, { laya_ms: ms });
		const out = (await res.json().catch(() => undefined)) as { answers?: Record<string, Record<string, unknown>> } | undefined;
		const a = out?.answers?.tier;
		const choice = typeof a?.choice === "string" ? a.choice : undefined;
		const m = choice?.match(/^tier_(\d+)$/);
		if (!a || !m) return fallback(input, "gave no usable answer", { laya_ms: ms });
		const confidence = typeof a.x_jev_confidence === "number" ? a.x_jev_confidence : typeof a.confidence === "number" ? a.confidence : 0.5;
		const detail: Record<string, number | string | boolean> = { laya_ms: ms, laya_choice: choice!, laya_abstain: a.abstain === true, laya_route: String(a.route ?? "") };
		if (Array.isArray(a.prediction_set)) detail.laya_prediction_set = (a.prediction_set as unknown[]).join(",");
		// Laya's own calibrated "I should not decide": do not act on a guess.
		if (a.abstain === true) return fallback(input, "abstained", detail);
		const tier = Math.min(input.maxTier, Math.max(input.minTier, Number(m[1])));
		return { engine: "laya", tier, confidence, reason: `Laya chose ${choice} with confidence ${confidence.toFixed(2)}.`, detail };
	},
};
