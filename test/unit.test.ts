// Run: node --experimental-strip-types --test test/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { callCost, estimateSwitch, isWarm, reportedCost } from "../src/cost.ts";
import { decide, type DecisionInput, floorFor, type RouterState } from "../src/decide.ts";
import { ENGINES } from "../src/engines/index.ts";
import { buildReceipt } from "../src/explain.ts";
import { computeFeatures, type Msg } from "../src/features.ts";
import { createRouter } from "../src/index.ts";
import { loadPolicy, type Policy, priceFor, validatePolicy } from "../src/policy.ts";

const POLICY_PATH = new URL("../policy/routing-policy-openrouter.json", import.meta.url).pathname;
const policy = loadPolicy(POLICY_PATH);
const raw = () => JSON.parse(readFileSync(POLICY_PATH, "utf8"));
const CHEAP = "google/gemma-4-26b-a4b-it:free";
const STRONG = "nvidia/nemotron-3-ultra-550b-a55b:free";

function state(over: Partial<RouterState> = {}): RouterState {
	return { off: false, tier: 1, lastSwitchTurn: -1_000_000, spentUsd: 0, switches: 0, decisions: 0, ...over };
}

let callId = 0;
/** A session: the task, then one assistant turn per step, each with one bash result. */
function session(task: string, steps: { cmd: string; out: string; error: boolean; tool?: string; path?: string }[], model = CHEAP): Msg[] {
	const msgs: Msg[] = [{ role: "user", content: task }];
	for (const s of steps) {
		const id = `c${callId++}`;
		const tool = s.tool ?? "bash";
		const args = tool === "bash" ? { command: s.cmd } : { path: s.path };
		msgs.push({
			role: "assistant",
			model,
			timestamp: Date.now() - 1000,
			durationMs: 500,
			usage: { input: 1000, output: 100, cacheRead: 4000, cacheWrite: 0 },
			content: [{ type: "toolCall", id, name: tool, arguments: args }],
		});
		msgs.push({ role: "toolResult", toolCallId: id, toolName: tool, content: [{ type: "text", text: s.out }], isError: s.error });
	}
	return msgs;
}

function input(messages: Msg[], st: RouterState, over: Partial<DecisionInput> = {}): DecisionInput {
	const features = computeFeatures(messages, policy.step_up.window_turns);
	return {
		policy,
		advice: ENGINES.rules.suggest({ features, currentTier: st.tier, minTier: 1, maxTier: 3 }) as never,
		features,
		state: st,
		cache: { model: CHEAP, idleMs: 1000, compactedSinceLastCall: false },
		reason: "continuation",
		first: false,
		...over,
	};
}

test("policy: the shipped policy validates", () => {
	assert.deepEqual(validatePolicy(raw()), []);
});

test("policy: a missing field fails the load instead of defaulting", () => {
	const p = raw();
	delete p.no_switch.min_dwell_turns;
	assert.ok(validatePolicy(p).some((e) => e.includes("min_dwell_turns")));
});

test("policy: an unknown field fails the load", () => {
	const p = raw();
	p.step_up.typo_field = 1;
	assert.ok(validatePolicy(p).length > 0);
});

test("policy: a tier naming a model outside allowed_models fails", () => {
	const p = raw();
	p.tiers[0].model = "some/other-model";
	assert.ok(validatePolicy(p).length > 0);
});

test("floor: a sensitive path in the task text sets the floor", () => {
	const f = floorFor(policy, [], "Fix rounding in payments/refund.py");
	assert.equal(f.tier, 2);
	assert.deepEqual(f.matched, ["payments/"]);
});

test("floor: a sensitive path read during the session sets the floor", () => {
	assert.equal(floorFor(policy, ["src/auth/session.py"], "Fix the login bug").tier, 2);
});

test("floor: applies after the engine, so the engine cannot go below it", () => {
	const msgs: Msg[] = [{ role: "user", content: "Update ledger/entries.py so totals round half-even." }];
	const st = state();
	const d = decide({ ...input(msgs, st), first: true, reason: "user", advice: { engine: "test", tier: 1, confidence: 1, reason: "always cheap" } });
	assert.equal(d.tier, 2);
	assert.equal(d.model, STRONG);
	assert.equal(d.floor.applied, true);
	assert.ok(d.rule.startsWith("floor:"));
});

