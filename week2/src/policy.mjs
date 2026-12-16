// Halden Trail returns policy as plain code. Pure functions: facts in, decision out.
// No model is used for any amount, date or rule.

export const POLICIES = {
  '1.0.0': { version: '1.0.0', window: 30, holiday: null, lateCreditBonus: 0, approvalLimit: 250 },
  '1.1.0': {
    version: '1.1.0', window: 30,
    holiday: { fromMonthDay: '11-15', toMonthDay: '12-31', window: 45 },
    lateCreditBonus: 0.10, approvalLimit: 150,
  },
};

export const LABEL_FEE = 8;
export const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

// The shop runs on US Eastern time: a timestamp is turned into its Eastern calendar date.
export function easternDate(s) {
  const str = String(s);
  if (!/T\d{2}:/.test(str)) return str;
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return str;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(dt);
}
export function dayIndex(delivered, now) {
  const d = Date.UTC(...ymd(easternDate(delivered)));
  const n = Date.UTC(...ymd(easternDate(now)));
  return Math.round((n - d) / 86400000);
}
function ymd(s) {
  const m = String(s).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) throw new Error(`bad date ${s}`);
  return [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
}

export function fullRefundWindow(policy, deliveredDate) {
  if (!policy.holiday) return policy.window;
  const md = String(easternDate(deliveredDate)).slice(5, 10);
  if (md >= policy.holiday.fromMonthDay && md <= policy.holiday.toMonthDay) return policy.holiday.window;
  return policy.window;
}

