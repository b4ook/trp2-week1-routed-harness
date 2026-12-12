/**
 * Session features: signals read from the run itself.
 *
 * Everything here is computed from the conversation Pi passes to `route()`, so it needs no
 * extra state and is the same on replay. A "turn" is one assistant message.
 */

/** The parts of Pi's message types this module reads. Structural, so tests need no Pi install. */
export interface MsgText {
	type: "text";
	text: string;
}
export interface MsgToolCall {
	type: "toolCall";
	id: string;
	name: string;
	arguments: Record<string, unknown>;
}
export type Msg =
	| { role: "system"; content: string | MsgText[] }
	| { role: "user"; content: string | MsgText[] }
	| {
			role: "assistant";
			content: (MsgText | MsgToolCall | { type: "thinking" })[];
			provider?: string;
			model?: string;
			thinkingLevel?: string;
			timestamp?: number;
			durationMs?: number;
			usage?: { input: number; output: number; cacheRead: number; cacheWrite: number };
	  }
	| { role: "toolResult"; toolCallId: string; toolName: string; content: MsgText[]; isError: boolean };

export interface SessionFeatures {
	/** Assistant turns so far. */
	turns: number;
	/** Estimated prompt size of the next call, in tokens. */
	prefixTokens: number;
	/** Where prefixTokens came from: the provider's usage on the last call, or a characters/4 estimate. */
	prefixSource: "reported" | "estimated";
	/** Within the last `window` turns. */
	failedCommands: number;
	failingTestRuns: number;
	passingTestRuns: number;
	/** Highest number of successful edits to one file within the window. */
	maxSameFileEdits: number;
	/** Turns since the last successful edit or write (or since the start). */
	turnsWithoutProgress: number;
	/** Consecutive most-recent turns whose tool results had no error and no failing test. */
	cleanTurnsInARow: number;
	/** Paths the session has read, edited or written, plus paths named in the task text. */
	pathsSeen: string[];
	/** Text of the first user message, for engines that read the task. */
	taskText: string;
	/** Latency of the last call in ms, when Pi recorded it. */
	lastCallLatencyMs?: number;
	/** Timestamp of the last assistant message (ms). */
	lastCallAt?: number;
}

