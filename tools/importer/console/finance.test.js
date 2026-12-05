const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('./finance.js');

const NOW = new Date('2026-12-05T10:00:00Z');
const at = (daysAgo, hour = 10) => new Date(NOW.getTime() - daysAgo * 86400000 + (hour - 10) * 3600000).toISOString();
const order = (id, shop, price, status, createdAgo, completedAgo, extra = {}) => ({id, order_number: 'FN-' + id, shop_id: shop, product_id: 'p' + id, product_name: 'Piece ' + id, price, status,
  created_at: at(createdAgo), completed_at: completedAgo == null ? null : at(completedAgo), shipped_at: extra.shipped == null ? null : at(extra.shipped), ...extra});
const commission = (id, shop, orderId, price, rate, soldAgo, status = 'Unpaid') => ({id, shop_id: shop, order_id: orderId, product_id: 'p' + orderId, product_name: 'Piece ' + orderId, price, rate, amount: Math.round(price * rate * 100) / 100, status, sold_at: at(soldAgo), voided_at: status === 'Void' ? at(soldAgo - 1) : null});

function snapshot() {
  return {
    generated_at: NOW.toISOString(),
    settings: {preparing_overdue_days: 4},
    shops: [
      {id: 'a', name: 'Alpha', status: 'live', created_at: at(60), commission_live_at: at(40), commission_free_days: 14, owner_joined_at: at(61), balance: 55},
      {id: 'b', name: 'Bravo', status: 'live', created_at: at(20), commission_live_at: at(12), commission_free_days: 14, balance: 0},
      {id: 'c', name: 'Charlie', status: 'live', created_at: at(30), commission_live_at: null, commission_free_days: 14, balance: 0},
      {id: 'd', name: 'Delta', status: 'draft', created_at: at(2), commission_live_at: null, commission_free_days: 14, balance: 0}
    ],
    orders: [
      order(1, 'a', 100, 'completed', 35, 33),
      order(2, 'a', 200, 'completed', 20, 18),
      order(3, 'a', 300, 'completed', 6, 3),
      order(4, 'a', 400, 'returned', 10, null),
      order(5, 'a', 150, 'cancelled', 9, null),
      order(6, 'b', 500, 'completed', 5, 1),
      order(7, 'c', 250, 'completed', 8, 2),
      order(8, 'a', 120, 'confirmed', 9, null)
    ],
    commissions: [
      commission(1, 'a', 1, 100, 0, 33, 'Paid'),
      commission(2, 'a', 2, 200, 0.1, 18, 'Paid'),
      commission(3, 'a', 3, 300, 0.1, 3),
      commission(4, 'a', 4, 400, 0.1, 7, 'Void'),
      commission(5, 'b', 6, 500, 0, 1)
    ],
    payments: [
      {id: 1, shop_id: 'a', amount: 10, status: 'Received', sent_at: at(10), received_at: at(10), method: 'instapay', paid_on: F.dayKey(at(10))},
      {id: 2, shop_id: 'a', amount: 15, status: 'Sent', sent_at: at(1), received_at: null, reported_by_seller: true}
    ],
    adjustments: [{id: 1, shop_id: 'a', amount: 15, reason: 'Penalty', created_at: at(2)}]
  };
}

test('money is summed in piastres and formatted in EGP', () => {
  assert.equal(F.cents('555.55'), 55555);
  assert.equal(F.cents(0.1 + 0.2), 30);
  assert.equal(F.fmt(123456), 'EGP 1,234.56');
  assert.equal(F.fmt(-500), '−EGP 5.00');
  assert.equal(F.compact(1234500), 'EGP 12.3k');
});

test('Cairo day keys, weeks starting Saturday, ranges', () => {
  assert.equal(F.dayKey('2026-12-04T22:30:00Z'), '2026-12-05');
  assert.equal(F.weekStart('2026-12-05'), '2026-12-05');
  assert.equal(F.weekStart('2026-12-04'), '2026-11-28');
  const p = F.period('30d', '2026-12-05');
  assert.deepEqual([p.from, p.to, p.prevFrom, p.prevTo, p.days], ['2026-11-06', '2026-12-05', '2026-10-07', '2026-11-05', 30]);
  const c = F.period('custom', '2026-12-05', {from: '2026-12-03', to: '2026-12-01'});
  assert.deepEqual([c.from, c.to], ['2026-12-01', '2026-12-03']);
  assert.equal(F.period('all', '2026-12-05').from, null);
});