test("floor: every decision records that the floor was checked", () => {
	const d = decide(input(session("ordinary task", [{ cmd: "ls", out: "a b", error: false }]), state()));
	assert.equal(d.floor.checked, true);
});

test("step-up: two failed commands raise the tier on the next call", () => {
	const msgs = session("Fix the build", [
		{ cmd: "make", out: "error", error: true },
		{ cmd: "make", out: "error", error: true },
	]);
	const d = decide(input(msgs, state({ tier: 1 })));
	assert.equal(d.tier, 2);
	assert.ok(d.rule.startsWith("step_up:"));
	assert.equal(d.kind, "model");
});

test("step-up: failing test runs are a second, separate signal", () => {
	const msgs = session("Fix the parser", [
		{ cmd: "pytest -q", out: "2 failed, 10 passed", error: true },
		{ cmd: "pytest -q", out: "1 failed, 11 passed", error: true },
	]);
	const f = computeFeatures(msgs, 6);
	assert.equal(f.failingTestRuns, 2);
	assert.equal(f.failedCommands, 0);
	const d = decide(input(msgs, state({ tier: 1 })));
	assert.match(d.rule, /failing_tests/);
});

test("step-down: blocked until enough clean turns", () => {
	const msgs = session("Fix the parser", [{ cmd: "pytest -q", out: "12 passed", error: false }]);
	const d = decide({ ...input(msgs, state({ tier: 2 })), advice: { engine: "test", tier: 1, confidence: 1, reason: "go cheap" } });
	assert.equal(d.tier, 2);
	assert.equal(d.rule, "step_down_blocked:not_enough_clean_turns");
});

test("step-down: allowed after three clean turns when the cache is cold", () => {
	const msgs = session("Fix the parser", [
		{ cmd: "pytest -q", out: "12 passed", error: false },
		{ cmd: "git diff", out: "diff", error: false },
		{ cmd: "pytest -q", out: "12 passed", error: false },
	], STRONG);
	const cold = { model: STRONG, idleMs: 10 * 60 * 1000, compactedSinceLastCall: false };
	const d = decide({ ...input(msgs, state({ tier: 2 })), cache: cold });
	assert.equal(d.tier, 1);
	assert.equal(d.kind, "model");
});

test("step-down: with a warm cache, a cost-driven switch must pay back", () => {
	const msgs = session("Fix the parser", [
		{ cmd: "pytest -q", out: "12 passed", error: false },
		{ cmd: "git diff", out: "diff", error: false },
		{ cmd: "pytest -q", out: "12 passed", error: false },
	], STRONG);
	const warm = { model: STRONG, idleMs: 1000, compactedSinceLastCall: false };
	const d = decide({ ...input(msgs, state({ tier: 2 })), cache: warm });
	assert.ok(d.estimate, "the switch was priced before deciding");
	// Either the switch pays over the horizon and happens, or it is refused by the payback rule.
	if (d.estimate.switchPays) assert.equal(d.tier, 1);
	else assert.equal(d.rule, "no_switch:payback");
});

test("dwell: no switch within min_dwell_turns of the last one", () => {
	const msgs = session("Fix the build", [
		{ cmd: "make", out: "error", error: true },
		{ cmd: "make", out: "error", error: true },
	]);
	const d = decide(input(msgs, state({ tier: 1, lastSwitchTurn: 1 })));
	assert.equal(d.tier, 1);
	assert.equal(d.rule, "no_switch:min_dwell");
});

test("retry: never switch mid-retry", () => {
	const msgs = session("Fix the build", [
		{ cmd: "make", out: "error", error: true },
		{ cmd: "make", out: "error", error: true },
	]);
	const d = decide(input(msgs, state({ tier: 1 }), { reason: "retry" }));
	assert.equal(d.tier, 1);
	assert.equal(d.rule, "no_switch:retry");
});

test("routing off: every call goes to the pinned model", () => {
	const d = decide(input(session("x", []), state({ off: true, tier: 1 })));
	assert.equal(d.model, policy.pinned_model_when_off);
	assert.equal(d.rule, "routing_off");
});

