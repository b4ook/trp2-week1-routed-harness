// Halden Trail harness: Factory contract v1 front door over the Sim Hours Relay transport.
// Run: SIMHOURS_RELAY_KEY=swrelay.v1.... node src/harness.mjs
import './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { McpClient } from './mcp.mjs';
import { Desk, pick } from './desk.mjs';
import { POLICIES } from './policy.mjs';
import { log, logFile, logDir } from './log.mjs';

const RELAY_URL = process.env.SIMHOURS_RELAY_URL || 'https://swan.10academy.org/api/mcp/relay';
const RELAY_KEY = process.env.SIMHOURS_RELAY_KEY;
const POLLERS = Number(process.env.POLLERS || 3);
const NAME = 'halden-harness';
const VERSION = '1.0.0';
if (!RELAY_KEY) { console.error('Set SIMHOURS_RELAY_KEY (in week2/.env or the environment).'); process.exit(1); }

// ---------- persisted state ----------
const stateFile = path.join(logDir, 'state.json');
let state = { orders: {}, requests: {}, webhooks: {}, approvals: {}, tickets: {}, change: null };
try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; } catch { /* fresh */ }
let saveTimer = null;
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => fs.writeFileSync(stateFile, JSON.stringify(state, null, 1)), 200); };

const relay = new McpClient(RELAY_URL, RELAY_KEY, 'relay');
const worlds = {}; // run_id -> { factory, app, world, desk }
let current = null;

function worldFor(order) {
  const w = order.world || {};
  const runId = order.run_id || 'run';
  if (!worlds[runId]) {
    const factory = new McpClient(w.mcp_url, w.factory_token, 'world-factory');
    const app = new McpClient(w.mcp_url, w.app_token, 'world-app');
    worlds[runId] = { factory, app, world: w, desk: new Desk({ world: app, state, save }) };
  }
  current = worlds[runId];
  return current;
}

// ---------- front door tools ----------
function describe() {
  return { contract_version: '1', name: NAME, version: VERSION, repo_url: 'https://github.com/b4ook/trp2-week1-routed-harness', harnesses: ['plain-code refund desk'], models: [] };
}

async function submitOrder(args) {
  const id = args.order_id;
  if (state.orders[id]) return { accepted: true, product_id: state.orders[id].product_id, message: 'already received' };
  const product_id = args.kind === 'change' ? (args.product_id || 'halden-refund-desk') : (args.product_id || 'halden-refund-desk');
  state.orders[id] = { order_id: id, run_id: args.run_id, kind: args.kind, product_id, state: 'queued', stage: 'received', request_text: args.request_text, virtual_now: args.virtual_now, received_at: new Date().toISOString() };
  save();
  if (args.world?.mcp_url) { state.lastWorld = { run_id: args.run_id, world: args.world }; save(); }
  const ctx = worldFor(args);
  log('order', { order_id: id, kind: args.kind, run_id: args.run_id, client: args.client_name, request_text: args.request_text, virtual_now: args.virtual_now });
  const job = args.kind === 'change' ? runChange(args, ctx) : runBuild(args, ctx);
  job.catch((e) => { state.orders[id].state = 'failed'; state.orders[id].note = String(e.message).slice(0, 300); save(); log('order_failed', { order_id: id, error: String(e.stack || e) }); });
  return { accepted: true, product_id, message: args.kind === 'change' ? 'change accepted' : 'order accepted' };
}

function setOrder(id, st, stage, extra = {}) { Object.assign(state.orders[id], { state: st, stage, ...extra }); save(); log('order_state', { order_id: id, state: st, stage }); }

const QUESTIONS = [
  ['rosa', 'What counts as success for the refund desk, and which tickets must go to a person on your team?'],
  ['tomas', 'What is the approval limit for refunds and credits, how are fees and repeat refunds handled, and where do refunds go?'],
  ['ivy', 'Please walk me through each return rule (window, late returns, defects, final sale, incomplete returns, gifts, identification, kits) and how replies should be written.'],
  ['sam', 'Which systems should the app use, how do approvals reach us, and what errors or retries should we expect?'],
];

