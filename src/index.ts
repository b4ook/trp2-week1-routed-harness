/**
 * routed-harness: a Pi extension that routes each LLM call between the models the policy allows.
 *
 * It registers the virtual model `openrouter/routed-auto`. Pi calls `route()` before every
 * request, so a decision made there takes effect on that very call (the "next call" test in
 * test/next-call.test.ts and scripts/next-call-check.sh).
 *
 * Environment:
 *   ROUTED_POLICY      path to the policy file (default: ../policy/routing-policy.json)
 *   ROUTED_ENGINE      rules | logistic (default: rules)
 *   ROUTED_HARNESS=off routing off: every call goes to the policy's pinned model
 *   ROUTED_TRACE_DIR   where decisions.jsonl and receipt.json go
 *   ROUTED_TAKEOVER=1  select openrouter/routed-auto at session start, whatever model was
 *                      passed on the command line (for runners that only accept catalog models)
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type CacheState, reportedCost } from "./cost.ts";
import { type Decision, decide, type RouteReason, type RouterState } from "./decide.ts";
import { engineByName } from "./engines/index.ts";
import { buildReceipt, type CallUsage, explainDecision, type LoggedDecision, receiptText } from "./explain.ts";
import { computeFeatures, type Msg } from "./features.ts";
import { loadPolicy, maxTier, minTier, type Policy, tierByNumber } from "./policy.ts";
import { registerSubtaskTool } from "./subtask.ts";
import { Tracer } from "./trace.ts";

export const PROVIDER = "openrouter";
export const VIRTUAL_ID = "routed-auto";

/** The Pi provider a policy model is served by (each allowed_models entry names its own). */
export function providerOf(policy: Policy, modelId: string): string {
	return policy.allowed_models.find((a) => a.id === modelId)?.provider ?? PROVIDER;
}

interface StoredState {
	tier: number;
	lastSwitchTurn: number;
	switches: number;
}

// Pi's types are used structurally so this file also loads in tests without Pi installed.
// biome-ignore lint/suspicious/noExplicitAny: Pi extension API
type Pi = any;

function here(): string {
	try {
		return dirname(fileURLToPath(import.meta.url));
	} catch {
		return __dirname;
	}
}

export function defaultPolicyPath(): string {
	return process.env.ROUTED_POLICY ?? join(here(), "..", "policy", "routing-policy.json");
}

function lastAssistant(messages: readonly Msg[]) {
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (m.role === "assistant") return m;
	}
	return undefined;
}

export function cacheStateFrom(messages: readonly Msg[], compacted: boolean, now = Date.now()): CacheState {
	const last = lastAssistant(messages);
	if (!last) return { compactedSinceLastCall: compacted };
	const end = last.timestamp !== undefined ? last.timestamp + (last.durationMs ?? 0) : undefined;
	return { model: last.model, idleMs: end !== undefined ? Math.max(0, now - end) : undefined, compactedSinceLastCall: compacted };
}

export function spentFrom(policy: Policy, messages: readonly Msg[]): number {
	let total = 0;
	for (const m of messages) {
		if (m.role !== "assistant" || !m.usage || !m.model) continue;
		if (!policy.allowed_models.some((a) => a.id === m.model)) continue;
		total += reportedCost(policy, m.model, m.usage).totalUsd;
	}
	return total;
}

export interface Router {
	policy: Policy;
	engineName: string;
	decisions: LoggedDecision[];
	calls: CallUsage[];
	off: boolean;
	compacted: boolean;
	pendingDecisionId?: string;
	lastRawUsage?: unknown;
	tracer?: Tracer;
	route(request: {
		reason: RouteReason;
		messages: readonly Msg[];
		state?: StoredState;
		previous?: { model: { id: string }; thinkingLevel?: string };
		failed?: { model: { id: string }; thinkingLevel?: string };
	}): Promise<{ decision: Decision; state: StoredState }>;
}