test("cost ceiling: at the ceiling, the cheapest tier is used", () => {
	const msgs = session("Fix", [{ cmd: "ls", out: "ok", error: false }], STRONG);
	const d = decide({ ...input(msgs, state({ tier: 2, spentUsd: 1 })), cache: { compactedSinceLastCall: true } });
	assert.equal(d.tier, 1);
	assert.equal(d.rule, "cost_ceiling");
});

test("engines: the no-LLM engines run without an LLM and swap with no policy change", () => {
	const msgs = session("Fix the build", [
		{ cmd: "make", out: "error", error: true },
		{ cmd: "make", out: "error", error: true },
	]);
	const features = computeFeatures(msgs, 6);
	for (const name of ["rules", "logistic"]) {
		const engine = ENGINES[name];
		assert.equal(engine.usesLlm, false);
		const advice = engine.suggest({ features, currentTier: 1, minTier: 1, maxTier: 3 }) as never;
		const d = decide({ ...input(msgs, state({ tier: 1 })), advice });
		assert.ok(d.tier >= 2, `${name} still steps up, because step-up is a policy rule`);
	}
});

test("cost: a compaction makes the cache cold", () => {
	const price = priceFor(policy, STRONG);
	assert.equal(isWarm({ model: STRONG, idleMs: 10, compactedSinceLastCall: false }, STRONG, price), true);
	assert.equal(isWarm({ model: STRONG, idleMs: 10, compactedSinceLastCall: true }, STRONG, price), false);
	assert.equal(isWarm({ model: STRONG, idleMs: 400_000, compactedSinceLastCall: false }, STRONG, price), false);
	assert.equal(isWarm({ model: CHEAP, idleMs: 10, compactedSinceLastCall: false }, STRONG, price), false);
});

test("cost: switching pays a full prompt; staying warm pays the cache-read price", () => {
	const e = estimateSwitch(policy, STRONG, CHEAP, 100_000, { model: STRONG, idleMs: 1000, compactedSinceLastCall: false });
	assert.equal(e.stay.cacheWarm, true);
	assert.equal(e.switch.cacheWarm, false);
	const expectedStayIn = (100_000 * 0.6 * 0.1) / 1e6;
	assert.ok(Math.abs(e.stay.inputUsd - expectedStayIn) < 1e-12);
	const expectedSwitchIn = (100_000 * 0.09 * 1.0) / 1e6;
	assert.ok(Math.abs(e.switch.inputUsd - expectedSwitchIn) < 1e-12);
});

test("cost: an effort-only change keeps a warm cache when the policy says so", () => {
	const e = estimateSwitch(policy, STRONG, STRONG, 50_000, { model: STRONG, idleMs: 1000, compactedSinceLastCall: false }, true);
	assert.equal(e.switch.cacheWarm, true);
});

test("cost: reported usage is split into cached and uncached input", () => {
	const r = reportedCost(policy, STRONG, { input: 1000, output: 100, cacheRead: 9000, cacheWrite: 0 });
	assert.ok(Math.abs(r.cachedInputUsd - (9000 * 0.6 * 0.1) / 1e6) < 1e-12);
	assert.ok(Math.abs(r.uncachedInputUsd - (1000 * 0.6) / 1e6) < 1e-12);
	assert.ok(Math.abs(callCost(policy, STRONG, 0, true).outputUsd - (800 * 2.4) / 1e6) < 1e-12);
});

test("receipt: model mix, cache hit rate and a labelled pinned-to-A estimate", () => {
	const r = buildReceipt(policy, [
		{ model: CHEAP, input: 1000, output: 100, cacheRead: 3000, cacheWrite: 0 },
		{ model: STRONG, input: 4000, output: 100, cacheRead: 0, cacheWrite: 0 },
	], 1);
	assert.equal(r.calls, 2);
	assert.equal(Object.keys(r.model_mix).length, 2);
	assert.equal(r.cache_hit_rate, 3000 / 8000);
	assert.match(r.estimate_note, /^Estimate/);
});

