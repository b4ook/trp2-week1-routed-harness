/**
 * The interface every decision engine implements. An engine reads session features and
 * suggests a tier with a confidence. It never sees the policy, so engines swap without any
 * policy change, and nothing an engine returns can go below a floor: `decide.ts` applies
 * floors after the engine has answered.
 */
import type { SessionFeatures } from "../features.ts";

export interface EngineInput {
	features: SessionFeatures;
	currentTier: number;
	minTier: number;
	maxTier: number;
}

export interface EngineAdvice {
	engine: string;
	tier: number;
	/** 0 to 1. */
	confidence: number;
	/** One plain sentence for /route and the trace. */
	reason: string;
	/** Engine-specific numbers, logged as-is. */
	detail?: Record<string, number | string | boolean>;
}

export interface Engine {
	name: string;
	/** True when the engine calls a language model. */
	usesLlm: boolean;
	suggest(input: EngineInput): Promise<EngineAdvice> | EngineAdvice;
}
