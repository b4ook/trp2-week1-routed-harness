/**
 * Routing policy: types, loading and strict validation.
 *
 * The policy is the only place where rules live. Engines give advice; `decide.ts` applies
 * this policy to that advice. Validation is strict on purpose: an unknown or missing field
 * fails the load instead of silently falling back to a default (PREDICTIONS.md, S1 row 2).
 */
import { readFileSync } from "node:fs";

export interface ModelPrice {
	id: string;
	provider: string;
	label: string;
	price_per_mtok: { input: number; output: number };
	/** Cache read price as a fraction of the base input price. */
	cache_read_multiplier: number;
	/** Cache write price as a fraction of the base input price (1.25 on Anthropic, 1.0 where writes are free). */
	cache_write_multiplier: number;
	/** How long the provider keeps a cached prefix after the last call. */
	cache_ttl_seconds: number;
}

export interface Tier {
	tier: number;
	name: string;
	model: string;
	thinking: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
}

export interface Policy {
	version: string;
	description: string;
	allowed_models: ModelPrice[];
	tiers: Tier[];
	start_tier: number;
	pinned_model_when_off: string;
	cost_ceiling_usd_per_task: number;
	latency_target_ms: number;
	sensitive_paths: { pattern: string; min_tier: number }[];
	step_up: {
		failed_commands_in_window: number;
		failing_test_runs_in_window: number;
		same_file_edits_in_window: number;
		turns_without_progress: number;
		window_turns: number;
		ignores_payback: boolean;
	};
	step_down: {
		passing_turns_in_a_row: number;
		only_when_cache_cold_or_payback: boolean;
	};
	no_switch: {
		min_dwell_turns: number;
		payback_horizon_calls: number;
		never_switch_mid_retry: boolean;
	};
	effort_change_keeps_cache: boolean;
	expected_output_tokens_per_call: number;
}

type Shape = "string" | "number" | "boolean" | { [key: string]: Shape } | [Shape];

const MODEL_SHAPE: Shape = {
	id: "string",
	provider: "string",
	label: "string",
	price_per_mtok: { input: "number", output: "number" },
	cache_read_multiplier: "number",
	cache_write_multiplier: "number",
	cache_ttl_seconds: "number",
};

const POLICY_SHAPE: Shape = {
	version: "string",
	description: "string",
	allowed_models: [MODEL_SHAPE],
	tiers: [{ tier: "number", name: "string", model: "string", thinking: "string" }],
	start_tier: "number",
	pinned_model_when_off: "string",
	cost_ceiling_usd_per_task: "number",
	latency_target_ms: "number",
	sensitive_paths: [{ pattern: "string", min_tier: "number" }],
	step_up: {
		failed_commands_in_window: "number",
		failing_test_runs_in_window: "number",
		same_file_edits_in_window: "number",
		turns_without_progress: "number",
		window_turns: "number",
		ignores_payback: "boolean",
	},
	step_down: { passing_turns_in_a_row: "number", only_when_cache_cold_or_payback: "boolean" },
	no_switch: { min_dwell_turns: "number", payback_horizon_calls: "number", never_switch_mid_retry: "boolean" },
	effort_change_keeps_cache: "boolean",
	expected_output_tokens_per_call: "number",
};

function check(value: unknown, shape: Shape, path: string, errors: string[]): void {
	if (Array.isArray(shape)) {
		if (!Array.isArray(value)) return void errors.push(`${path}: expected a list`);
		if (value.length === 0) errors.push(`${path}: list is empty`);
		value.forEach((item, i) => check(item, shape[0], `${path}[${i}]`, errors));
		return;
	}
	if (typeof shape === "object") {
		if (typeof value !== "object" || value === null || Array.isArray(value)) {
			return void errors.push(`${path}: expected an object`);
		}
		const record = value as Record<string, unknown>;
		for (const key of Object.keys(shape)) {
			if (!(key in record)) errors.push(`${path}.${key}: missing`);
			else check(record[key], shape[key], `${path}.${key}`, errors);
		}
		for (const key of Object.keys(record)) {
			if (!(key in shape)) errors.push(`${path}.${key}: unknown field`);
		}
		return;
	}
	if (typeof value !== shape) errors.push(`${path}: expected ${shape}`);
}

/** Validate a parsed policy. Returns the list of problems; empty means valid. */
export function validatePolicy(raw: unknown): string[] {
	const errors: string[] = [];
	check(raw, POLICY_SHAPE, "policy", errors);
	if (errors.length) return errors;
	const p = raw as Policy;
	const modelIds = new Set(p.allowed_models.map((m) => m.id));
	const tierNumbers = p.tiers.map((t) => t.tier);
	for (const t of p.tiers) {
		if (!modelIds.has(t.model)) errors.push(`tier ${t.tier}: model ${t.model} is not in allowed_models`);
	}
	if (new Set(tierNumbers).size !== tierNumbers.length) errors.push("tiers: duplicate tier numbers");
	if (!tierNumbers.includes(p.start_tier)) errors.push("start_tier: not a defined tier");
	if (!modelIds.has(p.pinned_model_when_off)) errors.push("pinned_model_when_off: not in allowed_models");
	for (const s of p.sensitive_paths) {
		if (!tierNumbers.includes(s.min_tier)) errors.push(`sensitive_paths ${s.pattern}: min_tier not a defined tier`);
	}
	if (p.no_switch.min_dwell_turns < 1) errors.push("no_switch.min_dwell_turns: must be at least 1");
	if (p.no_switch.payback_horizon_calls < 1) errors.push("no_switch.payback_horizon_calls: must be at least 1");
	if (p.step_up.window_turns < 1) errors.push("step_up.window_turns: must be at least 1");
	return errors;
}

export function loadPolicy(path: string): Policy {
	const raw = JSON.parse(readFileSync(path, "utf8"));
	const errors = validatePolicy(raw);
	if (errors.length) throw new Error(`Routing policy ${path} is invalid:\n- ${errors.join("\n- ")}`);
	return raw as Policy;
}

export function tierByNumber(policy: Policy, tier: number): Tier {
	const found = policy.tiers.find((t) => t.tier === tier);
	if (!found) throw new Error(`Tier ${tier} is not defined`);
	return found;
}

export function priceFor(policy: Policy, modelId: string): ModelPrice {
	const found = policy.allowed_models.find((m) => m.id === modelId);
	if (!found) throw new Error(`Model ${modelId} is not allowed by the policy`);
	return found;
}

export function minTier(policy: Policy): number {
	return Math.min(...policy.tiers.map((t) => t.tier));
}

export function maxTier(policy: Policy): number {
	return Math.max(...policy.tiers.map((t) => t.tier));
}
