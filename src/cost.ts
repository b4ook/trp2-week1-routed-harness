/**
 * Switch pricing: the cost of the next call if we stay, and if we switch.
 *
 * Inputs are the prefix size, whether the cache is warm, and the prices in the policy.
 * A different model cannot read the current model's cache, so a switch always pays a full
 * cache write (or full input price) on the whole prefix. Staying on a warm cache pays the
 * cache-read price. Prices are per million tokens; results are in US dollars.
 */
import { type ModelPrice, type Policy, priceFor } from "./policy.ts";

export interface CacheState {
	/** Model whose cache holds the current prefix, if any. */
	model?: string;
	/** Milliseconds since that model was last called. */
	idleMs?: number;
	/** True when a compaction happened after the last call: the prefix was rewritten. */
	compactedSinceLastCall: boolean;
}

export interface CallEstimate {
	model: string;
	cacheWarm: boolean;
	/** Dollar cost of the prompt of the next call. */
	inputUsd: number;
	/** Dollar cost of the expected output of the next call. */
	outputUsd: number;
	totalUsd: number;
}

export interface SwitchEstimate {
	prefixTokens: number;
	stay: CallEstimate;
	switch: CallEstimate;
	/** Total over the payback horizon: the switch call plus (horizon - 1) warm calls on each side. */
	stayOverHorizonUsd: number;
	switchOverHorizonUsd: number;
	horizonCalls: number;
	/** True when switching is cheaper than staying over the horizon. */
	switchPays: boolean;
}

export function isWarm(cache: CacheState, model: string, price: ModelPrice): boolean {
	if (cache.compactedSinceLastCall) return false;
	if (cache.model !== model) return false;
	if (cache.idleMs === undefined) return false;
	return cache.idleMs < price.cache_ttl_seconds * 1000;
}

/** Cost of one call on `model` with a prompt of `prefixTokens`, warm or cold. */
export function callCost(policy: Policy, model: string, prefixTokens: number, warm: boolean): CallEstimate {
	const price = priceFor(policy, model);
	const perToken = price.price_per_mtok.input / 1_000_000;
	const multiplier = warm ? price.cache_read_multiplier : price.cache_write_multiplier;
	const inputUsd = prefixTokens * perToken * multiplier;
	const outputUsd = (policy.expected_output_tokens_per_call * price.price_per_mtok.output) / 1_000_000;
	return { model, cacheWarm: warm, inputUsd, outputUsd, totalUsd: inputUsd + outputUsd };
}

/**
 * Price staying on `current` against switching to `target`.
 * `sameModelEffortChange` is true when only the thinking level changes; whether that keeps the
 * cache is a policy setting (`effort_change_keeps_cache`), checked against reported usage.
 */
export function estimateSwitch(
	policy: Policy,
	current: string,
	target: string,
	prefixTokens: number,
	cache: CacheState,
	sameModelEffortChange = false,
): SwitchEstimate {
	const horizon = policy.no_switch.payback_horizon_calls;
	const warmNow = isWarm(cache, current, priceFor(policy, current));
	const stay = callCost(policy, current, prefixTokens, warmNow);
	const switchWarm = sameModelEffortChange && policy.effort_change_keeps_cache && warmNow;
	const sw = callCost(policy, target, prefixTokens, switchWarm);
	// After the first call both sides are warm; later prefixes grow, but by the same amount on both sides.
	const stayWarm = callCost(policy, current, prefixTokens, true);
	const targetWarm = callCost(policy, target, prefixTokens, true);
	const stayOverHorizonUsd = stay.totalUsd + (horizon - 1) * stayWarm.totalUsd;
	const switchOverHorizonUsd = sw.totalUsd + (horizon - 1) * targetWarm.totalUsd;
	return {
		prefixTokens,
		stay,
		switch: sw,
		stayOverHorizonUsd,
		switchOverHorizonUsd,
		horizonCalls: horizon,
		switchPays: switchOverHorizonUsd < stayOverHorizonUsd,
	};
}

/** Dollar cost of a call from the usage the provider reported, at policy prices. */
export function reportedCost(
	policy: Policy,
	model: string,
	usage: { input: number; output: number; cacheRead: number; cacheWrite: number },
): { cachedInputUsd: number; uncachedInputUsd: number; outputUsd: number; totalUsd: number } {
	const price = priceFor(policy, model);
	const perIn = price.price_per_mtok.input / 1_000_000;
	const cachedInputUsd = usage.cacheRead * perIn * price.cache_read_multiplier;
	const uncachedInputUsd = usage.input * perIn + usage.cacheWrite * perIn * price.cache_write_multiplier;
	const outputUsd = (usage.output * price.price_per_mtok.output) / 1_000_000;
	return { cachedInputUsd, uncachedInputUsd, outputUsd, totalUsd: cachedInputUsd + uncachedInputUsd + outputUsd };
}