test("router: state carries the tier across calls, and a switch records its turn", async () => {
	const router = createRouter(policy, "rules");
	const first = await router.route({ reason: "user", messages: [{ role: "user", content: "Fix the build" }] });
	assert.equal(first.decision.tier, 1);
	const msgs = session("Fix the build", [
		{ cmd: "make", out: "error", error: true },
		{ cmd: "make", out: "error", error: true },
	]);
	const second = await router.route({ reason: "continuation", messages: msgs, state: first.state });
	assert.equal(second.decision.model, STRONG);
	assert.equal(second.state.lastSwitchTurn, 2);
	assert.equal(second.state.switches, 1);
});

test("router: ROUTED_HARNESS=off pins the model", async () => {
	process.env.ROUTED_HARNESS = "off";
	const router = createRouter(policy, "logistic");
	delete process.env.ROUTED_HARNESS;
	const r = await router.route({ reason: "user", messages: [{ role: "user", content: "anything" }] });
	assert.equal(r.decision.model, policy.pinned_model_when_off);
});

// Keep the type import used.
export type _P = Policy;

// Laya engine against a local stand-in for `laya-serve` (same /v1/systemone response shape).
async function withFakeLaya(answer: unknown, status: number, fn: (url: string) => Promise<void>) {
	const { createServer } = await import("node:http");
	const server = createServer((req, res) => {
		let body = "";
		req.on("data", (c) => (body += c));
		req.on("end", () => {
			const q = JSON.parse(body);
			assert.ok(q.state.startsWith("Task: "), "Laya reads the task and session signals");
			assert.deepEqual(Object.keys(q.questions.tier.criteria), ["tier_1", "tier_2", "tier_3"]);
			res.writeHead(status, { "content-type": "application/json" });
			res.end(JSON.stringify(answer));
		});
	});
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	const { port } = server.address() as { port: number };
	const before = process.env.LAYA_URL;
	process.env.LAYA_URL = `http://127.0.0.1:${port}`;
	try {
		await fn(process.env.LAYA_URL);
	} finally {
		process.env.LAYA_URL = before;
		if (before === undefined) delete process.env.LAYA_URL;
		server.close();
	}
}

test("laya: its choice becomes the advice, and floors still apply after it", async () => {
	const msgs = session("Fix rounding in payments/ledger.py", []);
	const features = computeFeatures(msgs, 6);
	await withFakeLaya({ answers: { tier: { choice: "tier_1", x_jev_confidence: 0.81, abstain: false, route: "auto" } } }, 200, async () => {
		const advice = await ENGINES.laya.suggest({ features, currentTier: 2, minTier: 1, maxTier: 3 });
		assert.equal(advice.engine, "laya");
		assert.equal(advice.tier, 1);
		assert.equal(advice.confidence, 0.81);
		const d = decide({ ...input(msgs, state({ tier: 2 })), advice, first: true });
		assert.equal(d.tier, 2, "the payments floor holds whatever Laya says");
		assert.equal(d.floor.applied, true);
	});
});

test("laya: an abstain, an error or no sidecar falls back to the rules engine and says so", async () => {
	const msgs = session("Fix the build", []);
	const features = computeFeatures(msgs, 6);
	const inp = { features, currentTier: 2, minTier: 1, maxTier: 3 };
	await withFakeLaya({ answers: { tier: { choice: "tier_3", abstain: true, route: "review" } } }, 200, async () => {
		const a = await ENGINES.laya.suggest(inp);
		assert.equal(a.detail?.laya_fallback, "abstained");
		assert.equal(a.tier, (await ENGINES.rules.suggest(inp)).tier);
	});
	await withFakeLaya({ detail: "busy" }, 503, async () => {
		assert.equal((await ENGINES.laya.suggest(inp)).detail?.laya_fallback, "answered HTTP 503");
	});
	const before = process.env.LAYA_URL;
	process.env.LAYA_URL = "http://127.0.0.1:9";
	try {
		assert.equal((await ENGINES.laya.suggest(inp)).detail?.laya_fallback, "was unreachable");
	} finally {
		if (before === undefined) delete process.env.LAYA_URL;
		else process.env.LAYA_URL = before;
	}
});