const TEST_COMMAND = /\b(pytest|py\.test|tox|nox|unittest|npm (run )?test|yarn test|pnpm test|jest|vitest|go test|cargo test|mvn test|gradle test|rspec|phpunit)\b/;
const TEST_FAILED = /(\b\d+ failed\b|\bFAILED\b|\bFAIL\b|AssertionError|Traceback \(most recent call last\)|\bERRORS?\b.*collect|Tests? failed)/;
const TEST_PASSED = /(\b\d+ passed\b(?!.*\bfailed\b)|\bOK\b \(|All tests passed|\btest result: ok\b)/;
const PATH_IN_TEXT = /(?:^|[\s`'"(])((?:[\w.-]+\/)+[\w.-]+\.\w+)/g;
const EDIT_TOOLS = new Set(["edit", "write"]);
const FILE_TOOLS = new Set(["read", "edit", "write"]);

function textOf(content: string | MsgText[] | undefined): string {
	if (!content) return "";
	if (typeof content === "string") return content;
	return content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
}

function pathArg(args: Record<string, unknown>): string | undefined {
	const value = args.path ?? args.file_path ?? args.filePath;
	return typeof value === "string" ? value : undefined;
}

export function pathsInText(text: string): string[] {
	const found = new Set<string>();
	for (const match of text.matchAll(PATH_IN_TEXT)) found.add(match[1]);
	return [...found];
}

export function computeFeatures(messages: readonly Msg[], window: number): SessionFeatures {
	const assistantIdx: number[] = [];
	messages.forEach((m, i) => m.role === "assistant" && assistantIdx.push(i));
	const turns = assistantIdx.length;
	const firstUser = messages.find((m) => m.role === "user");
	const taskText = firstUser && firstUser.role === "user" ? textOf(firstUser.content) : "";

	// Map tool call ids to their calls, so results can be read with their arguments.
	const calls = new Map<string, MsgToolCall>();
	for (const m of messages) {
		if (m.role !== "assistant") continue;
		for (const block of m.content) if (block.type === "toolCall") calls.set(block.id, block as MsgToolCall);
	}

	// Per-turn outcome, in order: for each assistant turn, the tool results that follow it.
	interface TurnOutcome {
		failedCommand: boolean;
		failingTest: boolean;
		passingTest: boolean;
		editedPaths: string[];
		anyError: boolean;
	}
	const outcomes: TurnOutcome[] = [];
	const pathsSeen = new Set<string>(pathsInText(taskText));
	for (let t = 0; t < assistantIdx.length; t++) {
		const start = assistantIdx[t] + 1;
		const end = t + 1 < assistantIdx.length ? assistantIdx[t + 1] : messages.length;
		const outcome: TurnOutcome = { failedCommand: false, failingTest: false, passingTest: false, editedPaths: [], anyError: false };
		for (let i = start; i < end; i++) {
			const m = messages[i];
			if (m.role !== "toolResult") continue;
			const call = calls.get(m.toolCallId);
			const args = call?.arguments ?? {};
			const out = textOf(m.content);
			if (m.isError) outcome.anyError = true;
			if (FILE_TOOLS.has(m.toolName)) {
				const p = pathArg(args);
				if (p) pathsSeen.add(p);
				if (p && EDIT_TOOLS.has(m.toolName) && !m.isError) outcome.editedPaths.push(p);
			}
			if (m.toolName === "bash") {
				const command = typeof args.command === "string" ? args.command : "";
				const isTest = TEST_COMMAND.test(command);
				if (isTest && (TEST_FAILED.test(out) || m.isError)) outcome.failingTest = true;
				else if (isTest && TEST_PASSED.test(out)) outcome.passingTest = true;
				else if (m.isError) outcome.failedCommand = true;
			}
		}
		outcomes.push(outcome);
	}

	const recent = outcomes.slice(-window);
	const editsPerFile = new Map<string, number>();
	for (const o of recent) for (const p of o.editedPaths) editsPerFile.set(p, (editsPerFile.get(p) ?? 0) + 1);

	let turnsWithoutProgress = 0;
	for (let i = outcomes.length - 1; i >= 0 && outcomes[i].editedPaths.length === 0; i--) turnsWithoutProgress++;

	let cleanTurnsInARow = 0;
	for (let i = outcomes.length - 1; i >= 0; i--) {
		const o = outcomes[i];
		if (o.anyError || o.failingTest || o.failedCommand) break;
		cleanTurnsInARow++;
	}

	// Prefix size: the last call's reported prompt tokens plus what was added after it.
	let prefixTokens: number;
	let prefixSource: "reported" | "estimated" = "estimated";
	const lastIdx = assistantIdx.at(-1);
	const last = lastIdx !== undefined ? messages[lastIdx] : undefined;
	const charsAfter = (from: number) =>
		messages.slice(from).reduce((n, m) => n + JSON.stringify(m.content ?? "").length, 0);
	if (last && last.role === "assistant" && last.usage && last.usage.input + last.usage.cacheRead + last.usage.cacheWrite > 0) {
		const u = last.usage;
		prefixTokens = u.input + u.cacheRead + u.cacheWrite + u.output + Math.ceil(charsAfter((lastIdx ?? 0) + 1) / 4);
		prefixSource = "reported";
	} else {
		prefixTokens = Math.ceil(charsAfter(0) / 4);
	}

	return {
		turns,
		prefixTokens,
		prefixSource,
		failedCommands: recent.filter((o) => o.failedCommand).length,
		failingTestRuns: recent.filter((o) => o.failingTest).length,
		passingTestRuns: recent.filter((o) => o.passingTest).length,
		maxSameFileEdits: Math.max(0, ...editsPerFile.values()),
		turnsWithoutProgress,
		cleanTurnsInARow,
		pathsSeen: [...pathsSeen],
		taskText,
		lastCallLatencyMs: last && last.role === "assistant" ? last.durationMs : undefined,
		lastCallAt: last && last.role === "assistant" ? last.timestamp : undefined,
	};
}