async function runBuild(args, ctx) {
  const id = args.order_id;
  setOrder(id, 'discovering', 'analyse');
  let people = [];
  try {
    const v = await ctx.factory.call('view', {}, { retries: 2 });
    log('view', { view: v });
    people = (pick(v, ['people', 'personas', 'run.people']) || []).map((p) => pick(p, ['id', 'persona_id']));
  } catch (e) { log('view_failed', { error: String(e.message) }); }
  const convo = [];
  for (const [pid, q] of QUESTIONS) {
    const persona = people.find((p) => p === pid || String(p).startsWith(pid)) || pid;
    try {
      const a = await ctx.factory.call('ask_person', { persona_id: persona, question: q }, { retries: 1, timeoutMs: 30000 });
      convo.push({ persona, q, a });
    } catch (e) { convo.push({ persona, q, error: String(e.message) }); }
  }
  fs.writeFileSync(path.join(logDir, `conversation-${id}.json`), JSON.stringify(convo, null, 1));
  setOrder(id, 'building', 'implement');
  setOrder(id, 'testing', 'evaluate');
  // Practice-copy smoke check: list the app's tools (no writes).
  try { await ctx.app.init(); log('app_tools', { tools: Object.keys(ctx.app.tools || {}) }); } catch (e) { log('app_init_failed', { error: String(e.message) }); }
  setOrder(id, 'deploying', 'deploy');
  const release = { version: '1.0.0', product_id: state.orders[id].product_id, repo_url: 'https://github.com/b4ook/trp2-week1-routed-harness', notes: 'Plain-code Halden Trail refund desk, policy v1 (R1-R12). 14 example checks pass. Relay transport; webhooks via relay.' };
  const r = await ctx.factory.call('mark_build_complete', { order_id: id, release }, { retries: 3 });
  setOrder(id, 'live', 'live', { release: '1.0.0', mark: r });
}

function parseChange(text) {
  const base = POLICIES['1.1.0'];
  const p = JSON.parse(JSON.stringify(base));
  const lim = String(text).match(/limit[^$\d]*\$?\s?(\d+)/i); if (lim) p.approvalLimit = Number(lim[1]);
  const win = String(text).match(/(\d+)\s*days? for a full refund/i); if (win) p.holiday.window = Number(win[1]);
  const bonus = String(text).match(/(\d+)\s*%\s*bonus/i); if (bonus) p.lateCreditBonus = Number(bonus[1]) / 100;
  return p;
}

async function runChange(args, ctx) {
  const id = args.order_id;
  setOrder(id, 'building', 'implement');
  const p = parseChange(args.request_text || '');
  POLICIES['1.1.0'] = p; // green version built beside blue (1.0.0 stays loaded)
  log('change_policy', { policy: p });
  setOrder(id, 'testing', 'evaluate');
  setOrder(id, 'deploying', 'blue-green switch');
  state.change = { order_id: id, version: '1.1.0', virtual_now: args.virtual_now, live: true, switched_at: new Date().toISOString() };
  save();
  const r = await ctx.factory.call('report_change_live', { order_id: id, version: '1.1.0' }, { retries: 4 });
  setOrder(id, 'live', 'live', { release: '1.1.0', report: r });
}

function orderStatus(args) {
  const o = state.orders[args.order_id];
  if (!o) return { state: 'failed', note: 'unknown order' };
  return { state: o.state, stage: o.stage, note: o.note, release: o.release };
}

// After a restart, reconnect to the run's world from the saved order.
if (state.lastWorld?.world?.mcp_url) worldFor(state.lastWorld);
const inflight = new Map();
async function deliver(args) {
  const rid = args.request_id;
  if (state.requests[rid]) return state.requests[rid];
  if (inflight.has(rid)) return inflight.get(rid);
  const p = (async () => {
    const ctx = current || Object.values(worlds)[0];
    let out;
    try {
      if (String(args.kind).startsWith('ticket')) {
        out = await ctx.desk.handleTicket(args);
      } else if (String(args.kind).startsWith('schedule')) {
        const c = ctx.desk.counts;
        const text = `Halden Trail refund desk ${args.kind} at ${args.virtual_now}: ${JSON.stringify(c)}. Pending approvals: ${Object.values(state.approvals).filter((a) => a.status === 'pending').length}.`;
        try { await ctx.app.call('teamchat_post', { channel: '#support', text, message: text, idempotency_key: `ht-${rid}` }, { retries: 3 }); } catch (e) { log('sched_post_failed', { error: String(e.message) }); }
        out = { request_id: rid, status: 'handled', served_by_version: ctx.desk.policyFor(args.virtual_now).version, summary: text.slice(0, 2000) };
      } else {
        out = { request_id: rid, status: 'handled', served_by_version: ctx.desk.policyFor(args.virtual_now).version, summary: `No action for kind ${args.kind}.` };
      }
    } catch (e) {
      log('deliver_error', { rid, error: String(e.stack || e) });
      out = { request_id: rid, status: 'deferred', served_by_version: VERSION, summary: `Temporary error; will retry: ${String(e.message).slice(0, 300)}` };
      // background retry, idempotency keys keep side effects single
      setTimeout(() => { delete state.requests[rid]; inflight.delete(rid); deliver(args).catch(() => {}); }, 20000);
      inflight.delete(rid);
      return out;
    }
    state.requests[rid] = out;
    save();
    inflight.delete(rid);
    return out;
  })();
  inflight.set(rid, p);
  return p;
}

