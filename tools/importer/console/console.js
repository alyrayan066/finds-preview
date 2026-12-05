(() => {
  const CFG = window.FINDS_CONSOLE || {};
  const F = window.FindsFinance, Ch = window.FindsCharts;
  const app = document.getElementById('app');
  const sb = window.supabase.createClient(CFG.url, CFG.anon, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'finds-console-auth'}});
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const fmt = c => F.fmt(c), fmtW = c => F.fmt(c, {whole: Math.abs(c) >= 1000000});
  const BLUE = '#2D5B7C', LIGHT = '#72A0C1', KRAFT = '#BFA57B', OK = '#2C7652';
  const CITIES = ['Alexandria', 'Cairo', 'Giza', 'Dakahlia', 'Red Sea', 'Beheira', 'Fayoum', 'Gharbia', 'Ismailia', 'Menofia', 'Minya', 'Qalyubia', 'New Valley', 'Suez', 'Aswan', 'Assiut', 'Beni Suef', 'Port Said', 'Damietta', 'Sharkia', 'South Sinai', 'Kafr El Sheikh', 'Matrouh', 'Luxor', 'Qena', 'North Sinai', 'Sohag'];
  const state = {session: null, me: null, snap: null, model: null, loadedAt: 0, loading: null, error: '',
    period: localStorage.getItem('finds-period') || '30d', custom: {}, gran: 'week',
    filter: 'all', sort: 'balance', q: '', ledgerQ: '', ledgerType: '', ledgerShop: '', importFile: '', importShop: ''};

  const api = async (path, body) => {
    const r = await fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Finds-Token': CFG.token}, body: JSON.stringify(body || {})});
    return r.json();
  };
  setInterval(() => api('/api/ping').catch(() => {}), 60000);

  function toast(text, error = false) {
    const t = document.getElementById('toast');
    t.textContent = text; t.className = 'toast' + (error ? ' error' : ''); t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 3600);
  }
  function confirmBox({title, body, ok = 'Confirm', danger = false}) {
    return new Promise(resolve => {
      const d = document.createElement('dialog');
      d.innerHTML = `<form method="dialog" class="dlg"><h2>${esc(title)}</h2><p>${body}</p><div class="dlg-actions"><button class="btn" value="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" value="yes">${esc(ok)}</button></div></form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); });
      d.showModal();
    });
  }
  const errText = e => (e && (e.message || e.error_description || e.error)) || String(e || 'Something went wrong');
  async function fnError(error, data) {
    if (data?.error) return data.error;
    try { const j = await error?.context?.json?.(); if (j?.error) return j.error; } catch {}
    return errText(error);
  }
  const download = (name, data, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], {type}));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast(`Saved ${name} to your Downloads folder`);
  };
  const stamp = () => F.dayKey(new Date());
  const exportCSV = (name, columns, rows) => download(`${name}-${stamp()}.csv`, F.toCSV(columns, rows), 'text/csv;charset=utf-8');
  const exportXLSX = (name, sheets) => download(`${name}-${stamp()}.xlsx`, F.toXLSX(sheets), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const money = k => ({title: k[0], value: r => F.egp(k[1](r)), money: true});

  // ---------------------------------------------------------------- data
  function loadSnapshot(force = false) {
    if (state.loading) return state.loading;
    if (!force && state.model && Date.now() - state.loadedAt < 120000) return Promise.resolve();
    state.error = '';
    state.loading = sb.rpc('admin_finance_snapshot').then(({data, error}) => {
      if (error) state.error = errText(error);
      else { state.snap = data; state.model = F.prepare(data, new Date()); state.loadedAt = Date.now(); }
    }, e => { state.error = errText(e); }).finally(() => { state.loading = null; });
    return state.loading;
  }
  const shopById = id => state.model?.shops.find(s => s.id === id);

  // ---------------------------------------------------------------- auth
  async function boot() {
    const {data: {session}} = await sb.auth.getSession();
    if (!session) return signInView();
    const {data: me, error} = await sb.from('profiles').select('role,is_owner,full_name').eq('id', session.user.id).maybeSingle();
    if (error || me?.role !== 'admin') {
      await sb.auth.signOut();
      return signInView(error ? errText(error) : 'This account isn’t a Finds admin. Only admins can use this app.');
    }
    state.session = session; state.me = {...me, email: session.user.email, id: session.user.id};
    route();
  }
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') { state.session = null; state.me = null; state.model = null; signInView(); }
    if (session) state.session = session;
  });

  function signInView(message = '', ok = false) {
    app.className = '';
    app.innerHTML = `<div class="signin">
      <div class="signin-art"><img src="/images/finds-logo-blue.svg" alt="finds"><div><h1>Run Finds from one place.</h1><p>Commissions, collections, sellers and imports, all from live Finds data.</p><div class="rack" aria-hidden="true"><span></span><span></span><span></span></div></div><p>${CFG.local ? 'LOCAL test copy: ' + esc(CFG.url) : 'Connected to the live Finds site.'}</p></div>
      <div class="signin-form"><h2>Sign in</h2><p class="sub" style="color:var(--ink-3)">Use your Finds admin email and password. They’re the same as on the website.</p>
        ${message ? `<p class="msg ${ok ? 'ok' : 'error'}" role="alert">${esc(message)}</p>` : ''}
        <form class="form" id="signin"><label class="field">Email<input name="email" type="email" required autocomplete="username"></label><label class="field">Password<input name="password" type="password" required autocomplete="current-password"></label><button class="btn primary">Sign in</button></form>
        <p><button type="button" class="link-btn" id="forgot">Forgot your password?</button></p>
        <p style="color:var(--ink-3);font-size:13px">There’s no sign-up here. New admins are invited by the Finds owner from Admin accounts.</p></div></div>`;
    const f = app.querySelector('#signin');
    f.email.value = localStorage.getItem('finds-console-email') || '';
    (f.email.value ? f.password : f.email).focus();
    f.onsubmit = async e => {
      e.preventDefault();
      const b = f.querySelector('button'); b.disabled = true; b.textContent = 'Signing in…';
      const {error} = await sb.auth.signInWithPassword({email: f.email.value.trim(), password: f.password.value});
      if (error) { b.disabled = false; b.textContent = 'Sign in'; return signInView(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : errText(error)); }
      localStorage.setItem('finds-console-email', f.email.value.trim());
      boot();
    };
    app.querySelector('#forgot').onclick = async () => {
      const email = f.email.value.trim();
      if (!email) return signInView('Enter your email first, then press Forgot your password.');
      const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo: CFG.site + '?finds_buyer=reset'});
      signInView(error ? errText(error) : 'If that email has a Finds account, a reset link is on its way. It opens the Finds website, where you choose a new password. The new password then works here too.', !error);
    };
  }

  // ---------------------------------------------------------------- shell
  const ICONS = {
    dashboard: '<path d="M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z"/>',
    commissions: '<path d="M12 2a10 10 0 100 20 10 10 0 000-20zm1 15.9V19h-2v-1.1A3.5 3.5 0 018.5 15h2a1.5 1.5 0 001.5 1h1a1.5 1.5 0 000-3h-1a3.5 3.5 0 01-1-6.9V5h2v1.1A3.5 3.5 0 0115.5 9h-2a1.5 1.5 0 00-1.5-1h-1a1.5 1.5 0 000 3h1a3.5 3.5 0 011 6.9z"/>',
    sellers: '<path d="M4 4h16l1 5a3 3 0 01-5 2 3 3 0 01-4 0 3 3 0 01-4 0 3 3 0 01-5-2zm1 9h14v7H5z"/>',
    collections: '<path d="M3 6h18v12H3zm2 2v8h14V8zm7 1a3 3 0 110 6 3 3 0 010-6z"/>',
    analytics: '<path d="M4 20V10h3v10zm6 0V4h3v16zm6 0v-7h3v7z"/>',
    forecast: '<path d="M3 17l5-5 4 4 8-8v4h2V4h-8v2h4l-6 6-4-4-7 7z"/>',
    reports: '<path d="M6 2h9l5 5v15H6zm8 1.5V8h4.5zM9 12v2h8v-2zm0 4v2h8v-2z"/>',
    alerts: '<path d="M12 22a2 2 0 002-2h-4a2 2 0 002 2zm6-6V11a6 6 0 00-5-5.9V4h-2v1.1A6 6 0 006 11v5l-2 2v1h16v-1z"/>',
    'add-seller': '<path d="M15 12a4 4 0 10-4-4 4 4 0 004 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2zm9 4c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z"/>',
    'seller-links': '<path d="M10.6 13.4a1 1 0 010-1.4l3.5-3.5a1 1 0 011.4 1.4L12 13.4a1 1 0 01-1.4 0zM8.5 19a4.5 4.5 0 01-3.2-7.7l2.1-2.1 1.4 1.4-2.1 2.1a2.5 2.5 0 003.5 3.5l2.1-2.1 1.4 1.4-2.1 2.1A4.5 4.5 0 018.5 19zm7-5.3l-1.4-1.4 2.1-2.1a2.5 2.5 0 00-3.5-3.5l-2.1 2.1-1.4-1.4 2.1-2.1a4.5 4.5 0 016.4 6.4z"/>',
    import: '<path d="M11 3h2v9l3-3 1.4 1.4L12 15.8 6.6 10.4 8 9l3 3zM4 18h16v2H4z"/>',
    admins: '<path d="M12 2l8 3v6c0 5-3.4 9.7-8 11-4.6-1.3-8-6-8-11V5zm0 5a3 3 0 100 6 3 3 0 000-6zm0 8c-2 0-4 1-4 2v.5a8.9 8.9 0 008 0V17c0-1-2-2-4-2z"/>',
    account: '<path d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4 0-9 2-9 5v3h18v-3c0-3-5-5-9-5z"/>'
  };
  const NAV = [
    ['Business', [['dashboard', 'Dashboard'], ['commissions', 'Commissions'], ['sellers', 'Sellers'], ['collections', 'Collections'], ['analytics', 'Analytics'], ['forecast', 'Forecast'], ['reports', 'Reports'], ['alerts', 'Alerts']]],
    ['Sellers and pieces', [['add-seller', 'Add seller'], ['seller-links', 'Seller links'], ['import', 'Import pieces']]],
    ['Admin', [['admins', 'Admin accounts'], ['account', 'My account']]]
  ];
  function shell(current, html) {
    const alertCount = state.model ? F.alerts(state.model).filter(a => a.level === 'high').length : 0;
    app.className = 'app';
    app.innerHTML = `<aside class="rail"><div class="rail-brand"><img src="/images/finds-logo-blue.svg" alt="finds"><span>Importer</span></div>
      ${NAV.map(([g, items]) => `<div class="group">${esc(g)}</div><nav>${items.map(([k, l]) => `<a href="#/${k}"${k === current ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICONS[k]}</svg>${esc(l)}${k === 'alerts' && alertCount ? `<span class="count" aria-label="${alertCount} urgent">${alertCount}</span>` : ''}</a>`).join('')}</nav>`).join('')}
      <div class="rail-foot"><span>Signed in as</span><b title="${esc(state.me.email)}">${esc(state.me.email)}</b><span>${state.me.is_owner ? 'Owner' : 'Admin'} · ${CFG.local ? '<span class="env-local">LOCAL test copy</span>' : 'Live site'}</span><button type="button" class="link-btn" id="signout" style="justify-self:start;color:#C9D0D5">Sign out</button></div></aside>
      <main class="main" id="main">${html}</main>`;
    app.querySelector('#signout').onclick = () => sb.auth.signOut();
  }
  const top = (title, sub, actions = '') => `<div class="top"><div><h1>${esc(title)}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div><div class="top-actions">${actions}</div></div>`;
  const updated = () => state.loadedAt ? `<span class="updated">Updated ${new Date(state.loadedAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}</span><button class="btn small" data-refresh>Refresh</button>` : '';
  const periodPicker = () => `<div class="seg" role="group" aria-label="Period">${F.PERIODS.map(([k, l]) => `<button type="button" data-period="${k}" aria-pressed="${state.period === k}">${esc(l)}</button>`).join('')}</div>${state.period === 'custom' ? `<span class="custom-range"><input type="date" data-custom="from" value="${esc(state.custom.from || '')}" aria-label="From"><span>to</span><input type="date" data-custom="to" value="${esc(state.custom.to || '')}" aria-label="To"></span>` : ''}`;
  function bindCommon(main) {
    main.querySelectorAll('[data-period]').forEach(b => b.onclick = () => { state.period = b.dataset.period; localStorage.setItem('finds-period', state.period); if (state.period === 'custom' && !state.custom.from) state.custom = {from: F.addDays(state.model.today, -13), to: state.model.today}; route(); });
    main.querySelectorAll('[data-custom]').forEach(i => i.onchange = () => { state.custom[i.dataset.custom] = i.value; route(); });
    main.querySelectorAll('[data-refresh]').forEach(b => b.onclick = async () => { b.disabled = true; await loadSnapshot(true); route(); });
    main.querySelectorAll('[data-shop]').forEach(el => {
      const go = () => { location.hash = '#/shop/' + encodeURIComponent(el.dataset.shop); };
      el.addEventListener('click', e => { if (e.target.closest('button,a') && e.target.closest('[data-shop]') !== el) return; go(); });
      if (el.tagName === 'TR') { el.tabIndex = 0; el.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); }
    });
  }
  const per = () => F.period(state.period, state.model.today, state.custom);
  const autoGran = p => !p.from ? 'month' : p.days <= 31 ? 'day' : p.days <= 180 ? 'week' : 'month';
  const delta = (x, invert = false) => x == null ? '' : `<span class="delta ${(x > 0) !== invert ? 'up' : x < 0 || invert ? 'down' : ''}">${F.pct(x)}</span>`;
  const phaseBadge = s => ({free: `<span class="badge free">Free period</span>`, active: `<span class="badge active">Commission active</span>`, missing: `<span class="badge missing">No start date</span>`, not_live: `<span class="badge not_live">Not live yet</span>`})[s.phase];
  function countdown(s) {
    if (s.phase === 'missing') return '<small style="color:var(--stamp)">Not charged: no start date set. Set it in the shop’s profile.</small>';
    if (!s.liveAt) return '<small>Starts when the shop goes live</small>';
    const cls = s.phase === 'active' ? 'done' : s.daysLeft <= 3 ? 'ending' : '';
    return `<div class="countdown ${cls}"><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${s.freeDays}" aria-valuenow="${Math.round(s.freeProgress * s.freeDays)}" aria-label="Free period used"><i style="width:${(s.freeProgress * 100).toFixed(1)}%"></i></div><small>${s.phase === 'free' ? `${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left, ends ${esc(F.label(s.freeEndDay))}` : `Ended ${esc(F.label(s.freeEndDay))}`}</small><small>${esc(F.label(s.liveDay))} to ${esc(F.label(s.freeEndDay))}</small></div>`;
  }

  // ---------------------------------------------------------------- router
  async function route() {
    if (!state.me) return;
    const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    const page = pagesList.includes(parts[0]) ? parts[0] : 'dashboard', arg = parts[1] || '';
    const finance = ['dashboard', 'commissions', 'shop', 'sellers', 'collections', 'analytics', 'forecast', 'reports', 'alerts', 'add-seller', 'seller-links', 'import'].includes(page);
    if (finance && !state.model) {
      shell(page, top('Loading', '') + '<p class="boot">Loading live finance data…</p>');
      await loadSnapshot();
      if (!state.model) {
        shell(page, top('Can’t load Finds data', '') + `<div class="panel"><p class="msg error">${esc(state.error || 'The finance data didn’t load.')}</p><p style="margin-top:12px"><button class="btn" id="retry">Try again</button></p></div>`);
        document.getElementById('retry').onclick = () => loadSnapshot(true).then(route);
        return;
      }
    } else if (finance && Date.now() - state.loadedAt > 300000) loadSnapshot(true).then(() => route());
    const pages = {dashboard, commissions, shop: () => profile(arg), sellers, collections, analytics, forecast, reports, alerts: alertsPage, 'add-seller': addSeller, 'seller-links': sellerLinks, import: importPage, admins, account};
    pages[page]();
    document.getElementById('main')?.focus?.();
    window.scrollTo(0, 0);
  }
  const pagesList = ['dashboard', 'commissions', 'shop', 'sellers', 'collections', 'analytics', 'forecast', 'reports', 'alerts', 'add-seller', 'seller-links', 'import', 'admins', 'account'];
  window.addEventListener('hashchange', route);

  // ---------------------------------------------------------------- dashboard
  function dashboard() {
    const m = state.model, p = per(), k = F.kpis(m, p), alerts = F.alerts(m), h = F.health(m), fc = F.forecast(m);
    const owing = m.shops.filter(s => s.balance > 0), overdue = owing.filter(s => s.overdue);
    const stat = (label, value, change, sub = '', invert = false) => `<div class="stat"><div class="k"><span>${esc(label)}</span>${delta(change, invert)}</div><div class="v">${value}</div>${sub ? `<div class="d">${sub}</div>` : ''}</div>`;
    const ending = F.calendar(m, 30);
    shell('dashboard', top('Dashboard', `How Finds is doing, ${esc(p.label.toLowerCase())}. Everything here is actual recorded data.`, periodPicker() + updated()) + `
      <section class="hero">
        <div class="tag-wrap"><div class="owed-tag"><div class="lbl">Owed to Finds right now</div><div class="amount">${esc(fmtW(k.outstanding))}</div>
          <div class="meta">${owing.length ? `<b>${owing.length}</b> shop${owing.length === 1 ? '' : 's'} owe${owing.length === 1 ? 's' : ''} money${overdue.length ? `, <b>${overdue.length}</b> overdue` : ''}.` : 'Nobody owes Finds anything.'}<br>Collected so far: <b>${esc(fmt(k.collectedAll))}</b>${k.credits ? `<br>Credits held for shops: <b>${esc(fmt(-k.credits))}</b>` : ''}${k.pendingReported.length ? `<br><b>${k.pendingReported.length}</b> payment${k.pendingReported.length === 1 ? '' : 's'} reported, waiting for you` : ''}</div>
          <a class="btn small" href="#/collections">Open collections</a></div></div>
        <div class="right-stack">
          <div class="ledger-strip" aria-label="Commission earned"><div class="first"><div class="k">Commission earned, lifetime</div><div class="v">${esc(fmt(k.lifetime))}</div></div><div><div class="k">This month</div><div class="v">${esc(fmt(k.month))}</div></div><div><div class="k">This week</div><div class="v">${esc(fmt(k.week))}</div></div><div><div class="k">Today</div><div class="v">${esc(fmt(k.today))}</div></div></div>
          <div class="stats">
            ${stat('Commission earned', esc(fmt(k.period.commission)), k.changes.commission)}
            ${stat('Collected', esc(fmt(k.period.collected)), k.changes.collected)}
            ${stat('Completed orders', esc(k.period.completed), k.changes.completed, k.period.placed ? `${k.period.placed} placed, ${k.period.cancelled} cancelled or returned` : '')}
            ${stat('Marketplace sales', esc(fmt(k.period.gmv)), k.changes.gmv, 'Completed orders only')}
            ${stat('Average order value', esc(fmt(k.period.aov)), k.changes.aov)}
          </div>
          <div class="panel" style="padding:14px 18px"><div class="shops-line"><div><b>${k.activeShops}</b><span>live shops</span></div><div><b>${k.freeShops}</b><span>in their free period</span></div><div><b>${k.payingShops}</b><span>paying commission</span></div>${k.missingShops ? `<div><b style="color:var(--stamp)">${k.missingShops}</b><span>live with no commission start date</span></div>` : ''}</div></div>
        </div>
      </section>
      <section class="grid split">
        <div class="panel"><div class="panel-head"><h2>Commission and sales</h2><p>${esc(p.label)}${p.from ? `, compared with the ${p.days} days before` : ''}</p></div><div class="chart" id="dash-chart"></div><div id="dash-legend"></div></div>
        <div class="panel"><div class="panel-head"><h2>Needs attention</h2><a href="#/alerts">All alerts (${alerts.length})</a></div>${alertList(alerts.slice(0, 6))}</div>
      </section>
      <section class="grid cols-2" style="margin-top:16px">
        <div class="panel"><div class="panel-head"><h2>Next 30 days</h2></div>
          <div class="grid" style="gap:12px">
            <div><b>Free periods ending</b>${ending.length ? `<ul style="margin:6px 0 0;padding-left:18px">${ending.map(e => `<li><a href="#/shop/${encodeURIComponent(e.shop.id)}">${esc(e.shop.name)}</a>, ${esc(F.label(e.day))} (${F.diffDays(m.today, e.day)} days)</li>`).join('')}</ul>` : '<p style="color:var(--ink-3)">None in the next 30 days.</p>'}</div>
            <div><b>To collect</b><p>${esc(fmt(k.outstanding))} owed now${overdue.length ? `, ${esc(fmt(overdue.reduce((t, s) => t + s.balance, 0)))} of it overdue` : ''}.</p></div>
            <div><b>Expected commission</b> <span class="badge estimate">Estimate</span><p>${fc.enough ? `${esc(fmt(fc.next30.expected))} (range ${esc(fmt(fc.next30.conservative))} to ${esc(fmt(fc.next30.best))}). <a href="#/forecast">How this is worked out</a>` : `Not enough history yet. ${esc(fc.reason)}`}</p></div>
          </div></div>
        <div class="panel"><div class="panel-head"><h2>Business health</h2><p>Weighted score out of 100</p></div>${healthBlock(h)}</div>
      </section>`);
    const main = document.getElementById('main'); bindCommon(main); bindAlerts(main);
    const g = autoGran(p), cur = F.series(m, g, p.from, p.to);
    const series = [{name: 'Commission earned', color: BLUE, values: cur.map(b => F.egp(b.commission))}];
    if (p.from) {
      const prev = F.series(m, g, p.prevFrom, p.prevTo);
      series.push({name: 'Previous period', color: LIGHT, dashed: true, fill: false, values: cur.map((_, i) => F.egp(prev[i]?.commission || 0))});
    }
    Ch.line(document.getElementById('dash-chart'), {labels: cur.map(b => b.label.replace('Week of ', '')), tipLabels: cur.map(b => b.label), series, format: v => F.fmt(F.cents(v)), axis: v => F.compact(F.cents(v)),
      extra: i => `<div>Sales: ${esc(F.fmt(cur[i].gmv))}</div><div>Completed orders: ${cur[i].completed}</div>`, height: 260, label: 'Commission earned over time'});
    document.getElementById('dash-legend').innerHTML = Ch.legend(series);
  }
  function healthBlock(h) {
    if (h.score == null) return '<p class="empty"><b>Not enough activity to score yet</b>The score appears once there are orders and live shops to measure.</p>';
    return `<div class="health"><div class="score">${h.score}<small>/100</small></div><ul>${h.parts.map(p => `<li class="${p.score == null ? 'na' : ''}"><span>${esc(p.name)}</span><span class="mini"><i style="width:${p.score == null ? 0 : Math.round(p.score * 100)}%"></i></span><span>${p.score == null ? 'n/a' : Math.round(p.score * 100)}</span></li>`).join('')}</ul>
      <details><summary>How the score is calculated</summary><ul>${h.parts.map(p => `<li><b>${esc(p.name)}</b> (weight ${p.weight}): ${esc(p.explain)}${p.score == null ? '. Left out of the score.' : ''}</li>`).join('')}</ul><p>Each part is 0 to 100. The score is their weighted average, counting only the parts that have data.</p></details></div>`;
  }
  const alertList = list => list.length ? `<div class="alerts">${list.map((a, i) => `<button type="button" class="alert ${a.level}" data-alert="${i}"><span class="dot" aria-hidden="true"></span><span><b>${esc(a.title)}</b><span>${esc(a.detail)}</span></span><span class="go">${a.shopId ? 'Open' : ''}</span></button>`).join('')}</div>` : '<p class="empty"><b>All clear</b>No alerts right now.</p>';
  function bindAlerts(main, list = F.alerts(state.model)) {
    main.querySelectorAll('[data-alert]').forEach(b => b.onclick = () => {
      const a = list[+b.dataset.alert];
      if (a.kind === 'reported') location.hash = '#/collections';
      else if (a.shopId) location.hash = '#/shop/' + encodeURIComponent(a.shopId) + (a.orderId ? '/' + a.orderId : '');
      else location.hash = '#/analytics';
    });
  }
  function alertsPage() {
    const list = F.alerts(state.model);
    shell('alerts', top('Alerts', 'Worked out from live data each time the app refreshes.', updated()) + `<div class="panel">${alertList(list)}</div>
      <p style="margin-top:14px;color:var(--ink-3);font-size:13px">Rules: free period ending within 3 days; free period ended in the last 7 days; live shop without a commission start date; payments reported by sellers; any amount owed (overdue after ${F.OVERDUE_DAYS} days); balance up by EGP 100 and 50% in 2 weeks; no orders for 21 days; 30% or more of orders cancelled or returned (at least 4 orders, 90 days); 2 or more orders not shipped within the overdue setting; marketplace sales up or down 30% month on month.</p>`);
    const main = document.getElementById('main'); bindCommon(main); bindAlerts(main, list);
  }

  // ---------------------------------------------------------------- commissions
  const FILTERS = [['all', 'All shops'], ['free', 'Free period'], ['active', 'Commission active'], ['owes', 'Owes money'], ['paid', 'Fully paid'], ['missing', 'No start date']];
  const SORTS = [['balance', 'Highest balance owed'], ['ending', 'Free period ending soonest'], ['sales', 'Highest sales'], ['newest', 'Newest shops'], ['name', 'Name']];
  function filteredShops() {
    const q = state.q.trim().toLowerCase();
    let list = state.model.shops.filter(s => !q || [s.name, s.owner_name, s.owner_email, s.owner_phone, s.instagram, s.id].some(x => String(x || '').toLowerCase().includes(q)));
    list = list.filter(s => state.filter === 'all' || (state.filter === 'free' && s.phase === 'free') || (state.filter === 'active' && s.phase === 'active') || (state.filter === 'owes' && s.balance > 0) || (state.filter === 'paid' && s.balance <= 0 && s.earned > 0) || (state.filter === 'missing' && s.phase === 'missing'));
    const by = {balance: (a, b) => b.balance - a.balance, ending: (a, b) => (a.phase === 'free' ? a.daysLeft : 1e9) - (b.phase === 'free' ? b.daysLeft : 1e9), sales: (a, b) => b.gmv - a.gmv, newest: (a, b) => String(b.created_at).localeCompare(String(a.created_at)), name: (a, b) => a.name.localeCompare(b.name)};
    return list.sort(by[state.sort] || by.balance);
  }
  const shopColumns = [
    {title: 'Shop', value: 'name'}, {title: 'Seller', value: 'owner_name'}, {title: 'Email', value: 'owner_email'}, {title: 'Phone', value: 'owner_phone'},
    {title: 'Joined', value: 'joinedDay'}, {title: 'Live since', value: 'liveDay'}, {title: 'Free period ends', value: 'freeEndDay'},
    {title: 'Days left', value: s => s.phase === 'free' ? s.daysLeft : ''}, {title: 'Status', value: s => ({free: 'Free period', active: 'Commission active', missing: 'No start date', not_live: 'Not live'})[s.phase]},
    {title: 'Rate', value: s => s.phase === 'active' ? '10%' : s.phase === 'free' ? '0% (free period)' : ''},
    money(['Completed sales', s => s.gmv]), money(['Commission generated', s => s.earned]), money(['Adjustments', s => s.adjusted]), money(['Paid to Finds', s => s.collected]), money(['Outstanding', s => s.balance]),
    {title: 'Orders in balance', value: 'unpaidCount'}, {title: 'Last payment', value: 'lastPayment'}, {title: 'Overdue', value: s => s.overdue ? `Yes, ${s.overdueDays} days` : ''}
  ];
  function commissions() {
    const list = filteredShops(), m = state.model;
    const tot = f => list.reduce((t, s) => t + f(s), 0);
    shell('commissions', top('Commissions', `Every shop’s commission position. 10% of completed orders, after a ${14}-day free period counted from each order’s date.`, updated()) + `
      <div class="toolbar"><input class="search" type="search" placeholder="Search shop, seller, email or phone" value="${esc(state.q)}" id="q" aria-label="Search shops">
        <div class="chips" role="group" aria-label="Filter">${FILTERS.map(([k, l]) => `<button type="button" class="chip" data-filter="${k}" aria-pressed="${state.filter === k}">${esc(l)}</button>`).join('')}</div>
        <label>Sort <select class="sort" id="sort">${SORTS.map(([k, l]) => `<option value="${k}"${state.sort === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <span style="margin-left:auto;display:flex;gap:8px"><button class="btn small" id="x-csv">CSV</button><button class="btn small" id="x-xlsx">Excel</button></span></div>
      ${list.length ? `<div class="table-wrap"><table><thead><tr><th>Shop and seller</th><th>Joined</th><th>Free period</th><th>Status and rate</th><th class="num">Completed sales</th><th class="num">Commission</th><th class="num">Paid</th><th class="num">Outstanding</th><th class="num">Orders owed</th><th>Last payment</th></tr></thead>
      <tbody>${list.map(s => `<tr class="clickable" data-shop="${esc(s.id)}"><td><b>${esc(s.name)}</b><div class="sub">${esc([s.owner_name, s.owner_email].filter(Boolean).join(', ') || 'No seller login')}</div>${s.owner_phone ? `<div class="sub">${esc(s.owner_phone)}</div>` : ''}</td>
        <td class="date">${esc(F.label(s.joinedDay))}</td><td>${countdown(s)}</td><td>${phaseBadge(s)}${s.phase === 'active' || s.phase === 'free' ? `<div class="sub">${s.phase === 'active' ? '10%' : '0%'} on new orders</div>` : ''}</td>
        <td class="num">${esc(fmt(s.gmv))}<div class="sub">${s.completedCount} order${s.completedCount === 1 ? '' : 's'}</div></td><td class="num">${esc(fmt(s.earned))}</td><td class="num">${esc(fmt(s.collected))}</td>
        <td class="num"><b>${esc(fmt(s.balance))}</b>${s.overdue ? '<div><span class="badge overdue">Overdue</span></div>' : s.balance > 0 ? '' : s.earned > 0 ? '<div><span class="badge paid">Paid up</span></div>' : ''}</td>
        <td class="num">${s.unpaidCount}</td><td class="date">${esc(s.lastPayment ? F.label(s.lastPayment) : '—')}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="4">${list.length} shop${list.length === 1 ? '' : 's'}</td><td class="num">${esc(fmt(tot(s => s.gmv)))}</td><td class="num">${esc(fmt(tot(s => s.earned)))}</td><td class="num">${esc(fmt(tot(s => s.collected)))}</td><td class="num">${esc(fmt(tot(s => Math.max(0, s.balance))))}</td><td class="num">${tot(s => s.unpaidCount)}</td><td></td></tr></tfoot></table></div>` : '<p class="empty"><b>No shops match</b>Try a different search or filter.</p>'}
      <p style="margin-top:12px;color:var(--ink-3);font-size:13px">Commission comes from the server’s records: it’s created when an order completes and removed if the order is later returned. Outstanding is the server’s balance: commission plus adjustments, minus payments received. ${m.shops.some(s => s.phase === 'missing') ? '<b style="color:var(--stamp)">Shops marked “No start date” are live but aren’t charged anything: Finds never guesses when a shop went live. Open the shop and use Set commission start with the real date. Orders that completed before you set it stay uncharged.</b>' : ''}</p>`);
    const main = document.getElementById('main'); bindCommon(main);
    const q = main.querySelector('#q');
    q.oninput = () => { state.q = q.value; const pos = q.selectionStart; commissions(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(pos, pos); };
    main.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { state.filter = b.dataset.filter; commissions(); });
    main.querySelector('#sort').onchange = e => { state.sort = e.target.value; commissions(); };
    main.querySelector('#x-csv').onclick = () => exportCSV('finds-commissions', shopColumns, list);
    main.querySelector('#x-xlsx').onclick = () => exportXLSX('finds-commissions', [{name: 'Commissions', columns: shopColumns, rows: list}]);
  }

  // ---------------------------------------------------------------- seller profile
  const statementColumns = [{title: 'Date', value: 'day'}, {title: 'Type', value: 'type'}, {title: 'Order or reference', value: 'ref'}, {title: 'Details', value: 'description'}, money(['Effect on balance', r => r.effect]), money(['Running balance', r => r.running])];
  function profile(id) {
    const m = state.model, s = shopById(id);
    if (!s) return shell('commissions', top('Shop not found', '') + '<p class="empty"><b>This shop isn’t in the latest data</b><a href="#/commissions">Back to commissions</a></p>');
    const st = F.statement(m, s.id);
    const charged = s.commissions.filter(c => c.order_id != null || c.cents >= 0);
    const orderOf = c => s.orders.find(o => o.id === c.order_id);
    const statusLabel = c => c.status === 'Void' ? 'Reversed' : Number(c.rate) === 0 ? 'Free period' : c.status === 'Paid' ? 'Paid' : 'Unpaid';
    shell('commissions', `<a class="crumb" href="#/commissions">Commissions</a>
      <div class="profile-head"><div><h1>${esc(s.name)}</h1><div class="facts"><span>${phaseBadge(s)}</span>
        <span>Seller <b>${esc(s.owner_name || '—')}</b></span>${s.owner_email ? `<span><a href="mailto:${esc(s.owner_email)}">${esc(s.owner_email)}</a></span>` : ''}${s.owner_phone ? `<span>${esc(s.owner_phone)}</span>` : ''}${s.instagram ? `<span><a href="https://www.instagram.com/${encodeURIComponent(s.instagram)}" target="_blank" rel="noopener">@${esc(s.instagram)}</a></span>` : ''}
        <span>Joined <b>${esc(F.label(s.joinedDay))}</b></span><span>Live since <b>${esc(s.liveDay ? F.label(s.liveDay) : 'not set')}</b></span></div></div>
        <div class="top-actions no-print"><button class="btn primary" id="pay">Record payment</button><button class="btn" id="adj">Adjust balance</button><button class="btn" id="terms">${s.liveAt ? 'Change' : 'Set'} commission start</button></div></div>
      <div class="grid cols-2" style="margin-bottom:16px"><div class="panel"><div class="panel-head"><h2>Free period</h2><p>${s.freeDays} days, counted from each order’s date</p></div>${countdown(s)}</div>
        <div class="stats"><div class="stat"><div class="k">Total sales</div><div class="v">${esc(fmt(s.gmv))}</div><div class="d">${s.completedCount} completed orders</div></div><div class="stat"><div class="k">Commission generated</div><div class="v">${esc(fmt(s.earned))}</div></div><div class="stat"><div class="k">Paid to Finds</div><div class="v">${esc(fmt(s.collected))}</div><div class="d">${esc(s.lastPayment ? 'Last ' + F.label(s.lastPayment) : 'No payments yet')}</div></div><div class="stat"><div class="k">Outstanding</div><div class="v">${esc(fmt(s.balance))}</div><div class="d">${s.overdue ? `<span class="badge overdue">Overdue ${s.overdueDays} days</span>` : `${s.unpaidCount} order${s.unpaidCount === 1 ? '' : 's'} unpaid`}</div></div></div></div>
      <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>How the balance is worked out</h2></div>
        <div class="equation"><div class="term"><small>Commission on completed orders</small><b>${esc(fmt(s.earned))}</b></div><span class="op">+</span><div class="term"><small>Adjustments</small><b>${esc(fmt(s.adjusted))}</b></div><span class="op">−</span><div class="term"><small>Payments received</small><b>${esc(fmt(s.collected))}</b></div><span class="op">=</span><div class="term result"><small>${s.balance < 0 ? 'Credit' : 'Outstanding'}</small><b>${esc(fmt(s.balance))}</b></div>
        <span class="note">${st.check ? 'The statement below adds up to the same balance the server reports.' : '<b style="color:var(--stamp)">The statement doesn’t match the server balance. Refresh, and report this if it stays.</b>'} Payments the seller reported but you haven’t confirmed don’t count yet.</span></div>
        ${s.uncharged.length ? `<p class="msg error" style="margin-top:12px">${s.uncharged.length} completed order${s.uncharged.length > 1 ? 's were' : ' was'} not charged because the shop had no commission start date when ${s.uncharged.length > 1 ? 'they' : 'it'} completed: ${s.uncharged.map(o => esc(o.order_number)).join(', ')}.</p>` : ''}</div>
      <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Sales over time</h2><div class="seg no-print" role="group">${[['week', 'Weekly'], ['month', 'Monthly']].map(([g, l]) => `<button type="button" data-gran="${g}" aria-pressed="${(state.gran === 'day' ? 'week' : state.gran) === g}">${l}</button>`).join('')}</div></div><div class="chart" id="shop-chart"></div></div>
      <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Statement</h2><span class="no-print" style="display:flex;gap:8px"><button class="btn small" id="st-xlsx">Excel</button><button class="btn small" id="st-csv">CSV</button><button class="btn small" id="st-print">Print</button></span></div>
        ${st.rows.length ? `<div class="table-wrap tall"><table><thead><tr><th>Date</th><th>Type</th><th>Order or reference</th><th>Details</th><th class="num">Effect</th><th class="num">Balance</th></tr></thead><tbody>${st.rows.map(r => `<tr><td>${esc(F.label(r.day))}</td><td>${esc(r.type)}</td><td>${esc(r.ref)}</td><td>${esc(r.description)}</td><td class="num">${r.pending ? '<span class="sub">not counted yet</span>' : esc(fmt(r.effect))}</td><td class="num">${esc(fmt(r.running))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty"><b>No money movements yet</b>Commission appears here when an order completes.</p>'}</div>
      <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Orders that generated commission</h2></div>
        ${charged.length ? `<div class="table-wrap tall"><table><thead><tr><th>Order</th><th>Piece</th><th>Placed</th><th>Completed</th><th class="num">Order value</th><th class="num">Rate</th><th class="num">Commission</th><th>Status</th></tr></thead><tbody>${charged.map(c => { const o = orderOf(c); return `<tr><td>${esc(o?.order_number || 'Before orders')}</td><td>${esc(c.product_name)}</td><td>${esc(o ? F.label(o.day) : '—')}</td><td>${esc(F.label(c.day))}</td><td class="num">${esc(fmt(c.priceCents))}</td><td class="num">${Number(c.rate) * 100}%</td><td class="num">${esc(fmt(c.cents))}</td><td>${esc(statusLabel(c))}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty"><b>No completed orders yet</b></p>'}</div>
      <div class="grid cols-2"><div class="panel"><div class="panel-head"><h2>Payments</h2></div>${s.payments.length ? `<div class="table-wrap tall"><table><thead><tr><th>Date</th><th class="num">Amount</th><th>Method</th><th>Reference</th><th>Status</th></tr></thead><tbody>${s.payments.slice().reverse().map(p => `<tr><td>${esc(F.label(p.day))}</td><td class="num">${esc(fmt(p.cents))}</td><td>${esc(F.METHOD[p.method] || (p.reported_by_seller ? 'Reported by seller' : '—'))}</td><td>${esc(p.reference || '')}${p.note ? `<div class="sub">${esc(p.note)}</div>` : ''}</td><td>${p.received ? 'Received' : `Reported, waiting <button class="btn small" data-receive="${p.id}">Confirm received</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No payments yet.</p>'}</div>
        <div class="panel"><div class="panel-head"><h2>Adjustments</h2></div>${s.adjustments.length ? `<div class="table-wrap"><table><thead><tr><th>When</th><th class="num">Amount</th><th>Reason</th><th>By</th></tr></thead><tbody>${s.adjustments.slice().reverse().map(a => `<tr><td>${esc(new Date(a.created_at).toLocaleString())}</td><td class="num">${esc(fmt(a.cents))}</td><td>${esc(a.reason)}</td><td>${esc(a.created_by || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No adjustments.</p>'}</div></div>`);
    const main = document.getElementById('main'); bindCommon(main);
    const g = state.gran === 'day' ? 'week' : state.gran, ser = F.series(m, g, s.liveDay || s.joinedDay || null, m.today, s.id);
    Ch.bars(document.getElementById('shop-chart'), {labels: ser.map(b => b.label.replace('Week of ', '')), tipLabels: ser.map(b => b.label), series: [{name: 'Sales', color: BLUE, values: ser.map(b => F.egp(b.gmv))}, {name: 'Commission', color: KRAFT, values: ser.map(b => F.egp(b.commission))}], format: v => F.fmt(F.cents(v)), axis: v => F.compact(F.cents(v)), height: 220});
    main.querySelectorAll('[data-gran]').forEach(b => b.onclick = () => { state.gran = b.dataset.gran; profile(id); });
    main.querySelector('#pay').onclick = () => paymentDialog(s);
    main.querySelector('#adj').onclick = () => adjustmentDialog(s);
    main.querySelector('#terms').onclick = () => termsDialog(s);
    main.querySelectorAll('[data-receive]').forEach(b => b.onclick = () => confirmReported(+b.dataset.receive));
    const meta = [{title: 'Shop', value: () => s.name}, {title: 'Seller', value: () => s.owner_name || ''}, {title: 'Email', value: () => s.owner_email || ''}, money(['Commission generated', () => s.earned]), money(['Adjustments', () => s.adjusted]), money(['Payments received', () => s.collected]), money(['Outstanding', () => s.balance]), {title: 'Statement date', value: () => m.today}];
    main.querySelector('#st-xlsx').onclick = () => exportXLSX(`finds-statement-${s.id}`, [{name: 'Summary', columns: meta, rows: [{}]}, {name: 'Statement', columns: statementColumns, rows: st.rows}, {name: 'Orders', columns: [{title: 'Completed', value: 'day'}, {title: 'Piece', value: 'product_name'}, money(['Order value', c => c.priceCents]), {title: 'Rate', value: c => Number(c.rate)}, money(['Commission', c => c.cents]), {title: 'Status', value: statusLabel}], rows: charged}]);
    main.querySelector('#st-csv').onclick = () => exportCSV(`finds-statement-${s.id}`, statementColumns, st.rows);
    main.querySelector('#st-print').onclick = () => window.print();
  }

  // ---------------------------------------------------------------- dialogs
  function formDialog(title, inner, onSubmit, submitLabel) {
    const d = document.createElement('dialog');
    d.innerHTML = `<form class="dlg"><h2>${esc(title)}</h2>${inner}<p class="msg error" hidden></p><div class="dlg-actions"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary">${esc(submitLabel)}</button></div></form>`;
    document.body.appendChild(d);
    const f = d.querySelector('form'), msg = d.querySelector('.msg');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.addEventListener('close', () => d.remove());
    f.onsubmit = async e => {
      e.preventDefault(); msg.hidden = true;
      const b = f.querySelector('.btn.primary'); b.disabled = true;
      try { const done = await onSubmit(f); if (done !== false) d.close(); }
      catch (err) { msg.textContent = errText(err); msg.hidden = false; }
      b.disabled = false;
    };
    d.showModal();
    return f;
  }
  const amountOk = v => /^\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v) > 0;
  function paymentDialog(s) {
    const today = state.model.today;
    formDialog(`Record a payment from ${s.name}`, `<p style="color:var(--ink-2)">Only record money that has actually arrived. This changes the seller’s commission balance, never a buyer’s order.</p>
      <div class="row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><label class="field">Amount received (EGP)<input name="amount" inputmode="decimal" required value="${s.balance > 0 ? F.egp(s.balance).toFixed(2) : ''}"><small>Owed now: ${esc(fmt(s.balance))}</small></label>
      <label class="field">Date received<input name="date" type="date" required max="${today}" value="${today}"></label></div>
      <label class="field">Method<select name="method">${Object.entries(F.METHOD).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
      <label class="field">Transaction reference <small>optional</small><input name="reference" maxlength="200"></label>
      <label class="field">Note <small>optional</small><textarea name="note" maxlength="500"></textarea></label>`, async f => {
      if (!amountOk(f.amount.value)) throw new Error('Enter an amount above 0, with at most 2 decimals.');
      const amount = Number(f.amount.value);
      const over = F.cents(amount) > s.balance;
      if (!await confirmBox({title: `Record ${F.fmt(F.cents(amount))}?`, body: `From ${esc(s.name)}, received ${esc(F.label(f.date.value))} by ${esc(F.METHOD[f.method.value])}.${over ? `<br><b>This is more than the ${esc(fmt(s.balance))} owed.</b> The difference becomes a credit for the shop.` : ''}`, ok: 'Record payment'})) return false;
      const {data, error} = await sb.rpc('admin_record_commission_payment', {p_shop: s.id, p_amount: amount, p_paid_on: f.date.value, p_method: f.method.value, p_reference: f.reference.value.trim() || null, p_note: f.note.value.trim() || null});
      if (error) throw error;
      toast(`Payment recorded. ${s.name} now ${Number(data.balance) > 0 ? 'owes ' + F.fmt(F.cents(data.balance)) : 'owes nothing'}.`);
      await loadSnapshot(true); route();
    }, 'Record payment');
  }
  function adjustmentDialog(s) {
    formDialog(`Adjust ${s.name}’s balance`, `<p style="color:var(--ink-2)">Use this for agreed corrections, like a penalty (adds to what they owe) or a goodwill credit (takes it off). It’s logged with your name and the time.</p>
      <label class="field">Type<select name="kind"><option value="1">Add to what they owe</option><option value="-1">Credit (reduce what they owe)</option></select></label>
      <label class="field">Amount (EGP)<input name="amount" inputmode="decimal" required></label>
      <label class="field">Reason<textarea name="reason" required minlength="3" maxlength="500"></textarea></label>`, async f => {
      if (!amountOk(f.amount.value)) throw new Error('Enter an amount above 0, with at most 2 decimals.');
      const amount = Number(f.amount.value) * Number(f.kind.value);
      if (!await confirmBox({title: 'Save adjustment?', body: `${esc(amount > 0 ? 'Add' : 'Credit')} ${esc(F.fmt(F.cents(Math.abs(amount))))} ${amount > 0 ? 'to' : 'for'} ${esc(s.name)}. Adjustments can’t be edited; to undo one, add the opposite adjustment.`, ok: 'Save adjustment'})) return false;
      const {error} = await sb.rpc('admin_commission_adjustment', {p_shop: s.id, p_amount: amount, p_reason: f.reason.value.trim()});
      if (error) throw error;
      toast('Adjustment saved'); await loadSnapshot(true); route();
    }, 'Save adjustment');
  }
  function termsDialog(s) {
    const local = s.liveAt ? new Date(s.liveAt - new Date(s.liveAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    formDialog(`Commission start for ${s.name}`, `<p style="color:var(--ink-2)">Use the date the shop actually went live. Orders placed in the first ${s.freeDays} days after it are charged 0%. This only affects orders that complete from now on: commissions already recorded aren’t rewritten, and orders that completed while no date was set stay uncharged.</p>
      <label class="field">Went live on<input name="live" type="datetime-local" required value="${esc(local)}"></label>
      <label class="field">Free days<input name="days" type="number" min="0" max="3650" required value="${s.freeDays}"></label>`, async f => {
      const when = new Date(f.live.value);
      if (when > new Date()) throw new Error('The start date can’t be in the future.');
      const {error} = await sb.rpc('finds_set_commission_terms', {p_shop: s.id, p_live_at: when.toISOString(), p_free_days: Number(f.days.value)});
      if (error) throw error;
      toast('Commission start saved'); await loadSnapshot(true); route();
    }, 'Save');
  }
  async function confirmReported(id) {
    const p = state.model.payments.find(x => x.id === id), s = shopById(p?.shop_id);
    if (!p || !await confirmBox({title: 'Confirm this payment arrived?', body: `${esc(F.fmt(p.cents))} reported by ${esc(s?.name || 'the seller')}${p.reference ? ` (reference ${esc(p.reference)})` : ''}. Only confirm after you’ve seen the money arrive.`, ok: 'Confirm received'})) return;
    const {error} = await sb.rpc('finds_payment_received', {p_payment: id});
    if (error) return toast(errText(error), true);
    toast('Payment confirmed'); await loadSnapshot(true); route();
  }

  // ---------------------------------------------------------------- collections
  const paymentColumns = [{title: 'Date received', value: 'day'}, {title: 'Shop', value: p => shopById(p.shop_id)?.name || p.shop_id}, money(['Amount', p => p.cents]), {title: 'Method', value: p => F.METHOD[p.method] || (p.reported_by_seller ? 'Reported by seller' : '')}, {title: 'Reference', value: 'reference'}, {title: 'Note', value: 'note'}, {title: 'Recorded by', value: 'recorded_by'}, {title: 'Status', value: p => p.received ? 'Received' : 'Reported, waiting'}];
  function collections() {
    const m = state.model, k = F.kpis(m, F.period('month', m.today));
    const owing = m.shops.filter(s => s.balance > 0).sort((a, b) => b.balance - a.balance);
    const reported = m.payments.filter(p => p.status === 'Sent');
    const history = m.payments.filter(p => p.received).slice().reverse();
    shell('collections', top('Collections', 'Money sellers pay Finds. Nothing is marked paid until you record it.', updated()) + `
      <div class="stats" style="margin-bottom:16px"><div class="stat"><div class="k">Outstanding</div><div class="v">${esc(fmt(k.outstanding))}</div><div class="d">${owing.length} shop${owing.length === 1 ? '' : 's'}</div></div><div class="stat"><div class="k">Overdue</div><div class="v">${esc(fmt(owing.filter(s => s.overdue).reduce((t, s) => t + s.balance, 0)))}</div><div class="d">Unpaid for more than ${F.OVERDUE_DAYS} days</div></div><div class="stat"><div class="k">Collected this month</div><div class="v">${esc(fmt(k.period.collected))}</div></div><div class="stat"><div class="k">Collected all time</div><div class="v">${esc(fmt(k.collectedAll))}</div></div></div>
      ${reported.length ? `<div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Reported by sellers, waiting for you</h2><p>Confirm once you’ve seen the money arrive</p></div><div class="table-wrap"><table><thead><tr><th>Shop</th><th class="num">Amount</th><th>Reference</th><th>Reported</th><th></th></tr></thead><tbody>${reported.map(p => `<tr><td>${esc(shopById(p.shop_id)?.name || p.shop_id)}</td><td class="num">${esc(fmt(p.cents))}</td><td>${esc(p.reference || '—')}</td><td>${esc(new Date(p.sent_at).toLocaleString())}</td><td class="num"><button class="btn small primary" data-receive="${p.id}">Confirm received</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Who owes Finds</h2><p>Overdue means the oldest unpaid commission is over ${F.OVERDUE_DAYS} days old. This is a working rule until the seller agreement sets a deadline.</p></div>
        ${owing.length ? `<div class="table-wrap"><table><thead><tr><th>Shop</th><th class="num">Outstanding</th><th class="num">Orders</th><th>Oldest unpaid</th><th>Last payment</th><th></th></tr></thead><tbody>${owing.map(s => `<tr class="clickable" data-shop="${esc(s.id)}"><td><b>${esc(s.name)}</b><div class="sub">${esc(s.owner_phone || s.owner_email || '')}</div></td><td class="num"><b>${esc(fmt(s.balance))}</b></td><td class="num">${s.unpaidCount}</td><td>${s.oldestUnpaid ? `${esc(F.label(s.oldestUnpaid))} ${s.overdue ? `<span class="badge overdue">${s.overdueDays} days</span>` : `<span class="sub">${s.overdueDays} days</span>`}` : '—'}</td><td>${esc(s.lastPayment ? F.label(s.lastPayment) : 'Never')}</td><td class="num"><button class="btn small primary" data-pay="${esc(s.id)}">Record payment</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty"><b>Nobody owes Finds anything</b>Balances appear here when completed orders carry commission.</p>'}</div>
      <div class="panel"><div class="panel-head"><h2>Payment history</h2><span style="display:flex;gap:8px"><button class="btn small" id="p-csv">CSV</button><button class="btn small" id="p-xlsx">Excel</button></span></div>
        ${history.length ? `<div class="table-wrap"><table><thead><tr><th>Received</th><th>Shop</th><th class="num">Amount</th><th>Method</th><th>Reference</th><th>Recorded by</th></tr></thead><tbody>${history.map(p => `<tr><td>${esc(F.label(p.day))}</td><td>${esc(shopById(p.shop_id)?.name || p.shop_id)}</td><td class="num">${esc(fmt(p.cents))}</td><td>${esc(F.METHOD[p.method] || 'Reported by seller')}</td><td>${esc(p.reference || '')}${p.note ? `<div class="sub">${esc(p.note)}</div>` : ''}</td><td>${esc(p.recorded_by || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No payments recorded yet.</p>'}</div>`);
    const main = document.getElementById('main'); bindCommon(main);
    main.querySelectorAll('[data-pay]').forEach(b => b.onclick = e => { e.stopPropagation(); paymentDialog(shopById(b.dataset.pay)); });
    main.querySelectorAll('[data-receive]').forEach(b => b.onclick = () => confirmReported(+b.dataset.receive));
    main.querySelector('#p-csv').onclick = () => exportCSV('finds-payments', paymentColumns, m.payments);
    main.querySelector('#p-xlsx').onclick = () => exportXLSX('finds-payments', [{name: 'Payments', columns: paymentColumns, rows: m.payments}]);
  }

  // ---------------------------------------------------------------- analytics
  function analytics() {
    const m = state.model, p = per(), g = state.gran;
    const cur = F.series(m, g, p.from, p.to), prev = p.from ? F.series(m, g, p.prevFrom, p.prevTo) : [];
    const labels = cur.map(b => b.label.replace('Week of ', '')), tipLabels = cur.map(b => b.label);
    const t = F.totals(m, p.from, p.to);
    shell('analytics', top('Analytics', `Actual recorded figures for ${esc(p.label.toLowerCase())}, in EGP.`, periodPicker() + updated()) + `
      <div class="toolbar"><div class="seg" role="group" aria-label="Group by">${[['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']].map(([k, l]) => `<button type="button" data-g="${k}" aria-pressed="${g === k}">${l}</button>`).join('')}</div>
        <span style="color:var(--ink-3);font-size:13px">Commission ${esc(fmt(t.commission))}, sales ${esc(fmt(t.gmv))}, ${t.completed} completed orders, effective rate ${t.gmv ? (t.commission / t.gmv * 100).toFixed(1) + '%' : '—'}</span></div>
      <div class="grid cols-2">
        <div class="panel"><div class="panel-head"><h2>Commission earned</h2><p>${p.from ? 'Dashed: the same length of time before' : ''}</p></div><div class="chart" id="c1"></div><div id="l1"></div></div>
        <div class="panel"><div class="panel-head"><h2>Marketplace sales</h2><p>Completed orders</p></div><div class="chart" id="c2"></div></div>
        <div class="panel"><div class="panel-head"><h2>Completed orders</h2></div><div class="chart" id="c3"></div></div>
        <div class="panel"><div class="panel-head"><h2>Average order value</h2></div><div class="chart" id="c4"></div></div>
        <div class="panel" style="grid-column:1/-1"><div class="panel-head"><h2>Commission against sales</h2><p>Free-period orders and shops without a start date bring the effective rate below 10%</p></div><div class="chart" id="c5"></div><div id="l5"></div></div>
      </div>
      <h2 style="margin:26px 0 12px">Seller performance, ${esc(p.label.toLowerCase())}</h2>
      <div class="grid cols-2"><div class="panel"><div class="panel-head"><h3>Top shops by sales</h3></div><div id="h1"></div></div><div class="panel"><div class="panel-head"><h3>Top shops by commission</h3></div><div id="h2"></div></div><div class="panel"><div class="panel-head"><h3>Most orders</h3></div><div id="h3"></div></div><div class="panel"><div class="panel-head"><h3>Highest outstanding balances</h3><p>Right now</p></div><div id="h4"></div></div></div>`);
    const main = document.getElementById('main'); bindCommon(main);
    main.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { state.gran = b.dataset.g; analytics(); });
    const money = v => F.fmt(F.cents(v)), axis = v => F.compact(F.cents(v));
    const s1 = [{name: 'Commission', color: BLUE, values: cur.map(b => F.egp(b.commission))}];
    if (p.from) s1.push({name: 'Previous period', color: LIGHT, dashed: true, fill: false, values: cur.map((_, i) => F.egp(prev[i]?.commission || 0))});
    Ch.line(main.querySelector('#c1'), {labels, tipLabels, series: s1, format: money, axis}); main.querySelector('#l1').innerHTML = Ch.legend(s1);
    Ch.bars(main.querySelector('#c2'), {labels, tipLabels, series: [{name: 'Sales', color: BLUE, values: cur.map(b => F.egp(b.gmv))}], format: money, axis, extra: i => prev[i] ? `<div>Before: ${esc(F.fmt(prev[i].gmv))}</div>` : ''});
    Ch.bars(main.querySelector('#c3'), {labels, tipLabels, series: [{name: 'Completed orders', color: '#4F7F9F', values: cur.map(b => b.completed)}], format: v => String(v), axis: v => Number.isInteger(v) ? String(v) : ''});
    Ch.line(main.querySelector('#c4'), {labels, tipLabels, series: [{name: 'Average order value', color: OK, values: cur.map(b => F.egp(b.aov))}], format: money, axis});
    const s5 = [{name: 'Sales', color: LIGHT, values: cur.map(b => F.egp(b.gmv))}, {name: 'Commission', color: KRAFT, values: cur.map(b => F.egp(b.commission))}];
    Ch.bars(main.querySelector('#c5'), {labels, tipLabels, series: s5, format: money, axis, height: 260, extra: i => `<div>Effective rate: ${cur[i].gmv ? (cur[i].commission / cur[i].gmv * 100).toFixed(1) + '%' : '—'}</div>`}); main.querySelector('#l5').innerHTML = Ch.legend(s5);
    const open = r => { location.hash = '#/shop/' + encodeURIComponent(r.id); };
    const rank = (metric, el, f) => Ch.hbars(main.querySelector(el), F.leaderboard(m, p, metric).map(r => ({label: r.shop.name, value: r[metric], id: r.shop.id})), {format: f, onClick: open});
    rank('sales', '#h1', fmt); rank('commission', '#h2', fmt); rank('orders', '#h3', v => `${v} order${v === 1 ? '' : 's'}`); rank('outstanding', '#h4', fmt);
  }

  // ---------------------------------------------------------------- forecast
  function forecast() {
    const m = state.model, f = F.forecast(m), soon = m.shops.filter(s => s.phase === 'free').sort((a, b) => a.daysLeft - b.daysLeft);
    const scen = (title, x, sub) => `<div class="panel"><div class="panel-head"><h3>${esc(title)}</h3><span class="badge estimate">Estimate</span></div><div class="scenarios"><div class="scenario"><div class="k">Conservative</div><div class="v">${esc(fmt(x.conservative))}</div></div><div class="scenario expected"><div class="k">Expected</div><div class="v">${esc(fmt(x.expected))}</div><div class="d">${esc(fmt(x.active))} from shops paying now${x.unlocking ? `, ${esc(fmt(x.unlocking))} from shops whose free period ends` : ''}</div></div><div class="scenario"><div class="k">Best case</div><div class="v">${esc(fmt(x.best))}</div></div></div>${sub ? `<p style="margin-top:10px;color:var(--ink-3);font-size:13px">${sub}</p>` : ''}</div>`;
    shell('forecast', top('Forecast', 'Estimates, not promises. Actual figures are on the Dashboard and in Analytics.', updated()) + `
      <p class="estimate-note"><span class="badge estimate">Estimate</span><span>Everything marked Estimate is a projection from past sales. Commission only becomes real when orders complete, and it isn’t income until the seller pays it.</span></p>
      ${f.enough ? `<div class="grid" style="margin-top:16px">${scen('Commission, next 7 days', f.next7)}${scen('Commission, next 30 days', f.next30, 'Also the expected monthly commission income at the current pace.')}${scen('Commission, next 90 days', f.next90)}
        <div class="grid cols-3"><div class="stat"><div class="k">Monthly marketplace sales <span class="badge estimate">Estimate</span></div><div class="v">${esc(fmt(f.monthlySales.expected))}</div><div class="d">Range ${esc(fmt(f.monthlySales.conservative))} to ${esc(fmt(f.monthlySales.best))}</div></div>
        <div class="stat"><div class="k">From shops paying now <span class="badge estimate">Estimate</span></div><div class="v">${esc(fmt(f.fromActiveSellers))}</div><div class="d">Per 30 days</div></div>
        <div class="stat"><div class="k">Sales growth <span class="badge actual">Actual</span></div><div class="v">${esc(F.pct(f.growth))}</div><div class="d">Last 30 days ${esc(fmt(f.last30))} against ${esc(fmt(f.prev30))}</div></div></div></div>` :
      `<div class="panel" style="margin-top:16px"><div class="empty" style="text-align:left"><b>Not enough history to forecast yet</b>${esc(f.reason)} Rather than guess, the forecast stays empty until there’s real data to base it on.</div></div>`}
      <div class="grid cols-2" style="margin-top:16px">
        <div class="panel"><div class="panel-head"><h2>Free periods ending</h2><span class="badge actual">Actual dates</span></div>${soon.length ? `<div class="table-wrap"><table><thead><tr><th>Shop</th><th>Ends</th><th class="num">Days left</th><th class="num">Extra commission a month <span class="badge estimate">Estimate</span></th></tr></thead><tbody>${soon.map(s => { const x = f.enough ? f.soon.find(y => y.shop.id === s.id) : null; return `<tr class="clickable" data-shop="${esc(s.id)}"><td>${esc(s.name)}</td><td class="date">${esc(F.label(s.freeEndDay))}</td><td class="num">${s.daysLeft}</td><td class="num">${x ? esc(fmt(x.monthly)) : '—'}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">No shops are in their free period.</p>'}</div>
        <div class="panel"><div class="panel-head"><h2>Assumptions</h2></div><ul class="assumptions">${f.assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul>${f.enough ? `<p style="margin-top:10px;font-size:13px;color:var(--ink-3)">Based on the last ${f.window} days: ${f.recentCount} completed orders.</p>` : ''}</div></div>`);
    bindCommon(document.getElementById('main'));
  }

  // ---------------------------------------------------------------- sellers
  function sellers() {
    const m = state.model, p = per();
    const rows = m.shops.filter(s => s.status === 'live' || s.orderCount).map(s => {
      const done = s.orders.filter(o => o.status === 'completed' && o.completedDay && (!p.from || (o.completedDay >= p.from && o.completedDay <= p.to)));
      const sales = done.reduce((t, o) => t + o.cents, 0);
      const l30 = F.totals({...m, orders: s.orders, commissions: s.commissions, payments: s.payments}, F.addDays(m.today, -29), m.today).gmv;
      const p30 = F.totals({...m, orders: s.orders, commissions: s.commissions, payments: s.payments}, F.addDays(m.today, -59), F.addDays(m.today, -30)).gmv;
      return {s, sales, orders: done.length, commission: s.commissions.filter(c => c.standing && (!p.from || (c.day >= p.from && c.day <= p.to))).reduce((t, c) => t + c.cents, 0), aov: done.length ? Math.round(sales / done.length) : 0, growth: p30 ? (l30 - p30) / p30 : null};
    }).sort((a, b) => b.sales - a.sales || b.orders - a.orders);
    const fresh = F.newSellers(m, 60), cal = F.calendar(m, 62);
    const month0 = F.monthStart(m.today);
    const cols = [{title: 'Rank', value: (r) => rows.indexOf(r) + 1}, {title: 'Shop', value: r => r.s.name}, money(['Sales', r => r.sales]), {title: 'Completed orders', value: 'orders'}, money(['Commission', r => r.commission]), money(['Average order', r => r.aov]), {title: 'Cancel or return rate (90 days)', value: r => r.s.cancelRate == null ? '' : Math.round(r.s.cancelRate * 100) + '%'}, {title: 'Growth (30 days)', value: r => r.growth == null ? '' : F.pct(r.growth)}, {title: 'Last order', value: r => r.s.lastOrder || ''}];
    shell('sellers', top('Sellers', `Leaderboard for ${esc(p.label.toLowerCase())}, new seller progress, and upcoming commission start dates.`, periodPicker() + updated()) + `
      <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Leaderboard</h2><span style="display:flex;gap:8px"><button class="btn small" id="lb-xlsx">Excel</button></span></div>
        ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Shop</th><th class="num">Sales</th><th class="num">Orders</th><th class="num">Commission</th><th class="num">Avg order</th><th class="num">Cancelled or returned</th><th class="num">Growth, 30 days</th><th>Last order</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="clickable" data-shop="${esc(r.s.id)}"><td>${i + 1}</td><td><b>${esc(r.s.name)}</b> ${phaseBadge(r.s)}</td><td class="num">${esc(fmt(r.sales))}</td><td class="num">${r.orders}</td><td class="num">${esc(fmt(r.commission))}</td><td class="num">${esc(fmt(r.aov))}</td><td class="num">${r.s.cancelRate == null ? '—' : Math.round(r.s.cancelRate * 100) + '%'}</td><td class="num">${r.growth == null ? '—' : delta(r.growth)}</td><td>${esc(r.s.lastOrder ? F.label(r.s.lastOrder) : '—')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No live shops yet.</p>'}</div>
      <div class="grid cols-2">
        <div class="panel"><div class="panel-head"><h2>New sellers</h2><p>Live in the last 60 days</p></div>${fresh.length ? `<div class="table-wrap"><table><thead><tr><th>Shop</th><th class="num">Days live</th><th class="num">Orders</th><th class="num">Sales</th><th class="num">Orders a week</th></tr></thead><tbody>${fresh.map(n => `<tr class="clickable" data-shop="${esc(n.shop.id)}"><td>${esc(n.shop.name)}</td><td class="num">${n.age}</td><td class="num">${n.orders}</td><td class="num">${esc(fmt(n.sales))}</td><td class="num">${n.perWeek.toFixed(1)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No shops went live in the last 60 days.</p>'}</div>
        <div class="panel"><div class="panel-head"><h2>Commission start calendar</h2><p>The day each free period ends</p></div>${[month0, F.addDays(F.monthStart(F.addDays(month0, 32)), 0)].map(ms => calendarMonth(ms, cal, m.today)).join('')}</div></div>`);
    const main = document.getElementById('main'); bindCommon(main);
    main.querySelector('#lb-xlsx').onclick = () => exportXLSX('finds-leaderboard', [{name: 'Leaderboard', columns: cols, rows}]);
    main.querySelectorAll('[data-ev]').forEach(b => b.onclick = () => { location.hash = '#/shop/' + encodeURIComponent(b.dataset.ev); });
  }
  function calendarMonth(ms, events, today) {
    const first = new Date(ms + 'T00:00:00Z'), lead = (first.getUTCDay() + 1) % 7;
    const end = F.addDays(F.monthStart(F.addDays(ms, 32)), -1), days = F.diffDays(ms, end) + 1;
    const cells = [...Array(lead).fill(null), ...Array.from({length: days}, (_, i) => F.addDays(ms, i))];
    return `<h3 style="margin:6px 0 8px">${esc(F.monthLabel(ms))}</h3><div class="cal">${['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(d => `<div class="dow">${d}</div>`).join('')}${cells.map(k => k ? `<div class="day${k === today ? ' today' : ''}"><span class="n">${+k.slice(8)}</span>${events.filter(e => e.day === k).map(e => `<button type="button" class="ev" data-ev="${esc(e.shop.id)}" title="${esc(e.shop.name)}: commission starts">${esc(e.shop.name)}</button>`).join('')}</div>` : '<div class="day out"></div>').join('')}</div>`;
  }

  // ---------------------------------------------------------------- reports
  function reports() {
    const m = state.model, ledger = F.ledger(m), months = F.monthly(m);
    const q = state.ledgerQ.toLowerCase();
    const rows = ledger.filter(r => (!state.ledgerType || r.type === state.ledgerType) && (!state.ledgerShop || r.shopId === state.ledgerShop) && (!q || [r.shop, r.ref, r.description, r.type].some(x => String(x || '').toLowerCase().includes(q))));
    const ledgerCols = [{title: 'Date', value: 'day'}, {title: 'Type', value: 'type'}, {title: 'Shop', value: 'shop'}, {title: 'Order or reference', value: 'ref'}, {title: 'Details', value: 'description'}, money(['Effect on balance', r => r.pending ? 0 : r.effect]), {title: 'Counted', value: r => r.pending ? 'No, waiting for confirmation' : 'Yes'}];
    const monthCols = [{title: 'Month', value: 'label'}, {title: 'Completed orders', value: 'completed'}, money(['Marketplace sales', r => r.gmv]), money(['Commission earned', r => r.commission]), money(['Collected', r => r.collected]), money(['Adjustments', r => r.adjustments]), {title: 'Orders placed', value: 'placed'}, {title: 'Cancelled or returned', value: 'cancelled'}, {title: 'New shops', value: 'newShops'}];
    const orderCols = [{title: 'Order', value: 'order_number'}, {title: 'Shop', value: o => shopById(o.shop_id)?.name || o.shop_id}, {title: 'Piece', value: 'product_name'}, money(['Value', o => o.cents]), {title: 'Status', value: 'status'}, {title: 'Placed', value: 'day'}, {title: 'Completed', value: 'completedDay'}, {title: 'Cancel reason', value: 'cancel_reason'}];
    const types = [...new Set(ledger.map(r => r.type))];
    shell('reports', top('Reports', 'Exports and the full money ledger. Files go to your Downloads folder.', updated()) + `
      <div class="grid cols-3" style="margin-bottom:16px">
        ${[['all', 'Full workbook', 'Shops, ledger, monthly summary, payments and orders in one Excel file'], ['shops', 'Shop summary', 'Every shop’s commission position'], ['ledger', 'Ledger', 'Every commission, reversal, payment and adjustment'], ['months', 'Monthly summary', 'Orders, sales, commission and collections per month'], ['payments', 'Payments', 'Every payment received or reported'], ['orders', 'Orders', 'Every order with its status']].map(([k, t, d]) => `<div class="panel"><h3>${esc(t)}</h3><p style="color:var(--ink-3);font-size:13px;margin:4px 0 12px">${esc(d)}</p><span style="display:flex;gap:8px"><button class="btn small primary" data-x="${k}" data-f="xlsx">Excel</button>${k === 'all' ? '' : `<button class="btn small" data-x="${k}" data-f="csv">CSV</button>`}</span></div>`).join('')}
      </div>
      <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Monthly summary</h2></div>${months.length ? `<div class="table-wrap"><table><thead><tr><th>Month</th><th class="num">Completed</th><th class="num">Sales</th><th class="num">Commission</th><th class="num">Collected</th><th class="num">Adjustments</th><th class="num">Placed</th><th class="num">Cancelled or returned</th><th class="num">New shops</th></tr></thead><tbody>${months.map(r => `<tr><td>${esc(r.label)}</td><td class="num">${r.completed}</td><td class="num">${esc(fmt(r.gmv))}</td><td class="num">${esc(fmt(r.commission))}</td><td class="num">${esc(fmt(r.collected))}</td><td class="num">${esc(fmt(r.adjustments))}</td><td class="num">${r.placed}</td><td class="num">${r.cancelled}</td><td class="num">${r.newShops}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Nothing yet.</p>'}</div>
      <div class="panel"><div class="panel-head"><h2>Ledger</h2><p>${rows.length} of ${ledger.length} entries</p></div>
        <div class="toolbar"><input class="search" id="lq" type="search" placeholder="Search shop, order, reference or details" value="${esc(state.ledgerQ)}" aria-label="Search ledger">
          <select class="sort" id="lt" aria-label="Type"><option value="">All types</option>${types.map(t => `<option${state.ledgerType === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
          <select class="sort" id="ls" aria-label="Shop"><option value="">All shops</option>${m.shops.map(s => `<option value="${esc(s.id)}"${state.ledgerShop === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
        ${rows.length ? `<div class="table-wrap tall"><table><thead><tr><th>Date</th><th>Type</th><th>Shop</th><th>Order or reference</th><th>Details</th><th class="num">Effect on balance</th></tr></thead><tbody>${rows.slice(0, 500).map(r => `<tr class="clickable" data-shop="${esc(r.shopId)}"><td>${esc(F.label(r.day))}</td><td>${esc(r.type)}</td><td>${esc(r.shop)}</td><td>${esc(r.ref)}</td><td>${esc(r.description)}</td><td class="num">${r.pending ? '<span class="sub">waiting</span>' : esc(fmt(r.effect))}</td></tr>`).join('')}</tbody></table></div>${rows.length > 500 ? '<p class="sub" style="margin-top:8px">Showing the latest 500. Export to see everything.</p>' : ''}` : '<p class="empty"><b>No entries</b>Commission entries appear when orders complete.</p>'}</div>`);
    const main = document.getElementById('main'); bindCommon(main);
    const lq = main.querySelector('#lq');
    lq.oninput = () => { state.ledgerQ = lq.value; const pos = lq.selectionStart; reports(); const n = document.getElementById('lq'); n.focus(); n.setSelectionRange(pos, pos); };
    main.querySelector('#lt').onchange = e => { state.ledgerType = e.target.value; reports(); };
    main.querySelector('#ls').onchange = e => { state.ledgerShop = e.target.value; reports(); };
    const sheets = {shops: {name: 'Shops', columns: shopColumns, rows: m.shops}, ledger: {name: 'Ledger', columns: ledgerCols, rows: ledger}, months: {name: 'Monthly summary', columns: monthCols, rows: months}, payments: {name: 'Payments', columns: paymentColumns, rows: m.payments}, orders: {name: 'Orders', columns: orderCols, rows: m.orders}};
    main.querySelectorAll('[data-x]').forEach(b => b.onclick = () => {
      const k = b.dataset.x;
      if (k === 'all') return exportXLSX('finds-financial-report', Object.values(sheets));
      if (b.dataset.f === 'csv') exportCSV('finds-' + k, sheets[k].columns, sheets[k].rows); else exportXLSX('finds-' + k, [sheets[k]]);
    });
  }

  // ---------------------------------------------------------------- add seller / links / import
  function addSeller(result = null) {
    shell('add-seller', top('Add seller', 'Creates the seller’s login and a hidden draft shop, then gives you a link to send them.') + `
      <div class="grid split"><div class="panel"><form class="form" id="invite">
        <label class="field">Seller’s email<input name="email" type="email" required></label>
        <label class="field">Shop name<input name="shopName" required maxlength="120"></label>
        <label class="field">Instagram <small>optional: @handle or profile link, shown at the bottom of their shop page</small><input name="instagram"></label>
        <div class="field"><span>Delivery times</span><div id="rows" class="grid" style="gap:8px"></div><button type="button" class="link-btn" id="addrow" style="justify-self:start">Add a city</button></div>
        <label class="field">Other cities: days <small>a number or a range such as 3-5</small><input name="other" required pattern="\\d+(\\s*-\\s*\\d+)?"></label>
        <button class="btn primary" style="justify-self:start">Create invite link</button><div id="inv-msg"></div></form></div>
        <div class="panel"><h2>What happens next</h2><ol style="padding-left:18px;color:var(--ink-2);display:grid;gap:8px;margin:12px 0 0"><li>You send the link yourself, on Instagram or WhatsApp.</li><li>The seller opens it, chooses a password and lands in their seller dashboard.</li><li>Their shop stays a hidden draft until you set it live. Their 14 free days start then.</li></ol><p style="color:var(--ink-3);font-size:13px;margin-top:12px">Each link works once and expires if it isn’t used soon. Make a new one from Seller links.</p></div></div>`);
    const main = document.getElementById('main'), f = main.querySelector('#invite'), rows = main.querySelector('#rows');
    const addRow = (city = 'Alexandria') => { const d = document.createElement('div'); d.className = 'delivery-row'; d.innerHTML = `<select aria-label="City">${CITIES.map(c => `<option${c === city ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select><input aria-label="Days" placeholder="1-2" pattern="\\d+(\\s*-\\s*\\d+)?"><button type="button" class="btn small">Remove</button>`; d.querySelector('button').onclick = () => d.remove(); rows.appendChild(d); };
    addRow(); main.querySelector('#addrow').onclick = () => addRow('Cairo');
    const say = (html, cls) => { main.querySelector('#inv-msg').innerHTML = html ? `<div class="msg ${cls}">${html}</div>` : ''; };
    if (result) say(result.html, 'ok');
    bindCopy(main);
    f.onsubmit = async e => {
      e.preventDefault();
      const email = f.email.value.trim().toLowerCase(), name = f.shopName.value.trim(), other = f.other.value.trim();
      const raw = f.instagram.value.trim(), m2 = raw.match(/instagram\.com\/([^/?#\s]+)/i), handle = (m2 ? m2[1] : raw).replace(/^@/, '');
      if (handle && !/^[A-Za-z0-9._]{1,30}$/.test(handle)) return say('Instagram handle can only use letters, numbers, dots and underscores (up to 30).', 'error');
      const deliveries = [...rows.querySelectorAll('.delivery-row')].map(r => ({city: r.querySelector('select').value, days: r.querySelector('input').value.trim()})).filter(d => d.days);
      if (!await confirmBox({title: 'Create seller invite?', body: `Create a seller login for ${esc(email)} and a draft shop called “${esc(name)}”?`, ok: 'Create invite'})) return;
      const b = f.querySelector('.btn.primary'); b.disabled = true; say('Creating the invite…', 'info');
      const before = new Set((state.model?.shops || []).map(s => s.id));
      const {data, error} = await sb.functions.invoke('invite-seller', {body: {email, shopName: name, deliveryTimes: deliveries, otherCitiesDays: other, sendEmail: false}});
      if (error || data?.error) { b.disabled = false; return say(esc(await fnError(error, data)), 'error'); }
      let note = '';
      await loadSnapshot(true);
      if (handle) {
        const fresh = (state.model?.shops || []).filter(s => !before.has(s.id) && s.name === name);
        const {error: e2} = fresh.length === 1 ? await sb.rpc('seller_save_shop', {p_shop: fresh[0].id, p: {name, description: '', instagram: handle, payment_note: '', delivery_times: deliveries, other_cities_days: other}}) : {error: {message: 'the new shop wasn’t found'}};
        note = e2 ? `<br>The Instagram handle wasn’t saved (${esc(errText(e2))}). Add it from the shop’s page on the website.` : `<br>Instagram @${esc(handle)} is on their shop page.`;
        if (!e2) await loadSnapshot(true);
      }
      addSeller({html: `Invite ready for ${esc(email)}. Copy the link and send it to them.${note}${copyRow(data.inviteLink)}`});
    };
  }
  const copyRow = link => `<div class="copy-row" style="margin-top:10px"><input readonly value="${esc(link)}" aria-label="Invite link"><button type="button" class="btn small" data-copy>Copy link</button></div>`;
  function bindCopy(main) {
    main.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
      const input = b.parentElement.querySelector('input');
      try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
      b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy link'; }, 1600);
    });
  }
  function sellerLinks(result = '') {
    const shops = (state.model?.shops || []).filter(s => s.owner_id);
    shell('seller-links', top('Seller links', 'A fresh sign-in link for a seller who lost theirs, or whose link expired. Their older links stop working.') + `
      <div class="panel"><form class="form" id="regen"><label class="field">Seller’s shop<select name="shop" required><option value="">Choose a shop</option>${shops.map(s => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.owner_email || s.id)})</option>`).join('')}</select></label><button class="btn primary" style="justify-self:start">Make a new link</button><div id="rg-msg">${result}</div></form></div>`);
    const main = document.getElementById('main'), f = main.querySelector('#regen');
    bindCopy(main);
    f.onsubmit = async e => {
      e.preventDefault();
      const b = f.querySelector('.btn'); b.disabled = true;
      const {data, error} = await sb.functions.invoke('invite-seller', {body: {action: 'regenerate', shopId: f.shop.value}});
      if (error || data?.error) { b.disabled = false; main.querySelector('#rg-msg').innerHTML = `<div class="msg error">${esc(await fnError(error, data))}</div>`; return; }
      sellerLinks(`<div class="msg ok">New link ready. Copy it and send it to the seller.${copyRow(data.inviteLink)}</div>`);
    };
  }
  function importPage(log = '') {
    const shops = state.model?.shops || [];
    shell('import', top('Import pieces', 'Imported pieces go live in the shop straight away. A shop that is still a draft stays hidden until you set it live.') + `
      <div class="panel"><form class="form" id="imp" style="max-width:720px">
        <label class="field">JSON file<span class="copy-row"><input name="file" required placeholder="Choose the shop’s JSON file" value="${esc(state.importFile)}"><button type="button" class="btn small" id="pick">Choose…</button></span></label>
        <label class="field">Shop<select name="shop" required><option value="">Choose a shop</option>${shops.map(s => `<option value="${esc(s.id)}"${state.importShop === s.id ? ' selected' : ''}>${esc(s.name)} (${esc(s.id)}, ${esc(s.status)})</option>`).join('')}</select></label>
        <label><input type="checkbox" name="dry" checked> Check only: upload and save nothing</label>
        <label><input type="checkbox" name="sold"> Include posts that look sold</label>
        <span style="display:flex;gap:10px"><button class="btn primary" id="go">Check file</button><button type="button" class="btn" id="reports">Open reports folder</button></span>
        ${log ? `<div class="log" id="log">${esc(log)}</div>` : ''}</form></div>`);
    const main = document.getElementById('main'), f = main.querySelector('#imp');
    f.dry.onchange = () => { main.querySelector('#go').textContent = f.dry.checked ? 'Check file' : 'Import pieces'; };
    f.file.oninput = () => { state.importFile = f.file.value; };
    f.shop.onchange = () => { state.importShop = f.shop.value; };
    main.querySelector('#pick').onclick = async () => {
      const r = await api('/api/pick-file');
      if (r.path) { state.importFile = r.path; f.file.value = r.path; }
      if (r.shop && shops.some(s => s.id === r.shop)) { state.importShop = r.shop; f.shop.value = r.shop; }
      else if (r.shop) toast(`The file names shop “${r.shop}”, which doesn’t exist yet. Invite the seller first, or choose a shop.`, true);
    };
    main.querySelector('#reports').onclick = () => api('/api/open-reports');
    f.onsubmit = async e => {
      e.preventDefault();
      const dry = f.dry.checked;
      if (!dry && !await confirmBox({title: 'Import pieces?', body: `Upload the photos and add the pieces to ${esc(f.shop.selectedOptions[0].textContent)}? They go live straight away.`, ok: 'Import'})) return;
      const b = main.querySelector('#go'); b.disabled = true; b.textContent = dry ? 'Checking…' : 'Importing…';
      const {data: {session}} = await sb.auth.getSession();
      const r = await api('/api/import', {accessToken: session?.access_token, file: f.file.value.trim(), shop: f.shop.value, dryRun: dry, includeSold: f.sold.checked});
      state.importFile = f.file.value.trim(); state.importShop = f.shop.value;
      importPage(r.error ? r.error : (r.log || '') + (r.code === 0 ? '\nDone.' : '\nFinished with problems. See the report.'));
      const nf = document.querySelector('#imp'); nf.dry.checked = dry; nf.sold.checked = f.sold.checked; nf.dry.onchange();
    };
  }

  // ---------------------------------------------------------------- admins and account
  async function admins(result = '') {
    shell('admins', top('Admin accounts', state.me.is_owner ? 'You’re the owner: you can invite and remove admins.' : 'Only the Finds owner can invite or remove admins.') + '<p class="boot">Loading admins…</p>');
    const {data, error} = await sb.rpc('admin_list_admins');
    const list = data || [];
    shell('admins', top('Admin accounts', state.me.is_owner ? 'You’re the owner: you can invite and remove admins.' : 'Only the Finds owner can invite or remove admins.') + `
      ${error ? `<p class="msg error">${esc(errText(error))}</p>` : ''}
      <div class="grid split"><div class="panel"><div class="panel-head"><h2>Admins</h2><p>The same login works in this app and on the website’s admin dashboard</p></div>
        <div class="table-wrap"><table><thead><tr><th>Admin</th><th>Role</th><th>Added</th><th>Last sign-in</th><th></th></tr></thead><tbody>${list.map(a => `<tr><td><b>${esc(a.full_name || a.email)}</b><div class="sub">${esc(a.email)}</div></td><td>${a.is_owner ? 'Owner' : 'Admin'}</td><td>${esc(new Date(a.created_at).toLocaleDateString())}</td><td>${a.last_sign_in_at ? esc(new Date(a.last_sign_in_at).toLocaleString()) : '<span class="badge owes">Invited, not signed in yet</span>'}</td><td class="num">${state.me.is_owner && !a.is_owner ? `<button class="btn small" data-admin-link="${esc(a.id)}" data-email="${esc(a.email)}">New password link</button> <button class="btn small danger" data-revoke="${esc(a.id)}" data-email="${esc(a.email)}">Remove access</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="panel">${state.me.is_owner ? `<h2>Invite an admin</h2><p style="color:var(--ink-2);margin:6px 0 14px">They get a link to choose their password. Admins can see all orders, buyers’ details and money, so only invite people you trust. The email must not already have a Finds account.</p>
          <form class="form" id="inv-admin"><label class="field">Email<input name="email" type="email" required></label><label class="field">Name <small>optional</small><input name="name" maxlength="120"></label><button class="btn primary" style="justify-self:start">Create admin invite</button><div id="ia-msg">${result}</div></form>` : '<h2>Inviting admins</h2><p style="color:var(--ink-2);margin-top:6px">Ask the Finds owner. Admin accounts can’t be created by signing up, on the website or here.</p>'}</div></div>`);
    const main = document.getElementById('main');
    bindCopy(main);
    main.querySelectorAll('[data-revoke]').forEach(b => b.onclick = async () => {
      if (!await confirmBox({title: 'Remove admin access?', body: `${esc(b.dataset.email)} loses admin access straight away, in this app and on the website. Their account becomes an ordinary buyer account.`, ok: 'Remove access', danger: true})) return;
      const {error: e2} = await sb.rpc('owner_revoke_admin', {p_user: b.dataset.revoke});
      if (e2) return toast(errText(e2), true);
      toast('Admin access removed'); admins();
    });
    main.querySelectorAll('[data-admin-link]').forEach(b => b.onclick = async () => {
      if (!await confirmBox({title: 'Make a new password link?', body: `Use this when ${esc(b.dataset.email)} lost their link or it says it has expired. The new link lets them choose a password.`, ok: 'Make link'})) return;
      b.disabled = true;
      const {data: d2, error: e2} = await sb.functions.invoke('invite-seller', {body: {action: 'admin-link', userId: b.dataset.adminLink}});
      if (e2 || d2?.error) { b.disabled = false; return toast(await fnError(e2, d2), true); }
      admins(`<div class="msg ok">New password link for ${esc(b.dataset.email)}. Send it to them. It opens the Finds website, where they choose a password; then they can sign in here and on the website.${copyRow(d2.inviteLink)}</div>`);
    });
    const f = main.querySelector('#inv-admin');
    if (f) f.onsubmit = async e => {
      e.preventDefault();
      const email = f.email.value.trim().toLowerCase();
      if (!await confirmBox({title: 'Invite this admin?', body: `${esc(email)} will be able to manage everything on Finds once they set a password.`, ok: 'Create invite'})) return;
      const b = f.querySelector('.btn'); b.disabled = true;
      const {data: d2, error: e2} = await sb.functions.invoke('invite-seller', {body: {action: 'invite-admin', email, fullName: f.name.value.trim()}});
      if (e2 || d2?.error) { b.disabled = false; main.querySelector('#ia-msg').innerHTML = `<div class="msg error">${esc(await fnError(e2, d2))}</div>`; return; }
      admins(`<div class="msg ok">Admin invite ready for ${esc(email)}. Send them this link. It opens the Finds website, where they choose a password; then they can sign in here and on the website.${copyRow(d2.inviteLink)}</div>`);
    };
  }
  function account(msg = '', ok = true) {
    shell('account', top('My account', '') + `<div class="grid cols-2"><div class="panel"><h2>${esc(state.me.full_name || state.me.email)}</h2><p style="color:var(--ink-2);margin:6px 0 0">${esc(state.me.email)}<br>${state.me.is_owner ? 'Owner' : 'Admin'}. The same email and password work on the Finds website, where you land on the admin dashboard.</p><p style="margin-top:14px"><button class="btn" id="out">Sign out of this app</button></p></div>
      <div class="panel"><h2>Change password</h2><form class="form" id="pw" style="margin-top:12px"><label class="field">New password<input name="p1" type="password" minlength="8" required autocomplete="new-password"></label><label class="field">Repeat it<input name="p2" type="password" minlength="8" required autocomplete="new-password"></label><button class="btn primary" style="justify-self:start">Change password</button>${msg ? `<p class="msg ${ok ? 'ok' : 'error'}">${esc(msg)}</p>` : ''}</form><p style="color:var(--ink-3);font-size:13px;margin-top:10px">The new password works here and on the website. Forgot it? Sign out and use Forgot your password.</p></div></div>`);
    const main = document.getElementById('main');
    main.querySelector('#out').onclick = () => sb.auth.signOut();
    const f = main.querySelector('#pw');
    f.onsubmit = async e => {
      e.preventDefault();
      if (f.p1.value !== f.p2.value) return account('The two passwords don’t match.', false);
      const {error} = await sb.auth.updateUser({password: f.p1.value});
      account(error ? (/reauth/i.test(error.message) ? 'Finds asks for a fresh sign-in before changing passwords. Sign out, use Forgot your password, and choose the new one from the email.' : errText(error)) : 'Password changed. Use it next time you sign in, here or on the website.', !error);
    };
  }

  boot().catch(e => { app.innerHTML = `<p class="boot">Finds couldn’t start: ${esc(errText(e))}</p>`; });
})();
