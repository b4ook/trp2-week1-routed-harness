// A local stand-in for OpenRouter's chat completions endpoint, for the next-call test.
// It records the model each request asked for and plays a fixed script:
// calls 1-3 run a failing shell command, later calls answer with text.
// Usage: node test/mock-openrouter.mjs <port> <log file>
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 18080);
const log = process.argv[3] ?? "mock-requests.jsonl";
let n = 0;

createServer((req, res) => {
	let body = "";
	req.on("data", (c) => (body += c));
	req.on("end", () => {
		let parsed = {};
		try { parsed = JSON.parse(body); } catch {}
		n++;
		appendFileSync(log, `${JSON.stringify({ n, url: req.url, model: parsed.model, reasoning: parsed.reasoning ?? parsed.reasoning_effort ?? null, messages: parsed.messages?.length, session_id: parsed.session_id ?? null })}\n`);
		const prompt = 1000 + n * 200;
		const cached = n > 1 ? prompt - 300 : 0;
		const usage = { prompt_tokens: prompt, completion_tokens: 50, total_tokens: prompt + 50, prompt_tokens_details: { cached_tokens: cached } };
		const base = { id: `mock-${n}`, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: parsed.model };
		res.writeHead(200, { "content-type": "text/event-stream" });
		const send = (o) => res.write(`data: ${JSON.stringify({ ...base, ...o })}\n\n`);
		if (n <= 3) {
			send({ choices: [{ index: 0, delta: { role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${n}`, type: "function", function: { name: "bash", arguments: JSON.stringify({ command: "echo attempt; exit 1" }) } }] } }] });
			send({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
		} else {
			send({ choices: [{ index: 0, delta: { role: "assistant", content: "Done." } }] });
			send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
		}
		send({ choices: [], usage });
		res.write("data: [DONE]\n\n");
		res.end();
	});
}).listen(port, "127.0.0.1", () => console.log(`mock openrouter on ${port}`));