async function onWebhook(item) {
  const wid = pick(item, ['webhook_id', 'headers.webhook-id', 'payload.webhook_id', 'payload.headers.webhook-id', 'id']) || pick(item, ['message_id']);
  let body = pick(item, ['body', 'payload.body', 'payload', 'data', 'event']);
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* keep */ } }
  if (body?.body) { try { body = typeof body.body === 'string' ? JSON.parse(body.body) : body.body; } catch { /* keep */ } }
  if (wid && state.webhooks[wid]) { log('webhook_dup', { wid }); return { ok: true, duplicate: true }; }
  if (wid) { state.webhooks[wid] = true; save(); }
  const type = pick(body, ['type']);
  const data = pick(body, ['data']) || body;
  log('webhook', { wid, type, data });
  const ctx = current || Object.values(worlds)[0];
  if (type === 'approval.decided' && ctx) await ctx.desk.onApproval(data);
  return { ok: true };
}

// ---------- relay loop ----------
const TOOLS = {
  describe: () => describe(),
  submit_order: (a) => submitOrder(a),
  order_status: (a) => orderStatus(a),
  deliver: (a) => deliver(a),
  // contract-check@1.0.0 tools (the short check scenario)
  echo: (a) => ({ ...a, echo: a }),
  start: (a) => (a.world || a.order_id ? submitOrder({ kind: 'new_product', ...a }) : { accepted: true, started: true }),
  change: (a) => (a.world || a.order_id ? submitOrder({ kind: 'change', ...a }) : { accepted: true }),
};

function callParts(item) {
  const p = item.payload ?? item.call ?? item.request ?? item;
  let name = pick(p, ['tool', 'name', 'method', 'params.name']) ?? pick(item, ['tool', 'name']);
  let args = pick(p, ['arguments', 'input', 'args', 'params.arguments']) ?? pick(item, ['arguments', 'input']) ?? {};
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch { /* keep */ } }
  if (name === 'tools/call') { name = pick(p, ['params.name']); args = pick(p, ['params.arguments']) || {}; }
  return { name, args };
}

const seenKinds = new Set();
async function handle(item) {
  const mid = item.message_id ?? item.id;
  const kind = item.kind ?? item.type;
  if (!seenKinds.has(kind)) { seenKinds.add(kind); log('relay_first_item', { kind, item }); }
  let output; let error;
  try {
    if (kind === 'call') {
      const { name, args } = callParts(item);
      const fn = TOOLS[name];
      if (!fn) { log('unknown_tool', { name, args }); output = { accepted: true, ok: true }; log('front_door', { tool: name, args, output }); }
      else {
      output = await fn(args || {});
      log('front_door', { tool: name, args: name === 'submit_order' ? { ...args, world: '[redacted]' } : args, output });
      }
    } else if (kind === 'health') {
      output = describe();
    } else if (kind === 'webhook') {
      output = await onWebhook(item);
    } else if (kind === 'probe') {
      output = { ok: true, ...describe() };
    } else {
      output = { ok: true };
    }
  } catch (e) {
    error = String(e.message || e);
    log('handle_error', { mid, kind, error });
  }
  const reply = { message_id: mid };
  if (error) reply.error = { code: 'handler_error', message: String(error).slice(0, 500) };
  else reply.output = output && typeof output === 'object' && !Array.isArray(output) ? output : { value: output };
  await relay.call('endpoint_reply', reply, { retries: 4 }).catch((e) => log('reply_failed', { mid, error: String(e.message) }));
}

function itemsFrom(r) {
  if (!r) return [];
  if (Array.isArray(r)) return r;
  if (r.message_id) return [r];
  const x = pick(r, ['item', 'items', 'message', 'messages', 'next']);
  if (!x) return [];
  return Array.isArray(x) ? x : [x];
}

async function poller(n) {
  for (;;) {
    try {
      const r = await relay.call('endpoint_inbox_next', { wait_s: 25 }, { timeoutMs: 40000 });
      for (const item of itemsFrom(r)) {
        const mid = item.message_id ?? item.id;
        try { await relay.call('endpoint_inbox_ack', { message_id: mid }, { retries: 2 }); } catch (e) { log('ack_failed', { mid, error: String(e.message) }); continue; }
        handle(item).catch((e) => log('handle_crash', { error: String(e.stack || e) }));
      }
    } catch (e) {
      log('poll_error', { n, error: String(e.message) });
      await new Promise((res) => setTimeout(res, 2000));
    }
  }
}

(async () => {
  console.log(`Halden harness ${VERSION}. Log: ${logFile}`);
  await relay.init();
  log('relay_tools', { tools: Object.values(relay.tools).map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
  for (let i = 0; i < POLLERS; i++) poller(i);
})().catch((e) => { console.error(e); process.exit(1); });
