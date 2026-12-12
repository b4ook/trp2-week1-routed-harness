/**
 * Second level of routing: a sub-task handed to a fresh context with a written spec.
 *
 * The parent model calls the `routed_subtask` tool with a spec (goal, files, facts, done_when).
 * The tier is chosen from the spec alone, by the same engine and policy as the main loop, so
 * floors on sensitive paths still hold. The sub-task runs in a separate `pi` process in JSON
 * mode with no session and routing off (it is pinned to the chosen model), and only its final
 * answer comes back. The parent's prompt cache is untouched: no thinking blocks or history
 * cross between the two contexts.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { decide } from "./decide.ts";
import { engineByName } from "./engines/index.ts";
import { computeFeatures, type Msg } from "./features.ts";
import { maxTier, minTier, type Policy } from "./policy.ts";
import type { Router } from "./index.ts";
import { reportedCost } from "./cost.ts";

export interface SubtaskSpec {
	goal: string;
	files: string[];
	facts: string[];
	done_when: string;
}

export function specText(spec: SubtaskSpec): string {
	return [
		`Goal: ${spec.goal}`,
		`Files: ${spec.files.join(", ") || "(none)"}`,
		"Facts you can rely on:",
		...spec.facts.map((f) => `- ${f}`),
		`Done when: ${spec.done_when}`,
		"Work only on this goal. End with a short report of what you changed and how you checked it.",
	].join("\n");
}

/** Choose the sub-task's tier from its spec alone. */
export async function subtaskDecision(policy: Policy, engineName: string, spec: SubtaskSpec) {
	const messages: Msg[] = [{ role: "user", content: specText(spec) }];
	const features = computeFeatures(messages, policy.step_up.window_turns);
	features.pathsSeen = [...new Set([...features.pathsSeen, ...spec.files])];
	const engine = engineByName(engineName);
	const advice = await engine.suggest({ features, currentTier: policy.start_tier, minTier: minTier(policy), maxTier: maxTier(policy) });
	const decision = decide({
		policy,
		advice,
		features,
		state: { off: false, tier: policy.start_tier, lastSwitchTurn: -1_000_000, spentUsd: 0, switches: 0, decisions: 0 },
		cache: { compactedSinceLastCall: false },
		reason: "subtask",
		first: true,
	});
	return { decision, advice };
}

function piInvocation(args: string[]): { command: string; args: string[] } {
	const script = process.argv[1];
	if (script && existsSync(script) && /pi|cli/.test(basename(script))) return { command: process.execPath, args: [script, ...args] };
	return { command: "pi", args };
}

// biome-ignore lint/suspicious/noExplicitAny: Pi extension API
export async function registerSubtaskTool(pi: any, policy: Policy, router: Router) {
	// typebox ships with Pi; tests never reach this function.
	// biome-ignore lint/suspicious/noExplicitAny: typebox builder
	let Type: any;
	try {
		Type = (await import("typebox")).Type;
	} catch {
		return;
	}
	pi.registerTool({
		name: "routed_subtask",
		label: "Routed sub-task",
		description:
			"Hand a self-contained piece of work to a fresh context. Give a written spec: the goal, the files involved, the facts it can rely on, and when it is done. The harness picks the model for it from the spec and returns only its final report.",
		parameters: Type.Object({
			goal: Type.String({ description: "What the sub-task must achieve, in one or two sentences." }),
			files: Type.Array(Type.String(), { description: "Paths the sub-task will read or change." }),
			facts: Type.Array(Type.String(), { description: "Facts it can rely on without re-checking." }),
			done_when: Type.String({ description: "How to tell the sub-task is finished, ideally a command that passes." }),
		}),
		// biome-ignore lint/suspicious/noExplicitAny: Pi extension API
		async execute(toolCallId: string, params: SubtaskSpec, signal: AbortSignal, _onUpdate: unknown, ctx: any) {
			const { decision, advice } = await subtaskDecision(policy, router.engineName, params);
			const args = ["--mode", "json", "-p", "--no-session", "--provider", policy.allowed_models.find((a) => a.id === decision.model)?.provider ?? "openrouter", "--model", decision.model, "--thinking", decision.thinking, specText(params)];
			const inv = piInvocation(args);
			const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 };
			let finalText = "";
			let stopReason: string | undefined;
			const code: number | null = await new Promise((resolve) => {
				const proc = spawn(inv.command, inv.args, {
					cwd: ctx?.cwd ?? process.cwd(),
					env: { ...process.env, ROUTED_HARNESS: "off" },
					stdio: ["ignore", "pipe", "pipe"],
					signal,
				});
				let buffer = "";
				proc.stdout.on("data", (chunk: Buffer) => {
					buffer += chunk.toString();
					let nl = buffer.indexOf("\n");
					while (nl >= 0) {
						const line = buffer.slice(0, nl);
						buffer = buffer.slice(nl + 1);
						nl = buffer.indexOf("\n");
						try {
							const event = JSON.parse(line);
							if (event.type !== "message_end" || event.message?.role !== "assistant") continue;
							const m = event.message;
							usage.turns++;
							usage.input += m.usage?.input ?? 0;
							usage.output += m.usage?.output ?? 0;
							usage.cacheRead += m.usage?.cacheRead ?? 0;
							usage.cacheWrite += m.usage?.cacheWrite ?? 0;
							stopReason = m.stopReason;
							const text = (m.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("\n");
							if (text) finalText = text;
						} catch {}
					}
				});
				proc.on("close", (c) => resolve(c));
				proc.on("error", () => resolve(-1));
			});
			const cost = reportedCost(policy, decision.model, usage);
			router.tracer?.write("subtask", {
				tool_call_id: toolCallId,
				spec: params,
				engine: router.engineName,
				advice,
				tier: decision.tier,
				model: decision.model,
				thinking: decision.thinking,
				rule: decision.rule,
				floor_checked: decision.floor.checked,
				floor: decision.floor,
				exit_code: code,
				stop_reason: stopReason,
				usage: { ...usage, cached_tokens: usage.cacheRead },
				priced_at_policy: cost,
			});
			const header = `Sub-task ran on ${decision.model} (${decision.thinking}), ${usage.turns} calls, exit ${code}.`;
			return {
				content: [{ type: "text", text: `${header}\n\n${finalText || "(no final report)"}` }],
				details: { model: decision.model, usage, exit_code: code },
			};
		},
	});
}