export function createRouter(policy: Policy, engineName: string): Router {
	const engine = engineByName(engineName);
	let count = 0;
	const router: Router = {
		policy,
		engineName,
		decisions: [],
		calls: [],
		off: process.env.ROUTED_HARNESS === "off",
		compacted: false,
		async route(request) {
			const features = computeFeatures(request.messages, policy.step_up.window_turns);
			const stored: StoredState = request.state ?? { tier: policy.start_tier, lastSwitchTurn: -1_000_000, switches: 0 };
			const first = request.state === undefined && features.turns === 0;
			const state: RouterState = {
				off: router.off,
				tier: stored.tier,
				lastSwitchTurn: stored.lastSwitchTurn,
				spentUsd: spentFrom(policy, request.messages),
				switches: stored.switches,
				decisions: count,
			};
			const cache = cacheStateFrom(request.messages, router.compacted);
			const lo = minTier(policy);
			const hi = maxTier(policy);
			let advice: Awaited<ReturnType<typeof engine.suggest>> | undefined;
			let engineError: string | undefined;
			if (!router.off && request.reason !== "direct") {
				try {
					advice = await engine.suggest({ features, currentTier: stored.tier, minTier: lo, maxTier: hi });
				} catch (error) {
					// An engine failure must not stop the task: the policy decides without advice.
					engineError = String(error);
				}
			}
			const decision = decide({ policy, advice, features, state, cache, reason: request.reason, first });
			router.compacted = false;
			count++;
			const id = `${router.tracer?.sessionId ?? "local"}:${count}`;
			router.pendingDecisionId = id;
			const next: StoredState = decision.switched
				? { tier: decision.tier, lastSwitchTurn: features.turns, switches: stored.switches + 1 }
				: { ...stored, tier: decision.tier };
			const logged: LoggedDecision = { decision, adviceReason: advice?.reason, engine: engine.name, turn: features.turns };
			router.decisions.push(logged);
			router.tracer?.write("decision", {
				decision_id: id,
				reason: request.reason,
				first,
				turn: features.turns,
				engine: engine.name,
				engine_uses_llm: engine.usesLlm,
				engine_error: engineError,
				features,
				cache,
				state_before: state,
				advice,
				tier: decision.tier,
				model: decision.model,
				thinking: decision.thinking,
				rule: decision.rule,
				rules: decision.rules,
				floor_checked: decision.floor.checked,
				floor: decision.floor,
				min_dwell_turns: policy.no_switch.min_dwell_turns,
				switched: decision.switched,
				switch_kind: decision.kind,
				estimate: decision.estimate,
				policy_version: policy.version,
			});
			return { decision, state: next };
		},
	};
	return router;
}