test('free periods: phase, days left and end date', () => {
  const m = F.prepare(snapshot(), NOW);
  const [a, b, c, d] = m.shops;
  assert.equal(a.phase, 'active');
  assert.equal(b.phase, 'free');
  assert.equal(b.daysLeft, 2);
  assert.equal(b.freeEndDay, F.dayKey(at(-2)));
  assert.ok(Math.abs(b.freeProgress - 12 / 14) < 1e-9);
  assert.equal(c.phase, 'missing');
  assert.equal(d.phase, 'not_live');
});

test('shop totals use recorded commissions and the server balance', () => {
  const m = F.prepare(snapshot(), NOW);
  const a = m.shops[0];
  assert.equal(a.earned, 5000, 'standing commissions 0 + 20 + 30; the void 40 is excluded');
  assert.equal(a.collected, 1000, 'only received payments count; the reported 15 does not');
  assert.equal(a.adjusted, 1500);
  assert.equal(a.balance, 5500);
  assert.equal(a.balance, a.earned + a.adjusted - a.collected, 'server balance agrees with the ledger');
  assert.equal(a.gmv, 60000, 'completed orders only');
  assert.equal(a.unpaidCount, 1);
  assert.equal(a.pendingReported.length, 1);
  assert.equal(m.shops[2].uncharged.length, 1, 'completed order in a shop without a start date is flagged as uncharged');
  assert.equal(m.shops[1].uncharged.length, 0, 'a 0% free-period row still counts as charged');
});

test('statement running balance ends at the server balance', () => {
  const m = F.prepare(snapshot(), NOW);
  const st = F.statement(m, 'a');
  assert.equal(st.check, true);
  assert.equal(st.rows.at(-1).running, 5500);
  assert.ok(st.rows.some(r => r.type === 'Reversal' && r.effect === -4000));
  assert.ok(st.rows.some(r => r.type === 'Payment reported' && r.effect === 0));
});

test('KPIs for a period, with no double counting', () => {
  const m = F.prepare(snapshot(), NOW);
  const k = F.kpis(m, F.period('30d', m.today));
  assert.equal(k.period.gmv, 20000 + 30000 + 50000 + 25000);
  assert.equal(k.period.completed, 4);
  assert.equal(k.period.aov, 31250);
  assert.equal(k.period.commission, 5000);
  assert.equal(k.lifetime, 5000);
  assert.equal(k.today, 0);
  assert.equal(k.outstanding, 5500);
  assert.equal(k.collectedAll, 1000);
  assert.equal(k.activeShops, 3);
  assert.equal(k.freeShops, 1);
  assert.equal(k.payingShops, 1);
  assert.equal(k.missingShops, 1);
  const all = F.kpis(m, F.period('all', m.today));
  assert.equal(all.period.gmv, 10000 + 20000 + 30000 + 50000 + 25000);
});

test('series buckets add up to the period totals', () => {
  const m = F.prepare(snapshot(), NOW);
  for (const g of ['day', 'week', 'month']) {
    const s = F.series(m, g, F.addDays(m.today, -89), m.today);
    const t = F.totals(m, F.addDays(m.today, -89), m.today);
    assert.equal(s.reduce((x, b) => x + b.gmv, 0), t.gmv, g);
    assert.equal(s.reduce((x, b) => x + b.commission, 0), t.commission, g);
  }
});

test('forecast refuses to guess with too little history', () => {
  const snap = snapshot();
  snap.orders = snap.orders.filter(o => o.id !== 7);
  const f = F.forecast(F.prepare(snap, NOW));
  assert.equal(f.enough, false);
  assert.match(f.reason, /at least 21 days/);
});

