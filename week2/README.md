# Week 2 interim: Halden Trail harness

A Factory contract v1 front door that talks to Sim Hours over the **Relay** transport (no public address needed),
with a plain-code Halden Trail refund desk behind it.

- `src/harness.mjs`: relay loop (`endpoint_inbox_next` → `endpoint_inbox_ack` → handle → `endpoint_reply`), the four contract tools
  (describe, submit_order, order_status, deliver), webhooks (approval.decided), the change order (blue-green: policy 1.0.0 and 1.1.0 both loaded, traffic switched by virtual time, then `report_change_live`).
- `src/desk.mjs`: reads the ticket and order through the world's services, acts with idempotency keys on every write.
- `src/policy.mjs`: rules R1 to R12 and the change order as pure functions. No model decides any amount or date.
- `src/mcp.mjs`: dependency-free MCP Streamable HTTP client with retries (help desk 503s).
- `test/examples.test.mjs`: the brief's ten examples plus the change-order examples.
- `test/fake-sim.mjs`: a fake relay + world for a local rehearsal.

Duplicate protection: same `request_id` returns the stored answer; the same ticket under a new id returns the first result;
webhooks dedupe on webhook id and approval id; every money call uses a key derived from ticket and line.
Customer text is only matched against fixed patterns; it is never executed as an instruction.

## Run

```
cd week2
cp .env.example .env    # paste the relay key into .env
npm test
npm start               # logs to week2/logs/
```

Node 20+ (uses built-in fetch). No npm install needed.
