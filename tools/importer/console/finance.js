// Finance figures for the Finds console. Reads the admin finance snapshot and
// only adds up what the database recorded: commission amounts come from
// finds_commissions (created by the server when an order completes), balances
// from finds_commission_balances(). Money is handled in piastres (integers).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FindsFinance = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TZ = 'Africa/Cairo';
  const DAY = 86400000;
  const RATE = 0.1;
  const OVERDUE_DAYS = 14;
  const MIN_HISTORY_DAYS = 21, MIN_HISTORY_ORDERS = 5;

  const cents = x => Math.round(Number(x || 0) * 100);
  const egp = c => Number(c || 0) / 100;
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  const fmt = (c, opts = {}) => {
    const n = egp(c);
    const s = Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: opts.whole ? 0 : 2, maximumFractionDigits: opts.whole ? 0 : 2});
    return (n < 0 ? '−' : '') + 'EGP ' + s;
  };
  const compact = c => {
    const n = Math.abs(egp(c));
    const s = n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k' : n.toLocaleString('en-US', {maximumFractionDigits: 0});
    return (c < 0 ? '−' : '') + 'EGP ' + s;
  };
  const pct = (x, digits = 0) => x == null || !isFinite(x) ? '—' : (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(digits) + '%';

  const keyFmt = new Intl.DateTimeFormat('en-CA', {timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'});
  const dayKey = d => d ? keyFmt.format(new Date(d)) : null;
  const keyToUTC = k => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));
  const fromUTC = t => new Date(t).toISOString().slice(0, 10);
  const addDays = (k, n) => fromUTC(keyToUTC(k) + n * DAY);
  const diffDays = (a, b) => Math.round((keyToUTC(b) - keyToUTC(a)) / DAY);
  const weekStart = k => addDays(k, -((new Date(keyToUTC(k)).getUTCDay() + 1) % 7));
  const monthStart = k => k.slice(0, 8) + '01';
  const monthEnd = k => { const d = new Date(keyToUTC(monthStart(k))); d.setUTCMonth(d.getUTCMonth() + 1); return addDays(fromUTC(d.getTime()), -1); };
  const yearStart = k => k.slice(0, 4) + '-01-01';
  const inRange = (k, from, to) => k != null && (!from || k >= from) && (!to || k <= to);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const label = k => k ? `${+k.slice(8, 10)} ${MONTHS[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}` : '—';
  const shortLabel = k => `${+k.slice(8, 10)} ${MONTHS[+k.slice(5, 7) - 1]}`;
  const monthLabel = k => `${MONTHS[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;

  const percentile = (values, p) => {
    if (!values.length) return 0;
    const s = [...values].sort((a, b) => a - b), i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return s[lo] + (s[hi] - s[lo]) * (i - lo);
  };

  function prepare(snapshot, now = new Date()) {
    const today = dayKey(now);
    const nowMs = new Date(now).getTime();
    const settings = snapshot.settings || {};
    const commissions = (snapshot.commissions || []).map(c => ({...c, cents: cents(c.amount), priceCents: cents(c.price), day: dayKey(c.sold_at), standing: c.status !== 'Void'}));
    const payments = (snapshot.payments || []).map(p => ({...p, cents: cents(p.amount), day: p.paid_on || dayKey(p.received_at || p.sent_at), received: p.status === 'Received'}));
    const adjustments = (snapshot.adjustments || []).map(a => ({...a, cents: cents(a.amount), day: dayKey(a.created_at)}));
    const orders = (snapshot.orders || []).map(o => ({...o, cents: cents(o.price), day: dayKey(o.created_at), completedDay: o.status === 'completed' ? dayKey(o.completed_at) : null}));
    const commissionByOrder = new Map(commissions.filter(c => c.standing && c.order_id != null).map(c => [c.order_id, c]));
    const overdueLimit = Number(settings.preparing_overdue_days || 4);
    const shops = (snapshot.shops || []).map(s => {
      const liveAt = s.commission_live_at ? new Date(s.commission_live_at).getTime() : null;
      const freeDays = Number(s.commission_free_days ?? 14);
      const freeEnd = liveAt != null ? liveAt + freeDays * DAY : null;
      const msLeft = freeEnd != null ? freeEnd - nowMs : null;
      const phase = s.status !== 'live' && liveAt == null ? 'not_live' : liveAt == null ? 'missing' : msLeft > 0 ? 'free' : 'active';
      const sc = commissions.filter(c => c.shop_id === s.id), sp = payments.filter(p => p.shop_id === s.id), sa = adjustments.filter(a => a.shop_id === s.id);
      const so = orders.filter(o => o.shop_id === s.id);
      const standing = sc.filter(c => c.standing);
      const received = sp.filter(p => p.received);
      const completed = so.filter(o => o.status === 'completed');
      const unpaid = standing.filter(c => c.status === 'Unpaid' && c.cents > 0).sort((a, b) => a.day < b.day ? -1 : 1);
      const balance = cents(s.balance);
      const recent90 = so.filter(o => diffDays(o.day, today) <= 90);
      const ended90 = recent90.filter(o => ['completed', 'cancelled', 'returned'].includes(o.status));
      const cancelled90 = recent90.filter(o => o.status === 'cancelled' || o.status === 'returned');
      const delayed = recent90.filter(o => {
        if (o.status === 'cancelled' && !o.shipped_at) return false;
        const due = new Date(o.created_at).getTime() + overdueLimit * DAY;
        return o.shipped_at ? new Date(o.shipped_at).getTime() > due : ['confirmed', 'preparing'].includes(o.status) && nowMs > due;
      });
      const lastOrder = so.length ? so[so.length - 1].day : null;
      const lastPayment = received.length ? received.map(p => p.day).sort().pop() : null;
      const oldestUnpaid = unpaid.length ? unpaid[0].day : null;
      return {
        ...s, liveAt, freeEnd, freeDays, phase,
        liveDay: liveAt != null ? dayKey(liveAt) : null,
        freeEndDay: freeEnd != null ? dayKey(freeEnd) : null,
        daysLeft: msLeft != null ? Math.max(0, Math.ceil(msLeft / DAY)) : null,
        freeProgress: liveAt != null && freeDays > 0 ? Math.min(1, Math.max(0, (nowMs - liveAt) / (freeDays * DAY))) : liveAt != null ? 1 : 0,
        joinedDay: dayKey(s.owner_joined_at || s.created_at),
        earned: sum(standing, c => c.cents),
        collected: sum(received, p => p.cents),
        adjusted: sum(sa, a => a.cents),
        balance,
        gmv: sum(completed, o => o.cents),
        completedCount: completed.length,
        chargedCount: standing.filter(c => c.cents > 0).length,
        unpaidCount: unpaid.length,
        uncharged: completed.filter(o => !commissionByOrder.has(o.id) && !standing.some(c => c.order_id == null && c.product_id === o.product_id)),
        pendingReported: sp.filter(p => p.status === 'Sent'),
        lastPayment, oldestUnpaid,
        overdue: balance > 0 && oldestUnpaid != null && diffDays(oldestUnpaid, today) > OVERDUE_DAYS,
        overdueDays: oldestUnpaid ? diffDays(oldestUnpaid, today) : 0,
        orderCount: so.length,
        ordersLast30: so.filter(o => diffDays(o.day, today) <= 30).length,
        lastOrder,
        cancelRate: ended90.length ? cancelled90.length / ended90.length : null,
        cancelSample: ended90.length,
        delayedCount: delayed.length,
        delayed,
        commissions: sc, payments: sp, adjustments: sa, orders: so
      };
    });
    return {now: nowMs, today, settings, shops, commissions, payments, adjustments, orders, generatedAt: snapshot.generated_at};
  }

  const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom range']];
  function period(name, today, custom = {}) {
    let from, to = today;
    if (name === 'today') from = today;
    else if (name === 'week') from = weekStart(today);
    else if (name === 'month') from = monthStart(today);
    else if (name === '30d') from = addDays(today, -29);
    else if (name === '90d') from = addDays(today, -89);
    else if (name === 'year') from = yearStart(today);
    else if (name === 'custom') { from = custom.from || today; to = custom.to || today; if (from > to) [from, to] = [to, from]; }
    else from = null;
    const len = from ? diffDays(from, to) + 1 : null;
    const prevTo = from ? addDays(from, -1) : null, prevFrom = from ? addDays(from, -len) : null;
    const name2 = (PERIODS.find(p => p[0] === name) || [name, name])[1];
    return {name, label: name === 'custom' ? `${label(from)} – ${label(to)}` : name2, from, to, prevFrom, prevTo, days: len};
  }

  function totals(m, from, to) {
    const completed = m.orders.filter(o => o.status === 'completed' && inRange(o.completedDay, from, to));
    const commission = sum(m.commissions.filter(c => c.standing && inRange(c.day, from, to)), c => c.cents);
    const collected = sum(m.payments.filter(p => p.received && inRange(p.day, from, to)), p => p.cents);
    const gmv = sum(completed, o => o.cents);
    const placed = m.orders.filter(o => inRange(o.day, from, to));
    return {commission, collected, gmv, completed: completed.length, aov: completed.length ? Math.round(gmv / completed.length) : 0,
      placed: placed.length, cancelled: placed.filter(o => o.status === 'cancelled' || o.status === 'returned').length};
  }

  function kpis(m, p) {
    const cur = totals(m, p.from, p.to);
    const prev = p.from ? totals(m, p.prevFrom, p.prevTo) : null;
    const change = (a, b) => b ? (a - b) / b : null;
    const live = m.shops.filter(s => s.status === 'live');
    return {
      period: cur, previous: prev,
      changes: prev ? {commission: change(cur.commission, prev.commission), gmv: change(cur.gmv, prev.gmv), completed: change(cur.completed, prev.completed), aov: change(cur.aov, prev.aov), collected: change(cur.collected, prev.collected)} : {},
      lifetime: totals(m, null, null).commission,
      month: totals(m, monthStart(m.today), m.today).commission,
      week: totals(m, weekStart(m.today), m.today).commission,
      today: totals(m, m.today, m.today).commission,
      outstanding: sum(m.shops, s => Math.max(0, s.balance)),
      credits: sum(m.shops, s => Math.min(0, s.balance)),
      collectedAll: sum(m.payments.filter(p => p.received), p => p.cents),
      generatedAll: sum(m.commissions.filter(c => c.standing), c => c.cents),
      adjustedAll: sum(m.adjustments, a => a.cents),
      activeShops: live.length,
      freeShops: live.filter(s => s.phase === 'free').length,
      payingShops: live.filter(s => s.phase === 'active').length,
      missingShops: live.filter(s => s.phase === 'missing').length,
      pendingReported: m.payments.filter(p => p.status === 'Sent')
    };
  }

  function buckets(granularity, from, to) {
    const out = [];
    if (!from) return out;
    let k = granularity === 'week' ? weekStart(from) : granularity === 'month' ? monthStart(from) : from;
    while (k <= to && out.length < 1200) {
      const end = granularity === 'week' ? addDays(k, 6) : granularity === 'month' ? monthEnd(k) : k;
      out.push({key: k, from: k, to: end, label: granularity === 'month' ? monthLabel(k) : granularity === 'week' ? 'Week of ' + shortLabel(k) : shortLabel(k)});
      k = addDays(end, 1);
    }
    return out;
  }
  function series(m, granularity, from, to, shopId = null) {
    const first = [m.orders[0]?.day, m.commissions[0]?.day].filter(Boolean).sort()[0] || m.today;
    const start = from || first;
    const sub = shopId ? {...m, orders: m.orders.filter(o => o.shop_id === shopId), commissions: m.commissions.filter(c => c.shop_id === shopId), payments: m.payments.filter(p => p.shop_id === shopId)} : m;
    return buckets(granularity, start, to || m.today).map(b => ({...b, ...totals(sub, b.from, b.to)}));
  }

  function leaderboard(m, p, metric, limit = 8) {
    const rows = m.shops.map(s => {
      const o = s.orders.filter(x => x.status === 'completed' && inRange(x.completedDay, p.from, p.to));
      return {shop: s, sales: sum(o, x => x.cents), orders: o.length, commission: sum(s.commissions.filter(c => c.standing && inRange(c.day, p.from, p.to)), c => c.cents), outstanding: Math.max(0, s.balance)};
    });
    return rows.filter(r => r[metric] > 0).sort((a, b) => b[metric] - a[metric]).slice(0, limit);
  }

  function forecast(m) {
    const completed = m.orders.filter(o => o.status === 'completed' && o.completedDay);
    const first = completed.map(o => o.completedDay).sort()[0];
    const historyDays = first ? diffDays(first, m.today) + 1 : 0;
    const recentCount = completed.filter(o => diffDays(o.completedDay, m.today) < 90).length;
    const assumptions = [
      'Based on completed orders only. Cancelled and returned orders are left out, as they carry no commission.',
      'Each shop keeps selling at its own average daily sales over the recent window.',
      'Commission is 10% of sales from shops past their free period. Shops still in their free period start counting from the day it ends.',
      'Shops without a commission start date are counted as earning nothing, because the server records no commission for them.',
      'Commission is recorded when an order completes, usually a few days after it is placed. Estimates ignore that delay.'
    ];
    if (historyDays < MIN_HISTORY_DAYS || recentCount < MIN_HISTORY_ORDERS) {
      return {enough: false, historyDays, recentCount, assumptions,
        reason: `Forecasts need at least ${MIN_HISTORY_DAYS} days since the first completed order and ${MIN_HISTORY_ORDERS} completed orders in the last 90 days. Finds has ${historyDays} day${historyDays === 1 ? '' : 's'} and ${recentCount} completed order${recentCount === 1 ? '' : 's'} so far.`};
    }
    const window = Math.min(90, historyDays), from = addDays(m.today, -(window - 1));
    const perShop = m.shops.map(s => {
      const start = s.liveDay && s.liveDay > from ? s.liveDay : from;
      const sales = sum(s.orders.filter(o => o.status === 'completed' && inRange(o.completedDay, start, m.today)), o => o.cents);
      const activeDays = Math.max(7, diffDays(start, m.today) + 1);
      return {shop: s, daily: sales / activeDays, sales};
    });
    const dailySales = sum(perShop, x => x.daily);
    const horizon = n => {
      let active = 0, unlocking = 0;
      perShop.forEach(({shop, daily}) => {
        if (shop.phase === 'active') active += daily * RATE * n;
        else if (shop.phase === 'free') unlocking += daily * RATE * Math.max(0, n - shop.daysLeft);
      });
      return {active: Math.round(active), unlocking: Math.round(unlocking), total: Math.round(active + unlocking)};
    };
    const weeks = buckets('week', addDays(m.today, -(window - 1)), m.today).filter(b => b.to <= m.today && b.from >= first);
    const weekly = weeks.map(b => totals(m, b.from, b.to).gmv);
    const mean = weekly.length ? weekly.reduce((a, b) => a + b, 0) / weekly.length : 0;
    let low = 0.7, high = 1.3, bandNote = 'Fewer than 3 full weeks of sales, so the range is a flat ±30%.';
    if (weekly.length >= 3 && mean > 0) {
      low = Math.min(1, Math.max(0.4, percentile(weekly, 0.25) / mean));
      high = Math.max(1, Math.min(1.8, percentile(weekly, 0.75) / mean));
      bandNote = `The range comes from how much weekly sales moved over the last ${weekly.length} weeks: slow weeks (25th percentile) give the conservative case, strong weeks (75th percentile) the best case.`;
    }
    const scen = n => { const h = horizon(n); return {conservative: Math.round(h.total * low), expected: h.total, best: Math.round(h.total * high), ...h}; };
    const last30 = totals(m, addDays(m.today, -29), m.today).gmv, prev30 = totals(m, addDays(m.today, -59), addDays(m.today, -30)).gmv;
    const soon = m.shops.filter(s => s.phase === 'free' && s.daysLeft <= 30).map(s => {
      const d = perShop.find(x => x.shop.id === s.id)?.daily || 0;
      return {shop: s, monthly: Math.round(d * RATE * 30), daily: d};
    });
    return {enough: true, window, historyDays, recentCount, assumptions: [...assumptions, bandNote],
      next7: scen(7), next30: scen(30), next90: scen(90),
      monthlyCommission: scen(30), monthlySales: {expected: Math.round(dailySales * 30), conservative: Math.round(dailySales * 30 * low), best: Math.round(dailySales * 30 * high)},
      growth: prev30 > 0 ? (last30 - prev30) / prev30 : null, last30, prev30, soon,
      fromActiveSellers: Math.round(sum(perShop.filter(x => x.shop.phase === 'active'), x => x.daily) * RATE * 30)};
  }

  function balanceOn(m, shop, day) {
    return sum(shop.commissions.filter(c => c.standing && c.day <= day), c => c.cents)
      + sum(shop.adjustments.filter(a => a.day <= day), a => a.cents)
      - sum(shop.payments.filter(p => p.received && p.day <= day), p => p.cents);
  }

  function alerts(m) {
    const out = [];
    const add = (level, kind, title, detail, extra = {}) => out.push({level, kind, title, detail, ...extra});
    m.shops.forEach(s => {
      const shopRef = {shopId: s.id};
      if (s.status === 'live' && s.phase === 'missing')
        add('high', 'setup', `${s.name} has no commission start date`, `Finds never guesses a start date, so this live shop isn’t charged commission until you set the date it actually went live.${s.uncharged.length ? ` ${s.uncharged.length} completed order${s.uncharged.length > 1 ? 's were' : ' was'} not charged.` : ''} Open the shop and use Set commission start.`, shopRef);
      if (s.phase === 'free' && s.daysLeft <= 3)
        add('medium', 'free-ending', `${s.name}: free period ends ${s.daysLeft <= 1 ? 'within a day' : `in ${s.daysLeft} days`}`, `Orders placed from ${label(s.freeEndDay)} carry 10% commission.`, shopRef);
      if (s.phase === 'active' && s.freeEndDay && diffDays(s.freeEndDay, m.today) <= 7)
        add('info', 'free-ended', `${s.name}: free period ended ${label(s.freeEndDay)}`, 'New orders now carry 10% commission.', shopRef);
      if (s.pendingReported.length)
        add('high', 'reported', `${s.name} reported a payment`, `${fmt(sum(s.pendingReported, p => p.cents))} reported as sent. Check it arrived, then confirm it in Collections.`, shopRef);
      if (s.balance > 0)
        add(s.overdue ? 'high' : 'info', 'owes', `${s.name} owes ${fmt(s.balance)}`, s.overdue ? `The oldest unpaid commission is ${s.overdueDays} days old.` : `${s.unpaidCount} order${s.unpaidCount === 1 ? '' : 's'} not yet paid.`, shopRef);
      const before = balanceOn(m, s, addDays(m.today, -14));
      if (s.balance >= 20000 && s.balance - before >= 10000 && (before <= 0 || s.balance >= before * 1.5))
        add('medium', 'balance-up', `${s.name}: balance up ${fmt(s.balance - Math.max(0, before))} in 2 weeks`, `From ${fmt(Math.max(0, before))} to ${fmt(s.balance)}.`, shopRef);
      if (s.status === 'live' && s.liveDay && diffDays(s.liveDay, m.today) >= 14 && (!s.lastOrder || diffDays(s.lastOrder, m.today) > 21))
        add('info', 'quiet', `${s.name}: no orders in ${s.lastOrder ? diffDays(s.lastOrder, m.today) : diffDays(s.liveDay, m.today)} days`, s.lastOrder ? `Last order ${label(s.lastOrder)}.` : 'No orders since going live.', shopRef);
      if (s.cancelRate != null && s.cancelSample >= 4 && s.cancelRate >= 0.3)
        add('medium', 'cancels', `${s.name}: ${Math.round(s.cancelRate * 100)}% of orders cancelled or returned`, `${Math.round(s.cancelRate * s.cancelSample)} of ${s.cancelSample} finished orders in the last 90 days.`, shopRef);
      if (s.delayedCount >= 2)
        add('medium', 'delays', `${s.name}: ${s.delayedCount} delayed orders`, `Not shipped within ${m.settings.preparing_overdue_days || 4} days of ordering, in the last 90 days.`, {...shopRef, orderId: s.delayed[0]?.id});
    });
    const cur = totals(m, addDays(m.today, -29), m.today), prev = totals(m, addDays(m.today, -59), addDays(m.today, -30));
    if (prev.gmv >= 50000 && cur.completed + prev.completed >= 6) {
      const ch = (cur.gmv - prev.gmv) / prev.gmv;
      if (Math.abs(ch) >= 0.3) add(ch > 0 ? 'info' : 'medium', 'trend', `Marketplace sales ${ch > 0 ? 'up' : 'down'} ${Math.round(Math.abs(ch) * 100)}%`, `${fmt(cur.gmv)} in the last 30 days against ${fmt(prev.gmv)} the 30 days before.`);
    }
    const rank = {high: 0, medium: 1, info: 2};
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  }

  function health(m) {
    const k = kpis(m, period('90d', m.today));
    const parts = [];
    const due = k.collectedAll + k.outstanding;
    parts.push({name: 'Collection', weight: 25, score: due > 0 ? k.collectedAll / due : null, explain: due > 0 ? `${fmt(k.collectedAll)} collected of ${fmt(due)} owed in total` : 'No commission owed yet'});
    const ended = m.orders.filter(o => diffDays(o.day, m.today) < 90 && ['completed', 'cancelled', 'returned'].includes(o.status));
    const done = ended.filter(o => o.status === 'completed').length;
    parts.push({name: 'Order completion', weight: 25, score: ended.length >= 3 ? done / ended.length : null, explain: ended.length >= 3 ? `${done} of ${ended.length} finished orders completed (90 days)` : 'Fewer than 3 finished orders in 90 days'});
    const cur = totals(m, addDays(m.today, -29), m.today).gmv, prev = totals(m, addDays(m.today, -59), addDays(m.today, -30)).gmv;
    parts.push({name: 'Sales trend', weight: 20, score: prev > 0 ? Math.min(1, Math.max(0, 0.5 + (cur - prev) / prev / 2)) : null, explain: prev > 0 ? `Last 30 days ${pct((cur - prev) / prev)} against the 30 before` : 'No sales in the previous 30 days to compare'});
    const live = m.shops.filter(s => s.status === 'live');
    const selling = live.filter(s => s.ordersLast30 > 0).length;
    parts.push({name: 'Active sellers', weight: 20, score: live.length ? selling / live.length : null, explain: live.length ? `${selling} of ${live.length} live shops had an order in 30 days` : 'No live shops'});
    const configured = live.filter(s => s.phase !== 'missing').length;
    parts.push({name: 'Commission setup', weight: 10, score: live.length ? configured / live.length : null, explain: live.length ? `${configured} of ${live.length} live shops have a commission start date` : 'No live shops'});
    const counted = parts.filter(p => p.score != null);
    const w = sum(counted, p => p.weight);
    return {score: w ? Math.round(sum(counted, p => p.score * p.weight) / w * 100) : null, parts, counted: counted.length};
  }

  function ledger(m) {
    const name = id => m.shops.find(s => s.id === id)?.name || id;
    const orderNo = id => m.orders.find(o => o.id === id)?.order_number || (id ? '#' + id : '');
    const rows = [];
    m.commissions.forEach(c => {
      rows.push({day: c.day, at: c.sold_at, type: 'Commission', shopId: c.shop_id, shop: name(c.shop_id), ref: orderNo(c.order_id), description: `${c.product_name} · ${Number(c.rate) * 100}% of ${fmt(c.priceCents)}${Number(c.rate) === 0 ? ' (free period)' : ''}`, effect: c.cents, orderId: c.order_id});
      if (c.status === 'Void') rows.push({day: dayKey(c.voided_at) || c.day, at: c.voided_at, type: 'Reversal', shopId: c.shop_id, shop: name(c.shop_id), ref: orderNo(c.order_id), description: `${c.product_name} · order no longer completed`, effect: -c.cents, orderId: c.order_id});
    });
    m.payments.forEach(p => rows.push({day: p.day, at: p.received_at || p.sent_at, type: p.received ? 'Payment' : 'Payment reported', shopId: p.shop_id, shop: name(p.shop_id), ref: p.reference || '', description: [p.method ? METHOD[p.method] : p.reported_by_seller ? 'Reported by seller' : '', p.note].filter(Boolean).join(' · ') || (p.received ? 'Received' : 'Waiting for confirmation'), effect: p.received ? -p.cents : 0, pending: !p.received}));
    m.adjustments.forEach(a => rows.push({day: a.day, at: a.created_at, type: 'Adjustment', shopId: a.shop_id, shop: name(a.shop_id), ref: a.created_by || '', description: a.reason, effect: a.cents}));
    return rows.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  }
  const METHOD = {instapay: 'InstaPay', bank_transfer: 'Bank transfer', cash: 'Cash', other: 'Other'};

  function statement(m, shopId) {
    const s = m.shops.find(x => x.id === shopId);
    if (!s) return null;
    const rows = ledger(m).filter(r => r.shopId === shopId).reverse();
    let running = 0;
    rows.forEach(r => { running += r.effect; r.running = running; });
    return {shop: s, rows, check: running === s.balance};
  }

  function monthly(m) {
    const first = [m.orders[0]?.day, m.commissions[0]?.day, m.shops.map(s => s.created_at && dayKey(s.created_at)).filter(Boolean).sort()[0]].filter(Boolean).sort()[0] || m.today;
    return buckets('month', first, m.today).reverse().map(b => ({...b, ...totals(m, b.from, b.to),
      newShops: m.shops.filter(s => inRange(dayKey(s.created_at), b.from, b.to)).length,
      adjustments: sum(m.adjustments.filter(a => inRange(a.day, b.from, b.to)), a => a.cents)}));
  }

  function calendar(m, days = 60) {
    const until = addDays(m.today, days);
    return m.shops.filter(s => s.freeEndDay && s.freeEndDay >= m.today && s.freeEndDay <= until)
      .map(s => ({day: s.freeEndDay, shop: s})).sort((a, b) => a.day < b.day ? -1 : 1);
  }

  function newSellers(m, days = 60) {
    return m.shops.filter(s => s.liveDay && diffDays(s.liveDay, m.today) <= days).map(s => {
      const age = diffDays(s.liveDay, m.today) + 1;
      return {shop: s, age, orders: s.orderCount, sales: s.gmv, perWeek: s.orderCount / Math.max(1, age / 7)};
    }).sort((a, b) => b.sales - a.sales);
  }

  const csvCell = v => {
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    const s = v == null ? '' : String(v), risky = /^[=+\-@\t\r]/.test(s);
    return /[",\n\r]/.test(s) || risky ? '"' + (risky ? "'" : '') + s.replace(/"/g, '""') + '"' : s;
  };
  function toCSV(columns, rows) {
    return '﻿' + [columns.map(c => csvCell(c.title)).join(','), ...rows.map(r => columns.map(c => csvCell(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(','))].join('\r\n') + '\r\n';
  }

  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const utf8 = s => new TextEncoder().encode(s);
  function zip(files) {
    const parts = [], central = []; let offset = 0;
    files.forEach(f => {
      const name = utf8(f.name), data = utf8(f.data), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    });
    const size = central.reduce((t, p) => t + p.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)];
    const out = new Uint8Array(all.reduce((t, p) => t + p.length, 0)); let i = 0;
    all.forEach(p => { out.set(p, i); i += p.length; });
    return out;
  }
  const xml = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const colName = i => { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
  function toXLSX(sheets) {
    const sheetXml = sh => {
      const rows = [sh.columns.map(c => ({v: c.title, s: 1})), ...sh.rows.map(r => sh.columns.map(c => {
        const v = typeof c.value === 'function' ? c.value(r) : r[c.value];
        return {v, money: c.money, s: c.money ? 2 : 0};
      }))];
      const body = rows.map((row, ri) => `<row r="${ri + 1}">${row.map((cell, ci) => {
        const ref = colName(ci) + (ri + 1);
        if (typeof cell.v === 'number' && isFinite(cell.v)) return `<c r="${ref}" s="${cell.s}"><v>${cell.v}</v></c>`;
        if (cell.v == null || cell.v === '') return `<c r="${ref}" s="${cell.s}"/>`;
        return `<c r="${ref}" s="${cell.s}" t="inlineStr"><is><t xml:space="preserve">${xml(cell.v)}</t></is></c>`;
      }).join('')}</row>`).join('');
      const widths = sh.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || (c.money ? 16 : 22)}" customWidth="1"/>`).join('');
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths}</cols><sheetData>${body}</sheetData></worksheet>`;
    };
    const safe = n => xml(String(n).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    const files = [
      {name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`},
      {name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
      {name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${safe(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`},
      {name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`},
      {name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;EGP &quot;#,##0.00;[Red]&quot;-EGP &quot;#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf fontId="1" applyFont="1" xfId="0"/><xf numFmtId="164" applyNumberFormat="1" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`},
      ...sheets.map((s, i) => ({name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s)}))
    ];
    return zip(files);
  }

  return {RATE, OVERDUE_DAYS, MIN_HISTORY_DAYS, MIN_HISTORY_ORDERS, PERIODS, METHOD,
    cents, egp, fmt, compact, pct, dayKey, addDays, diffDays, weekStart, monthStart, label, shortLabel, monthLabel,
    prepare, period, totals, kpis, series, leaderboard, forecast, alerts, health, ledger, statement, monthly, calendar, newSellers, balanceOn,
    toCSV, toXLSX, crc32};
});
