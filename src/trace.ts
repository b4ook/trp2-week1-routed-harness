/**
 * Decision records. One JSONL line per event in `<trace dir>/decisions.jsonl`:
 *  - `plugin_loaded`  once per session: Pi version, policy version, engine
 *  - `decision`       before each routed LLM call: engine input and output, rule, estimates
 *  - `usage`          after that call: the usage the provider reported, joined by decision_id
 *  - `compaction`     when Pi compacts: the cache is treated as reset
 *  - `subtask`        a sub-task handed to a fresh context, with its spec and usage
 *  - `receipt`        at the end of the task
 * The task outcome (Harbor's reward) is added after the run by scripts/join-outcomes.ts,
 * because the plugin cannot see the verifier.
 */
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function traceDir(): string {
	if (process.env.ROUTED_TRACE_DIR) return process.env.ROUTED_TRACE_DIR;
	// Inside a Harbor trial, /logs/agent is collected into the job's output.
	if (existsSync("/logs/agent")) return "/logs/agent/routed-harness";
	return join(homedir(), ".pi", "routed-harness");
}

export class Tracer {
	readonly dir: string;
	readonly file: string;
	readonly sessionId: string;

	constructor(sessionId: string, dir = traceDir()) {
		this.dir = dir;
		this.sessionId = sessionId;
		mkdirSync(dir, { recursive: true });
		this.file = join(dir, "decisions.jsonl");
	}

	write(type: string, record: Record<string, unknown>): void {
		const line = JSON.stringify({ type, session_id: this.sessionId, at: new Date().toISOString(), ...record });
		appendFileSync(this.file, `${line}\n`);
	}
}
