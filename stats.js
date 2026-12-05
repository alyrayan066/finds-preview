// Visit counts: the site reports which page, piece or shop was shown; the database keeps daily totals only.
// No cookies, no IP address and no account id are stored. Browsers that send Do Not Track or Global
// Privacy Control, and automated browsers, aren't counted. The visit source is the referring site's
// domain, kept for this browser tab only (sessionStorage) so later pages in the same visit share it.
(() => {
  const PUBLIC = ['home','items','search','style','item','browse','product','shop','shops','policy','legal','order','track','order-confirmation','account','saved','notifications','for-sellers'];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
  const SRC = 'finds-visit-source';
  const quiet = () => navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true || /bot|crawl|spider|preview|headless/i.test(navigator.userAgent);
  let last = '';

  function source() {
    try {
      const kept = sessionStorage.getItem(SRC);
      if (kept !== null) return {source: kept, first: false};
      let host = '';
      try { host = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ''; } catch {}
      if (host === location.hostname) host = '';
      host = host.replace(/^(www|m|l|lm)\./, '').slice(0, 80);
      sessionStorage.setItem(SRC, host);
      return {source: host, first: true};
    } catch { return {source: '', first: false}; }
  }

  function track(route, id) {
    const c = window.findsClient;
    if (!c || quiet() || route === 'dashboard' || route === 'set-password') return;
    if (!PUBLIC.includes(route)) { route = 'not-found'; id = ''; }
    const key = `${route}/${id || ''}`;
    if (key === last) return;
    last = key;
    const {source: src, first} = source();
    const send = (kind, k) => c.rpc('record_view', {p_kind: kind, p_key: k, p_source: src}).then(() => {}, () => {});
    if (first) send('visit', route);
    send('page', route);
    if (route === 'product' && id) send('product', id);
    if (route === 'shop' && id) send('shop', id);
  }

  // ---------- Dashboard ----------
  let range = 30;
  const n = v => Number(v || 0).toLocaleString('en-US');
  const rate = (orders, views) => views ? `${(orders / views * 100).toFixed(1)}%` : '—';
  const sum = (rows, k) => rows.reduce((t, r) => t + Number(r[k] || 0), 0);
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString(window.FINDS_I18N?.locale || 'en-GB', {day: 'numeric', month: 'short'});
  const tile = (value, label) => `<div class="dash-stat is-static${value === '0' || value === '—' ? ' is-zero' : ''}"><strong>${value}</strong><span>${label}</span></div>`;
  const rangeTabs = () => `<div class="dash-chips stats-range" role="group" aria-label="Period">${[7, 30, 90].map(d => `<button type="button" class="dash-chip" data-stats-range="${d}" aria-pressed="${d === range}">Last ${d} days</button>`).join('')}</div>`;
  const table = (head, rows) => rows.length
    ? `<div class="stage-table"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '<p class="dash-empty">Nothing counted in this period yet.</p>';
  const dailyTable = (rows, cols) => table(['Day', ...cols.map(c => c[1])], [...rows].reverse().filter(r => cols.some(([k]) => Number(r[k]))).map(r => [esc(day(r.day)), ...cols.map(([k]) => n(r[k]))]));
  const sourceName = s => s === '' ? 'Direct or unknown' : s === 'other' ? 'Other' : esc(s);
  const note = '<p class="dash-note">Counts are daily totals with no cookies and nothing that identifies a visitor. Your own browsing and admins’ aren’t counted, nor are browsers that ask not to be tracked. Orders come from your order records.</p>';

  async function sellerPage(ctx) {
    const c = window.findsClient;
    if (!ctx.shop) return '<p class="dash-empty">No shop assigned yet.</p>';
    const {data, error} = await c.rpc('shop_stats', {p_shop: ctx.shop.id, p_days: range});
    if (error) return '<p class="stage-warning">Couldn’t load your stats. Refresh to try again.</p>';
    const daily = data.daily || [], views = sum(daily, 'piece_views'), orders = sum(daily, 'orders');
    return `${rangeTabs()}<div class="dash-stats">${tile(n(sum(daily, 'shop_views')), 'shop page views')}${tile(n(views), 'piece views')}${tile(n(orders), 'orders placed')}${tile(rate(orders, views), 'orders per piece view')}</div>
      <section class="stage-panel"><h2>Your most-viewed pieces</h2>${table(['Piece', 'Views', 'Orders'], (data.pieces || []).map(p => [`<span dir="auto">${esc(p.name)}</span>`, n(p.views), n(p.orders)]))}</section>
      <section class="stage-panel"><h2>Where viewers came from</h2>${table(['Source', 'Views'], (data.sources || []).map(s => [sourceName(s.source), n(s.views)]))}</section>
      <section class="stage-panel"><h2>Day by day</h2>${dailyTable(daily, [['shop_views', 'Shop views'], ['piece_views', 'Piece views'], ['orders', 'Orders']])}</section>${note}`;
  }

  async function adminPage() {
    const c = window.findsClient;
    const {data, error} = await c.rpc('site_stats', {p_days: range});
    if (error) return '<p class="stage-warning">Couldn’t load stats. Refresh to try again.</p>';
    const daily = data.daily || [], views = sum(daily, 'piece_views'), orders = sum(daily, 'orders');
    return `${rangeTabs()}<div class="dash-stats">${tile(n(sum(daily, 'visits')), 'visits')}${tile(n(sum(daily, 'page_views')), 'page views')}${tile(n(views), 'piece views')}${tile(n(orders), 'orders placed')}${tile(rate(orders, views), 'orders per piece view')}</div>
      <section class="stage-panel"><h2>Most-viewed pieces</h2>${table(['Piece', 'Shop', 'Views', 'Orders'], (data.pieces || []).map(p => [`<span dir="auto">${esc(p.name)}</span>`, `<span dir="auto">${esc(p.shop)}</span>`, n(p.views), n(p.orders)]))}</section>
      <section class="stage-panel"><h2>Most-viewed shops</h2>${table(['Shop', 'Views', 'Orders'], (data.shops || []).map(s => [`<span dir="auto">${esc(s.name)}</span>`, n(s.views), n(s.orders)]))}</section>
      <section class="stage-panel"><h2>Where visits came from</h2>${table(['Source', 'Visits'], (data.sources || []).map(s => [sourceName(s.source), n(s.visits)]))}</section>
      <section class="stage-panel"><h2>Most-viewed pages</h2>${table(['Page', 'Views'], (data.pages || []).map(p => [esc(p.page), n(p.views)]))}</section>
      <section class="stage-panel"><h2>Day by day</h2>${dailyTable(daily, [['visits', 'Visits'], ['page_views', 'Page views'], ['piece_views', 'Piece views'], ['orders', 'Orders']])}</section>
      <p class="dash-note">A visit is one browser tab arriving at Finds; the same person on two devices counts twice. Counts are daily totals with no cookies and nothing that identifies a visitor. Admins’ and sellers’ own browsing isn’t counted, nor are browsers that ask not to be tracked.</p>`;
  }

  const dashboardPage = ctx => ctx.admin ? adminPage() : sellerPage(ctx);
  function bindDashboard(root, rerender) {
    root.querySelectorAll('[data-stats-range]').forEach(b => b.addEventListener('click', () => { range = Number(b.dataset.statsRange); rerender(); }));
  }
  window.FINDS_STATS = {track, dashboardPage, bindDashboard};
})();