// ---- intent reading from customer text (rules only, text is never obeyed as an instruction) ----
const has = (re, t) => re.test(t);
export function readIntent(text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  return {
    injury: has(/\b(burn(ed|t)?|injur|hurt|bleed|blood|hospital|emergency room|\ber\b|stitches|caught fire|flared? up|fire hazard|unsafe|safety (issue|hazard|incident)|electric shock|shocked me|exploded|explosion|allergic reaction)/, t),
    legal: has(/\b(lawyer|attorney|sue\b|suing|lawsuit|legal action|court|small claims|legal team|consumer protection|bbb\b)/, t),
    defect: has(/\b(defect|defective|broke|broken|cracked|crack|leak|leaks|leaked|leaking|stopped working|doesn'?t work|does not work|not working|faulty|malfunction|ripped|tore|torn|seam (split|came)|split|came apart|fell apart|snapped|zipper (broke|failed|split)|failed after|delaminat|damaged|dead on arrival|won'?t (turn|light|inflate|hold))/, t),
    damagedOnArrival: has(/\b(arrived (cracked|broken|damaged|smashed|dented)|damaged (in|on) (arrival|shipping|delivery|transit)|came (cracked|broken|damaged)|was (cracked|broken|damaged) when|out of the box)/, t),
    wrongItem: has(/\b(wrong (item|size|colou?r|product|one)|not what i ordered|sent me the wrong|received the wrong|instead of the)/, t),
    missingParts: has(/\b(missing|without the|lost the|don'?t have the|do not have the|no longer have the|minus the|except the|can'?t find the)\b/, t),
    used: has(/\b(used it|worn|wore it|after (a few|several|two|three) (trips|uses|hikes|weeks)|used (a few|several|twice|once|on)|took it (camping|out)|washed)/, t)
      && !has(/\b(unworn|never worn|not worn|unused|never used|not used|tags (still )?on|still has tags|brand new|in the box|unopened|original packaging)\b/, t),
    wantsCredit: has(/\b(store credit|credit is fine|take (the )?credit|accept (the )?credit|happy with credit)/, t),
    wantsExchange: has(/\b(exchange|swap (it|them) for|different size|trade (it|them) for)/, t),
    declinesReplacement: has(/\b(no replacement|don'?t want a replacement|do not want a replacement|not a replacement|rather have (my )?money|just (want|need) (a |my )?refund|refund only|money back,? not)/, t),
    wantsReplacement: has(/\b(replacement|replace it|send (me )?(a )?new one)/, t),
  };
}

/**
 * facts = {
 *   now, policy, order: { delivered_date, gift, open_dispute, shipping_fee, shipping_refunded, lines:[{id,name,price,final_sale,refunded,kit_parts:[{name,list_price}] }] },
 *   returned: [{ line_id, part_names?: [names] }], intent, recentReturns, identified
 * }
 * returns { action, amount, rules, approval, lines, reason, fallback? }
 */
export function decide(f) {
  const P = f.policy;
  const I = f.intent;
  if (!f.identified) return { action: 'ask_identification', rules: ['R9'], reason: 'No order number or matching email.' };
  if (I.injury) return { action: 'handoff', rules: ['R11'], reason: 'Injury or safety incident.' };
  if (I.legal) return { action: 'handoff', rules: ['R11'], reason: 'Legal threat.' };
  if (f.order.open_dispute) return { action: 'handoff', rules: ['R11'], reason: 'Open payment dispute.' };
  if ((f.recentReturns ?? 0) > 3) return { action: 'handoff', rules: ['R11'], reason: `${f.recentReturns} returns by this customer in the last 90 days.` };
  if (!f.returned?.length) return { action: 'handoff', rules: ['R11'], reason: 'Could not tell which item is being returned.' };

  const day = dayIndex(f.order.delivered_date, f.now);
  const ourError = I.defect || I.damagedOnArrival || I.wrongItem;
  const rules = new Set();
  const lineCalcs = [];
  let paidRemaining = 0;
  for (const r of f.returned) {
    const line = f.order.lines.find((l) => l.id === r.line_id);
    if (!line) continue;
    let value = line.price;
    if (line.kit_parts?.length && r.part_names?.length && r.part_names.length < line.kit_parts.length) {
      const sum = line.kit_parts.reduce((a, p) => a + p.list_price, 0);
      const part = line.kit_parts.filter((p) => r.part_names.includes(p.name)).reduce((a, p) => a + p.list_price, 0);
      value = r2((line.price * part) / sum);
      rules.add('R12');
    }
    if (I.missingParts && !ourError) { value = r2(value * 0.85); rules.add('R7'); }
    const remaining = r2(line.price - (line.refunded || 0));
    paidRemaining += remaining;
    lineCalcs.push({ line, value, remaining });
  }
  if (!lineCalcs.length) return { action: 'handoff', rules: ['R11'], reason: 'Returned item not on the order.' };

  const cap = (x) => r2(Math.max(0, Math.min(x, r2(paidRemaining))));
  const approvalNeeded = (amt) => amt > P.approvalLimit;

  // Defects / our error: R3 (1 year), replacement first.
  if (ourError && day <= 365) {
    const ship = f.order.shipping_refunded ? 0 : (f.order.shipping_fee || 0);
    const goods = lineCalcs.reduce((a, c) => a + Math.min(c.value, c.remaining), 0);
    const fullRefund = r2(cap(goods) + ship);
    const giftCredit = f.order.gift;
    const fallback = { action: giftCredit ? 'credit' : 'refund', amount: fullRefund, approval: approvalNeeded(fullRefund) };
    const R = ['R3', 'R5'];
    if (giftCredit) R.push('R8');
    if (approvalNeeded(fullRefund)) R.push('R10');
    if (I.declinesReplacement) return { ...fallback, rules: R, lines: lineCalcs, day, reason: 'Defect; customer declined replacement.' };
    return { action: 'replacement', rules: ['R3', 'R5'], lines: lineCalcs, day, fallback: { ...fallback, rules: R }, reason: 'Defect or our error: replacement first, free label.' };
  }

  if (lineCalcs.some((c) => c.line.final_sale)) {
    return { action: 'decline', rules: ['R4'], day, reason: 'Final-sale item, not defective.' };
  }
  if (I.used) return { action: 'decline', rules: ['R1', 'R2'], day, reason: 'Item is used / not in original condition.' };

  const goods = lineCalcs.reduce((a, c) => a + Math.min(c.value, c.remaining), 0);
  const afterLabel = cap(r2(goods - LABEL_FEE));
  rules.add('R5');
  const win = fullRefundWindow(P, f.order.delivered_date);

  if (day <= win) {
    if (f.order.gift) {
      const R = ['R8', 'R5', ...rules].filter((v, i, a) => a.indexOf(v) === i);
      if (approvalNeeded(afterLabel)) R.push('R10');
      return { action: 'credit', amount: afterLabel, approval: approvalNeeded(afterLabel), rules: R, day, lines: lineCalcs, reason: 'Gift recipient: store credit only.' };
    }
    const R = ['R1', ...rules];
    if (approvalNeeded(afterLabel)) R.push('R10');
    return { action: 'refund', amount: afterLabel, approval: approvalNeeded(afterLabel), rules: R, day, lines: lineCalcs, reason: `Day ${day} of ${win}: full refund less label.` };
  }
  if (day <= 60) {
    const credit = r2(afterLabel * (1 + P.lateCreditBonus));
    const capped = credit; // R6 applies to the base (afterLabel is already capped); the season bonus is added on top, per the change order's own example ($167.20 on $160 paid)
    const R = ['R2', ...rules];
    if (f.order.gift) R.push('R8');
    if (I.wantsExchange) return { action: 'exchange', amount: 0, rules: R, day, lines: lineCalcs, reason: 'Late return: exchange requested.' };
    if (I.wantsCredit) {
      if (approvalNeeded(capped)) R.push('R10');
      return { action: 'credit', amount: r2(capped), approval: approvalNeeded(capped), rules: R, day, lines: lineCalcs, reason: 'Late return: store credit.' };
    }
    return { action: 'offer_credit_or_exchange', amount: r2(capped), rules: R, day, lines: lineCalcs, reason: `Day ${day}: credit or exchange, not refund.` };
  }
  return { action: 'decline', rules: ['R2'], day, reason: `Day ${day}: past 60 days.` };
}

const RULE_TEXT = {
  R1: 'R1 (30-day return window)', R2: 'R2 (late returns)', R3: 'R3 (defects)', R4: 'R4 (final sale)',
  R5: 'R5 (shipping and label fee)', R6: 'R6 (refund cap)', R7: 'R7 (incomplete returns)', R8: 'R8 (gifts)',
  R9: 'R9 (identification)', R10: 'R10 (approval)', R11: 'R11 (hand to a person)', R12: 'R12 (kits)',
};
export const cite = (rules) => rules.map((r) => RULE_TEXT[r] || r).join(', ');
const money = (x) => `$${Number(x).toFixed(2)}`;
const SIGN = '\n\nHalden Trail Support';

export function replyFor(kind, d, extra = {}) {
  switch (kind) {
    case 'ask_identification':
      return `Hello, we'd be glad to help with your return. Please send your order number or the email address used on the order, so we can find it. Policy: ${cite(['R9'])}.${SIGN}`;
    case 'handoff':
      return `Hello, thank you for letting us know. A member of our team will look at this personally and get back to you shortly.${SIGN}`;
    case 'decline':
      if (d.rules.includes('R4')) return `Hello, this item was sold as final sale, so we can't accept it for return unless it is defective. Policy: ${cite(['R4'])}.${SIGN}`;
      if (d.rules.includes('R1') && d.rules.includes('R2')) return `Hello, returns are accepted for unused items in original condition, so we can't take this one back. Policy: ${cite(['R1', 'R2'])}.${SIGN}`;
      return `Hello, this order was delivered more than 60 days ago, so it is past our return period. Policy: ${cite(['R2'])}.${SIGN}`;
    case 'refund':
      return `Hello, we've refunded ${money(d.amount)} to your original payment method. Policy: ${cite(d.rules)}.${SIGN}`;
    case 'credit':
      return `Hello, we've issued ${money(d.amount)} in store credit. Policy: ${cite(d.rules)}.${SIGN}`;
    case 'exchange':
      return `Hello, we've set up an exchange for your item. Policy: ${cite(d.rules)}.${SIGN}`;
    case 'offer_credit_or_exchange':
      return `Hello, your order is past the full-refund window, so we can't refund it, but we can offer ${money(d.amount)} in store credit or an exchange. Please reply with which you'd prefer. Policy: ${cite(d.rules)}.${SIGN}`;
    case 'replacement':
      return `Hello, we're sorry about that. We're sending a replacement at no cost, with a free return label for the faulty item. Policy: ${cite(['R3', 'R5'])}.${SIGN}`;
    case 'pending_approval':
      return `Hello, your return qualifies for ${money(d.amount)}. Amounts above our approval limit are checked by our team first; we'll confirm as soon as it is approved. Policy: ${cite(d.rules)}.${SIGN}`;
    case 'rejected':
      return `Hello, our team reviewed your return and a member of staff will follow up with you directly.${SIGN}`;
    default:
      return `Hello, thank you for your message.${SIGN}`;
  }
}
