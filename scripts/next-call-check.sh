#!/usr/bin/env bash
# Next-call check: does a routing decision take effect on the very next LLM call?
# Runs Pi with the plugin against test/mock-openrouter.mjs (a local stand-in for OpenRouter that
# plays a fixed script: three failing shell commands, then a text answer). No API key, no cost.
# Pass: the model the plugin decided for each call is the model the mock received for that call.
# Usage: scripts/next-call-check.sh [output dir]   (needs node 22+ and Pi on PATH or PI_BIN)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/traces/selftest-mock}"
PI_BIN="${PI_BIN:-pi}"
PORT="${PORT:-18080}"
WORK="$(mktemp -d)"
mkdir -p "$OUT" "$WORK/agent" "$WORK/work"
rm -f "$OUT/decisions.jsonl" "$OUT/mock-requests.jsonl" "$OUT"/receipt-*.json
echo "{ \"providers\": { \"openrouter\": { \"baseUrl\": \"http://127.0.0.1:$PORT/api/v1\" } } }" > "$WORK/agent/models.json"
node "$ROOT/test/mock-openrouter.mjs" "$PORT" "$OUT/mock-requests.jsonl" > /dev/null &
MOCK=$!
trap 'kill $MOCK 2>/dev/null || true; rm -rf "$WORK"' EXIT
sleep 1
(cd "$WORK/work" && OPENROUTER_API_KEY=mock-key ROUTED_TRACE_DIR="$OUT" "$PI_BIN" --agent-dir "$WORK/agent" --no-extensions \
	-e "$ROOT/src/index.ts" --no-session --mode json -p --provider openrouter --model routed-auto \
	"Fix the failing build in this folder." < /dev/null > "$OUT/pi-events.jsonl")
node -e '
const fs = require("fs");
const out = process.argv[1];
const decisions = fs.readFileSync(out + "/decisions.jsonl", "utf8").trim().split("\n").map(JSON.parse).filter(r => r.type === "decision");
const requests = fs.readFileSync(out + "/mock-requests.jsonl", "utf8").trim().split("\n").map(JSON.parse);
let ok = decisions.length === requests.length && decisions.length > 0;
decisions.forEach((d, i) => {
	const r = requests[i];
	const match = r && r.model === d.model;
	if (!match) ok = false;
	console.log(`call ${i + 1}: decided ${d.model} (${d.rule}) -> sent ${r ? r.model : "nothing"} ${match ? "OK" : "MISMATCH"}`);
});
const switched = decisions.some(d => d.switched);
console.log(switched ? "A switch happened during the run." : "No switch happened, so the check proves less.");
console.log(ok ? "PASS: every decision took effect on its own call." : "FAIL");
process.exit(ok ? 0 : 1);
' "$OUT" | tee "$OUT/RESULT.txt"
