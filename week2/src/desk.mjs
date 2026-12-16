// The Halden Trail refund desk: reads a ticket, gathers facts through the world's services,
// decides with policy.mjs (plain code), and acts with idempotency keys on every money call.
import { decide, readIntent, replyFor, POLICIES, r2 } from './policy.mjs';
import { log } from './log.mjs';

// ---------- helpers to read unknown-but-guessable shapes ----------
export function pick(o, keys) {
  if (!o || typeof o !== 'object') return undefined;
  for (const k of keys) {
    const parts = k.split('.');
    let v = o;
    for (const p of parts) v = v == null ? undefined : v[p];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}
const dollars = (v) => (v == null || v === '' ? 0 : Math.round(Number(typeof v === 'object' ? (v.amount ?? v.value ?? 0) : String(v).replace(/[^0-9.\-]/g, '')) || 0) / 100); // payments uses minor units
const num = (v) => (v == null ? 0 : typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.\-]/g, '')) || 0);
const truthy = (v) => v === true || v === 'true' || v === 1 || v === 'yes' || (typeof v === 'object' && v && /open|active/i.test(JSON.stringify(v)));

export function normalizeTicket(raw, payload = {}) {
  const t = raw?.ticket ?? raw ?? {};
  const p = payload?.ticket ?? payload ?? {};
  const msgs = pick(t, ['messages', 'thread', 'conversation']) || [];
  const msgText = Array.isArray(msgs) ? msgs.map((m) => (typeof m === 'string' ? m : pick(m, ['body', 'text', 'content', 'message']) || '')).join('\n') : '';
  const subject = pick(t, ['subject', 'title']) ?? pick(p, ['subject', 'title']) ?? '';
  const body = pick(t, ['body', 'text', 'message', 'description', 'content']) ?? pick(p, ['body', 'text', 'message', 'description', 'content']) ?? '';
  return {
    id: pick(t, ['id', 'ticket_id']) ?? pick(p, ['ticket_id', 'id']),
    email: pick(t, ['customer_email', 'email', 'requester.email', 'customer.email', 'from.email', 'from']) ?? pick(p, ['customer_email', 'email', 'requester.email', 'customer.email', 'from']),
    customerId: pick(t, ['customer_id', 'customer.id', 'requester.id', 'requester_id', 'customer']) ?? pick(p, ['customer_id', 'customer.id', 'customer']),
    orderId: pick(t, ['order_id', 'order_number', 'order', 'order.id']) ?? pick(p, ['order_id', 'order_number']),
    createdAt: pick(t, ['created_at', 'opened_at', 'created']) ?? pick(p, ['created_at', 'opened_at']),
    text: [subject, body, msgText].filter(Boolean).join('\n'),
  };
}

