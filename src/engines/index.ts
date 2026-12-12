import { layaEngine } from "./laya.ts";
import { logisticEngine } from "./logistic.ts";
import { rulesEngine } from "./rules.ts";
import type { Engine } from "./types.ts";

export const ENGINES: Record<string, Engine> = { rules: rulesEngine, logistic: logisticEngine, laya: layaEngine };

export function engineByName(name: string): Engine {
	const engine = ENGINES[name];
	if (!engine) throw new Error(`Unknown engine ${name}; choose one of ${Object.keys(ENGINES).join(", ")}`);
	return engine;
}