test('forecast with steady history', () => {
  const snap = snapshot();
  snap.orders = []; snap.commissions = [];
  for (let d = 0; d < 60; d++) {
    snap.orders.push(order(100 + d, 'a', 1000, 'completed', d + 1, d));
    snap.commissions.push(commission(100 + d, 'a', 100 + d, 1000, 0.1, d));
  }
  const f = F.forecast(F.prepare(snap, NOW));
  assert.equal(f.enough, true);
  assert.equal(f.next30.active, 300000, 'EGP 1,000 a day at 10% for 30 days = EGP 3,000');
  assert.ok(f.next30.conservative <= f.next30.expected && f.next30.expected <= f.next30.best);
  assert.equal(f.monthlySales.expected, 3000000);
  assert.equal(f.growth, 0);
});

test('free-period shops only count after their free period ends', () => {
  const snap = snapshot();
  for (let d = 0; d < 30; d++) snap.orders.push(order(300 + d, 'b', 100, 'completed', d + 1, d));
  for (let d = 0; d < 30; d++) snap.orders.push(order(400 + d, 'a', 100, 'completed', d + 1, d));
  const f = F.forecast(F.prepare(snap, NOW));
  assert.equal(f.enough, true);
  assert.ok(f.next7.unlocking > 0 && f.next7.unlocking < f.next7.active, 'Bravo counts for the 5 days after its free period ends');
  assert.equal(f.soon.length, 1);
});

test('alerts cover setup, free period, owed, reported payments, cancellations', () => {
  const m = F.prepare(snapshot(), NOW);
  const kinds = F.alerts(m).map(a => a.kind + ':' + (a.shopId || ''));
  assert.ok(kinds.includes('setup:c'));
  assert.ok(kinds.includes('free-ending:b'));
  assert.ok(kinds.includes('owes:a'));
  assert.ok(kinds.includes('reported:a'));
  assert.ok(kinds.includes('cancels:a'), 'two of five finished orders cancelled or returned');
  assert.equal(F.alerts(m)[0].level, 'high');
});

test('delayed orders are counted against the overdue setting', () => {
  const snap = snapshot();
  snap.orders.push(order(50, 'b', 100, 'shipped', 12, null, {shipped: 2}));
  snap.orders.push(order(51, 'b', 100, 'preparing', 7, null));
  const m = F.prepare(snap, NOW);
  assert.equal(m.shops[1].delayedCount, 2);
  assert.ok(F.alerts(m).some(a => a.kind === 'delays' && a.shopId === 'b'));
});

test('health score is a transparent weighted average', () => {
  const h = F.health(F.prepare(snapshot(), NOW));
  assert.equal(h.parts.length, 5);
  const counted = h.parts.filter(p => p.score != null);
  const expected = Math.round(counted.reduce((t, p) => t + p.score * p.weight, 0) / counted.reduce((t, p) => t + p.weight, 0) * 100);
  assert.equal(h.score, expected);
});

test('CSV escapes quotes and blocks spreadsheet formulas', () => {
  const csv = F.toCSV([{title: 'Name', value: 'n'}, {title: 'Amount', value: 'a'}], [{n: 'He said "hi"', a: 1.5}, {n: '=HYPERLINK("x")', a: 2}]);
  assert.ok(csv.startsWith('﻿Name,Amount'));
  assert.ok(csv.includes('"He said ""hi"""'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
});

test('XLSX is a valid zip with one sheet per table', () => {
  const bytes = F.toXLSX([{name: 'Shops', columns: [{title: 'Shop', value: 'n'}, {title: 'Owed', value: 'v', money: true}], rows: [{n: 'Alpha & co', v: 35}]}, {name: 'Ledger', columns: [{title: 'X', value: 'x'}], rows: []}]);
  assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
  const text = Buffer.from(bytes).toString('utf8');
  assert.ok(text.includes('xl/worksheets/sheet2.xml'));
  assert.ok(text.includes('Alpha &amp; co'));
  assert.equal(F.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
});

test('CSV keeps negative numbers numeric but guards text that starts with a minus', () => {
  const csv = F.toCSV([{title: 'Effect', value: 'e'}, {title: 'Note', value: 'n'}], [{e: -110, n: '-cmd'}]);
  assert.ok(csv.includes('\r\n-110,"\'-cmd"\r\n'));
});