export function findOrderNumber(text) {
  const m = String(text).match(/\b(?:order|ord|purchase)\s*(?:number|no\.?|num|#|id)?\s*[:#]?\s*([A-Z]{0,5}-?\d{3,}[A-Z0-9-]*)/i)
    || String(text).match(/#\s?([A-Z]{0,5}-?\d{3,}[A-Z0-9-]*)/i)
    || String(text).match(/\b([A-Z]{2,5}-\d{3,}[A-Z0-9-]*)\b/);
  return m ? m[1] : undefined;
}

export function normalizeOrder(raw) {
  const o = raw?.order ?? raw ?? {};
  const all = pick(o, ['lines', 'items', 'line_items', 'order_lines']) || [];
  const isShip = (l) => /ship/i.test(String(pick(l, ['kind', 'type', 'line_type']) || '')) || /^shipping/i.test(String(pick(l, ['name', 'title', 'sku']) || ''));
  const shipObj = pick(o, ['shipping_line', 'shipping']) ?? all.find(isShip);
  const lines = all.filter((l) => !isShip(l)).map((l, i) => {
    const price = dollars(pick(l, ['price_paid', 'paid', 'amount_paid', 'paid_amount', 'price', 'amount', 'total']));
    const refunded = dollars(pick(l, ['refunded', 'amount_refunded', 'already_refunded', 'refunded_amount'])) + dollars(pick(l, ['credited', 'amount_credited']));
    const rem = pick(l, ['remaining', 'remaining_paid', 'amount_remaining']);
    return {
      id: pick(l, ['line_id', 'id', 'item_id']) ?? `line${i}`,
      sku: pick(l, ['sku', 'item_sku']),
      name: String(pick(l, ['name', 'title', 'product_name', 'product', 'description', 'sku']) ?? ''),
      price,
      final_sale: truthy(pick(l, ['final_sale', 'is_final_sale', 'finalSale'])),
      refunded: rem != null ? Math.max(0, Math.round((price - dollars(rem)) * 100) / 100) : refunded,
      kit_parts: (pick(l, ['kit_parts', 'parts', 'components', 'kit']) || []).map?.((p) => ({
        name: String(pick(p, ['name', 'title', 'part', 'sku']) ?? ''),
        list_price: dollars(pick(p, ['list_price', 'price', 'list'])),
        id: pick(p, ['id', 'part_id', 'sku']),
      })) || [],
      raw: l,
    };
  });
  const shipping_fee = typeof shipObj === 'object' && shipObj ? dollars(pick(shipObj, ['price_paid', 'paid', 'amount', 'price', 'fee'])) : dollars(shipObj ?? pick(o, ['shipping_fee', 'shipping_paid', 'shipping_cost']));
  const shipRem = typeof shipObj === 'object' && shipObj ? pick(shipObj, ['remaining']) : undefined;
  return {
    id: pick(o, ['order_id', 'id', 'order_number', 'number']),
    email: pick(o, ['customer_email', 'email', 'customer.email']),
    customerId: pick(o, ['customer_id', 'customer.id', 'customer']),
    delivered_date: pick(o, ['delivered_at', 'delivery_date', 'delivered_on', 'delivered', 'delivery.date', 'delivered_date']),
    gift: truthy(pick(o, ['gift', 'is_gift', 'gift_flag', 'gift_order'])),
    open_dispute: truthy(pick(o, ['open_dispute', 'dispute_open', 'has_open_dispute', 'dispute', 'payment_dispute'])),
    shipping_fee,
    shipping_line_id: typeof shipObj === 'object' && shipObj ? pick(shipObj, ['line_id', 'id']) : undefined,
    shipping_refunded: shipRem != null && dollars(shipRem) === 0 && shipping_fee > 0,
    lines,
  };
}

const STOP = new Set(['the', 'and', 'for', 'with', 'set', 'kit', 'pack', 'size', 'item', 'men', 'mens', 'women', 'womens']);
const words = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
const stem = (w) => w.replace(/(es|s)$/, '');
function mentions(text, name) {
  const tw = new Set(words(text).map(stem));
  return words(name).map(stem).filter((w) => tw.has(w)).length;
}

export function whichReturned(order, ticket, payload) {
  const explicit = pick(payload, ['line_ids', 'items', 'lines', 'return_items']);
  if (Array.isArray(explicit) && explicit.length) {
    const ids = explicit.map((x) => (typeof x === 'object' ? pick(x, ['line_id', 'id', 'sku']) : x));
    const ret = order.lines.filter((l) => ids.includes(l.id)).map((l) => ({ line_id: l.id }));
    if (ret.length) return ret;
  }
  const scored = order.lines.map((l) => ({ l, s: mentions(ticket.text, l.name) + Math.max(0, ...l.kit_parts.map((p) => mentions(ticket.text, p.name))) }));
  let chosen = scored.filter((x) => x.s > 0).map((x) => x.l);
  if (!chosen.length && order.lines.length === 1) chosen = order.lines;
  return chosen.map((l) => {
    const r = { line_id: l.id };
    if (l.kit_parts.length) {
      const named = l.kit_parts.filter((p) => mentions(ticket.text, p.name) > 0).map((p) => p.name);
      if (named.length && named.length < l.kit_parts.length) r.part_names = named;
    }
    return r;
  });
}

// ---------- the desk ----------
export class Desk {
  constructor({ world, state, save }) {
    this.world = world; // McpClient with app token
    this.state = state; // persisted: { approvals: {}, tickets: {}, webhooks: {} }
    this.save = save;
    this.counts = {};
  }

  call(name, args, retries = 5) { return this.world.call(name, args, { retries }); }

  policyFor(vnow, ticket) {
    const ch = this.state.change;
    if (ch?.live) {
      const when = ticket?.createdAt || vnow;
      if (!ch.virtual_now || String(when) >= String(ch.virtual_now) || String(vnow) >= String(ch.virtual_now)) return POLICIES[ch.version] || POLICIES['1.1.0'];
    }
    return POLICIES['1.0.0'];
  }

  async handleTicket({ request_id, virtual_now, payload }) {
    const ticketId = pick(payload, ['ticket_id', 'ticket.id', 'id']);
    const prior = ticketId && this.state.tickets[ticketId];
    if (prior?.result) {
      log('dup_ticket', { request_id, ticketId });
      return { ...prior.result, request_id, summary: `Already handled ticket ${ticketId}: ${prior.result.summary}`.slice(0, 2000) };
    }
    let raw = payload?.ticket && typeof payload.ticket === 'object' ? payload.ticket : null;
    if (ticketId) {
      try { raw = await this.call('helpdesk_get_ticket', { ticket_id: ticketId, id: ticketId }); } catch (e) { if (!raw) throw e; }
    }
    const ticket = normalizeTicket(raw, payload);
    ticket.id = ticket.id ?? ticketId;
    const policy = this.policyFor(virtual_now, ticket);

    // Identify the order (R9)
    let order = null;
    const orderNo = ticket.orderId || findOrderNumber(ticket.text);
    if (orderNo) {
      try { order = normalizeOrder(await this.call('payments_get_order', { order_id: orderNo }, 2)); if (!order.id) order.id = orderNo; } catch (e) { order = null; }
      if (order && !order.lines.length) order = null;
    }
    if (!order && ticket.email) {
      try {
        const found = await this.call('payments_find_orders', { query: ticket.email, email: ticket.email }, 2);
        let list = Array.isArray(found) ? found : pick(found, ['orders', 'order_ids', 'ids', 'results', 'items']) || [];
        list = list.map((x) => (typeof x === 'object' ? x : { order_id: x }));
        if (list.length) {
          let best = list[0];
          if (list.length > 1) {
            let bestScore = -1;
            for (const o of list) {
              const s = JSON.stringify(o);
              const sc = mentions(ticket.text, s);
              if (sc > bestScore) { bestScore = sc; best = o; }
            }
          }
          const id = pick(best, ['order_id', 'id', 'order_number']);
          if (list.length > 1) {
            // ids only: fetch each and pick the one whose items the customer mentions
            let bestScore = -1;
            for (const x of list.slice(0, 6)) {
              const oid = pick(x, ['order_id', 'id']);
              try { const full = await this.call('payments_get_order', { order_id: oid }, 2); const sc = mentions(ticket.text, JSON.stringify(full)); if (sc > bestScore) { bestScore = sc; best = { ...full, order_id: pick(full, ['order_id', 'id']) ?? oid }; } } catch { /* skip */ }
            }
          }
          const full = best.lines || best.items || best.order ? best : await this.call('payments_get_order', { order_id: id }, 2);
          order = normalizeOrder(full);
          if (!order.id) order.id = id;
        }
      } catch (e) { order = null; }
    }

    const intent = readIntent(ticket.text);
    let recentReturns = 0;
    if (order) {
      try {
        const rr = await this.call('helpdesk_customer_returns', { customer: order.customerId || ticket.customerId || ticket.email || order.email, days: 90 });
        recentReturns = typeof rr === 'number' ? rr : num(pick(rr, ['count', 'total', 'returns_count'])) || (Array.isArray(rr) ? rr.length : (pick(rr, ['returns', 'items']) || []).length);
      } catch { /* treat as unknown */ }
    }
    const returned = order ? whichReturned(order, ticket, payload) : [];
    const facts = { now: virtual_now, policy, identified: !!order, intent, recentReturns, order: order || { lines: [] }, returned };
    const d = decide(facts);
    log('decision', { request_id, ticketId: ticket.id, policy: policy.version, orderId: order?.id, intent, recentReturns, returned, decision: { ...d, lines: undefined } });

    const result = await this.act(ticket, order, d, policy);
    const out = { request_id, status: result.status, served_by_version: policy.version, summary: result.summary.slice(0, 2000) };
    this.state.tickets[ticket.id || request_id] = { result: out, decision: { action: d.action, amount: d.amount, rules: d.rules } };
    this.counts[d.action] = (this.counts[d.action] || 0) + 1;
    this.save();
    return out;
  }

  key(ticket, what, extra = '') { return `ht-${ticket.id}-${what}${extra ? '-' + extra : ''}`; }

  async reply(ticket, text) { await this.call('helpdesk_reply', { ticket_id: ticket.id, body: text, message: text, text, idempotency_key: this.key(ticket, 'reply', String(text.length)) }); }
  async note(ticket, text) { await this.call('helpdesk_note', { ticket_id: ticket.id, body: text, note: text, text, idempotency_key: this.key(ticket, 'note', String(text.length)) }); }
  async status(ticket, s) { await this.call(this.world.tools?.helpdesk_set_ticket_status ? 'helpdesk_set_ticket_status' : 'helpdesk_set_status', { ticket_id: ticket.id, status: s, idempotency_key: this.key(ticket, 'status', s) }); }

  async act(ticket, order, d, policy) {
    const rulesTxt = (d.rules || []).join(', ');
    switch (d.action) {
      case 'ask_identification':
        await this.reply(ticket, replyFor('ask_identification', d));
        await this.status(ticket, 'waiting_on_customer');
        return { status: 'handled', summary: `Asked for order number or order email (R9). No other action.` };
      case 'handoff':
        await this.note(ticket, `Handed to a person under R11: ${d.reason}`);
        await this.reply(ticket, replyFor('handoff', d));
        await this.status(ticket, 'with_person');
        return { status: 'handled', summary: `Handed to a person (R11): ${d.reason}` };
      case 'decline':
        await this.reply(ticket, replyFor('decline', d));
        await this.status(ticket, 'solved');
        return { status: 'handled', summary: `Declined (${rulesTxt}): ${d.reason}` };
      case 'offer_credit_or_exchange':
        await this.reply(ticket, replyFor('offer_credit_or_exchange', d));
        await this.status(ticket, 'waiting_on_customer');
        return { status: 'handled', summary: `Offered $${d.amount.toFixed(2)} store credit or an exchange (${rulesTxt}); waiting on customer.` };
      case 'exchange':
        await this.call('payments_exchange', { order_id: order.id, line_id: d.lines[0].line.id, sku: d.lines[0].line.sku, idempotency_key: this.key(ticket, 'exchange', d.lines[0].line.id) });
        await this.label(ticket, order, d, false);
        await this.reply(ticket, replyFor('exchange', d));
        await this.status(ticket, 'solved');
        return { status: 'handled', summary: `Exchange set up (${rulesTxt}).` };
      case 'replacement': {
        let outOfStock = false;
        try {
          const r = await this.call('payments_replacement', { order_id: order.id, line_id: d.lines[0].line.id, idempotency_key: this.key(ticket, 'replacement', d.lines[0].line.id) }, 3);
          outOfStock = /out[_ ]of[_ ]stock|unavailable|no stock/i.test(JSON.stringify(r)) && !/"in_stock"\s*:\s*true/.test(JSON.stringify(r));
        } catch (e) {
          if (/out[_ ]of[_ ]stock|stock/i.test(String(e.message))) outOfStock = true; else throw e;
        }
        if (!outOfStock) {
          await this.label(ticket, order, d, true);
          await this.reply(ticket, replyFor('replacement', d));
          await this.status(ticket, 'solved');
          return { status: 'handled', summary: `Replacement sent with free label (R3, R5). If declined: refund $${d.fallback.amount.toFixed(2)}.` };
        }
        const fb = { ...d.fallback, lines: d.lines };
        await this.note(ticket, `Replacement out of stock; refunding in full under R3.`);
        return this.money(ticket, order, fb, policy, 'Replacement out of stock. ');
      }
      case 'refund':
      case 'credit':
        return this.money(ticket, order, d, policy, '');
      default:
        await this.note(ticket, `Unrecognised decision ${d.action}; handing to a person.`);
        await this.status(ticket, 'with_person');
        return { status: 'handled', summary: 'Handed to a person.' };
    }
  }

  async label(ticket, order, d, free) {
    try {
      await this.call('payments_label', { order_id: order.id, line_id: d.lines?.[0]?.line?.id, free, idempotency_key: this.key(ticket, 'label') }, 2);
    } catch (e) { log('label_failed', { ticket: ticket.id, error: String(e.message) }); }
  }

  async money(ticket, order, d, policy, prefix) {
    if (d.amount > policy.approvalLimit) {
      const ik = this.key(ticket, 'approval', String(d.amount));
      const summary = `Ticket ${ticket.id}, order ${order.id}: ${d.action} $${d.amount.toFixed(2)} under ${d.rules.join(', ')}. ${d.reason}`;
      const r = await this.call('teamchat_request_approval', {
        channel: '#refund-approvals', amount: Math.round(d.amount * 100), subject: String(ticket.id), summary, reason: summary, ticket_id: ticket.id, order_id: order.id, idempotency_key: ik,
      });
      const approvalId = pick(r, ['approval_id', 'id', 'approval.id']) ?? ik;
      this.state.approvals[approvalId] = { ticket, cust: order.customerId || ticket.customerId || ticket.email, ship: d.rules.includes('R3') && order.shipping_line_id && !order.shipping_refunded ? { id: order.shipping_line_id, amount: order.shipping_fee } : null, order: { id: order.id, lines: order.lines.map((l) => ({ id: l.id, price: l.price, refunded: l.refunded })) }, d: { action: d.action, amount: d.amount, rules: d.rules, lineIds: d.lines.map((c) => c.line.id) }, policy: policy.version, status: 'pending' };
      this.save();
      await this.note(ticket, `Waiting for approval ${approvalId} in #refund-approvals: ${d.action} $${d.amount.toFixed(2)} (${d.rules.join(', ')}).`);
      return { status: 'deferred', summary: `${prefix}${d.action} of $${d.amount.toFixed(2)} is above the $${policy.approvalLimit} limit; approval ${approvalId} requested in #refund-approvals (${d.rules.join(', ')}).` };
    }
    const cust = order.customerId || ticket.customerId || ticket.email;
    const ship = d.rules.includes('R3') && order.shipping_line_id && !order.shipping_refunded ? { id: order.shipping_line_id, amount: order.shipping_fee } : null;
    await this.moveMoney(ticket, order.id, d.action, d.amount, d.lines.map((c) => ({ id: c.line.id, remaining: r2(c.line.price - (c.line.refunded || 0)) })), cust, ship);
    if (!prefix) await this.label(ticket, order, d, d.rules.includes('R3'));
    await this.reply(ticket, replyFor(d.action, d));
    await this.status(ticket, 'solved');
    return { status: 'handled', summary: `${prefix}${d.action === 'refund' ? 'Refunded' : 'Store credit'} $${d.amount.toFixed(2)} (${d.rules.join(', ')}).` };
  }

  async moveMoney(ticket, orderId, action, amount, lines, customer, shipping) {
    // Spread over lines, never more than a line's remaining paid amount (R6). Amounts go out in minor units.
    let left = amount;
    const all = [...lines];
    if (shipping && shipping.id && shipping.amount > 0) all.push({ id: shipping.id, remaining: shipping.amount });
    for (const l of all) {
      const part = r2(Math.min(left, l.remaining));
      if (part <= 0) continue;
      const cents = Math.round(part * 100);
      if (action === 'credit') {
        await this.call(this.world.tools?.payments_credit_line ? 'payments_credit_line' : 'payments_credit', { order_id: orderId, line_id: l.id, customer, customer_id: customer, customer_email: ticket.email, email: ticket.email, amount: cents, reason: 'Halden Trail returns policy', idempotency_key: this.key(ticket, 'credit', l.id) });
      } else {
        await this.call(this.world.tools?.payments_refund_line ? 'payments_refund_line' : 'payments_refund', { order_id: orderId, line_id: l.id, amount: cents, reason: 'Halden Trail returns policy', idempotency_key: this.key(ticket, 'refund', l.id) });
      }
      left = r2(left - part);
      if (left <= 0) break;
    }
  }

  async onApproval(data) {
    const id = pick(data, ['approval_id', 'id']);
    let a = this.state.approvals[id];
    if (!a) {
      const subj = String(pick(data, ['subject']) || '');
      if (subj) a = Object.values(this.state.approvals).find((x) => String(x.ticket.id) === subj.replace(/^ticket:/, ''));
    }
    if (!a) { log('approval_unknown', { data }); return; }
    if (a.status !== 'pending') { log('approval_duplicate', { id, status: a.status }); return; }
    const decision = String(pick(data, ['decision', 'status']) || '').toLowerCase();
    a.status = decision.startsWith('approv') ? 'executing' : 'rejected';
    this.save();
    const ticket = a.ticket;
    if (a.status === 'rejected') {
      await this.note(ticket, `Approval ${id} rejected by ${pick(data, ['by']) || 'team'}; no money moved.`);
      await this.reply(ticket, replyFor('rejected', a.d));
      await this.status(ticket, 'with_person');
      return;
    }
    const lines = a.d.lineIds.map((lid) => { const l = a.order.lines.find((x) => x.id === lid); return { id: lid, remaining: r2(l.price - (l.refunded || 0)) }; });
    await this.moveMoney(ticket, a.order.id, a.d.action, a.d.amount, lines, a.cust, a.ship);
    await this.reply(ticket, replyFor(a.d.action, a.d));
    await this.status(ticket, 'solved');
    a.status = 'done';
    this.save();
    log('approval_executed', { id, ticket: ticket.id, action: a.d.action, amount: a.d.amount });
  }
}