export default async function routedHarness(pi: Pi) {
	const policy = loadPolicy(defaultPolicyPath());
	const router = createRouter(policy, process.env.ROUTED_ENGINE ?? "rules");

	pi.registerVirtualModel({
		provider: PROVIDER,
		id: VIRTUAL_ID,
		name: "Routed (routed-harness)",
		thinkingLevels: ["medium"],
		async route(request: Pi, ctx: Pi) {
			const { decision, state } = await router.route(request);
			const provider = providerOf(policy, decision.model);
			const model = ctx.modelRegistry.find(provider, decision.model);
			if (!model) throw new Error(`routed-harness: model ${provider}/${decision.model} is not in Pi's catalog`);
			if (request.reason === "direct") return { model, thinkingLevel: decision.thinking };
			const same =
				request.state &&
				request.state.tier === state.tier &&
				request.state.switches === state.switches &&
				request.state.lastSwitchTurn === state.lastSwitchTurn;
			return { model, thinkingLevel: decision.thinking, state: same ? request.state : state };
		},
	});

	pi.on("session_start", async (event: Pi, ctx: Pi) => {
		let version = "unknown";
		try {
			version = (await import("@earendil-works/pi-coding-agent")).VERSION;
		} catch {}
		router.tracer = new Tracer(ctx.sessionManager.getSessionId());
		router.tracer.write("plugin_loaded", {
			plugin: "routed-harness",
			pi_version: version,
			policy_version: policy.version,
			engine: router.engineName,
			routing_off: router.off,
			start_reason: event.reason,
			selected_model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined,
			takeover: process.env.ROUTED_TAKEOVER === "1",
		});
		if (process.env.ROUTED_TAKEOVER === "1" && !router.off) {
			const virtual = ctx.modelRegistry.find(PROVIDER, VIRTUAL_ID);
			if (virtual) await pi.setModel(virtual);
		}
	});

	// A stable session id on every OpenRouter request, so sticky provider routing does not change
	// when compaction rewrites the opening messages (PREDICTIONS.md, S4).
	pi.on("before_provider_request", (event: Pi, ctx: Pi) => {
		if (!event?.payload || typeof event.payload !== "object" || ctx?.model?.provider !== PROVIDER) return undefined;
		const sessionId = router.tracer?.sessionId;
		if (!sessionId || event.payload.session_id === sessionId) return undefined;
		return { ...event.payload, session_id: sessionId };
	});

	// Keep the provider's raw usage object, so the parsed cached-token count can be checked
	// against what the provider actually sent (PREDICTIONS.md, last S2/S4 row).
	pi.on("provider_stream_event", (event: Pi) => {
		const usage = event?.data?.usage;
		if (usage && typeof usage === "object") router.lastRawUsage = JSON.parse(JSON.stringify(usage));
	});

	pi.on("after_provider_response", (event: Pi) => {
		if (event?.status >= 400) router.tracer?.write("provider_error", { status: event.status, retry_after: event.headers?.["retry-after"] });
	});

	pi.on("session_compact", async (event: Pi) => {
		router.compacted = true;
		router.tracer?.write("compaction", { reason: event.reason, will_retry: event.willRetry, cache_reset: true });
	});

	pi.on("message_end", async (event: Pi) => {
		const m = event.message;
		if (m?.role !== "assistant" || !m.usage) return;
		const call: CallUsage = {
			model: m.model,
			input: m.usage.input ?? 0,
			output: m.usage.output ?? 0,
			cacheRead: m.usage.cacheRead ?? 0,
			cacheWrite: m.usage.cacheWrite ?? 0,
			latencyMs: m.durationMs,
		};
		if (policy.allowed_models.some((a) => a.id === m.model)) router.calls.push(call);
		router.tracer?.write("usage", {
			decision_id: router.pendingDecisionId,
			provider: m.provider,
			model: m.model,
			thinking: m.thinkingLevel,
			stop_reason: m.stopReason,
			usage: { input: call.input, output: call.output, cached_tokens: call.cacheRead, cache_write_tokens: call.cacheWrite },
			provider_reported_cost_usd: m.usage.cost?.total,
			priced_at_policy: policy.allowed_models.some((a) => a.id === m.model) ? reportedCost(policy, m.model, call) : undefined,
			latency_ms: m.durationMs,
			raw_usage: router.lastRawUsage,
		});
		router.lastRawUsage = undefined;
	});

	pi.on("agent_end", async () => {
		if (!router.tracer) return;
		const receipt = buildReceipt(policy, router.calls, router.decisions.filter((d) => d.decision.switched).length);
		router.tracer.write("receipt", { ...receipt, text: receiptText(receipt) });
		writeFileSync(join(router.tracer.dir, `receipt-${router.tracer.sessionId}.json`), `${JSON.stringify(receipt, null, 2)}\n`);
	});

	pi.registerCommand("route", {
		description: "Explain recent routing decisions. `/route off` pins the model; `/route on` resumes routing.",
		handler: async (args: string, ctx: Pi) => {
			const arg = (args ?? "").trim();
			const say = (text: string) => (ctx.hasUI ? ctx.ui.notify(text, "info") : console.log(text));
			if (arg === "off") {
				router.off = true;
				const pinned = ctx.modelRegistry.find(providerOf(policy, policy.pinned_model_when_off), policy.pinned_model_when_off);
				if (pinned) await pi.setModel(pinned);
				router.tracer?.write("routing_off", { pinned: policy.pinned_model_when_off });
				say(`Routing is off. Every call now goes to ${policy.pinned_model_when_off}.`);
				return;
			}
			if (arg === "on") {
				router.off = false;
				const virtual = ctx.modelRegistry.find(PROVIDER, VIRTUAL_ID);
				if (virtual) await pi.setModel(virtual);
				router.tracer?.write("routing_on", {});
				say("Routing is on again.");
				return;
			}
			if (arg === "receipt") {
				say(receiptText(buildReceipt(policy, router.calls, router.decisions.filter((d) => d.decision.switched).length)));
				return;
			}
			const recent = router.decisions.slice(-5);
			if (recent.length === 0) {
				say(`No routed calls yet. Policy ${policy.version}, engine ${router.engineName}, starting tier ${tierByNumber(policy, policy.start_tier).name}.`);
				return;
			}
			say(recent.map(explainDecision).join("\n"));
		},
	});

	await registerSubtaskTool(pi, policy, router);
}
