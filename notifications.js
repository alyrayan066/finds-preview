// In-site notifications for signed-in buyers, sellers and admins. The database
// writes them (order, review and payment triggers); this page only reads and marks them read.
(() => {
  const c = window.findsClient;
  const esc = x => String(x ?? '').replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
  const when = d => new Date(d).toLocaleString((window.FINDS_I18N?.locale || 'en-GB'), {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'});
  let userId = null, timer = null;

  async function signedInUser() {
    const {data} = await c.auth.getSession();
    return data.session?.user || null;
  }

  async function refresh() {
    const nav = document.querySelector('[data-nav="notifications"]'), signup = document.querySelector('.nav-signup');
    if (!nav) return;
    const user = await signedInUser();
    userId = user?.id || null;
    nav.hidden = !user;
    if (signup) signup.hidden = !!user;
    nav.querySelector('.waiting-count')?.remove();
    if (!user) return;
    const {count, error} = await c.from('finds_notifications').select('id', {count: 'exact', head: true}).is('read_at', null);
    nav.querySelectorAll('.waiting-count').forEach(b => b.remove());
    if (error || !count) return;
    const badge = document.createElement('span');
    badge.className = 'waiting-count'; badge.textContent = String(count);
    badge.setAttribute('aria-label', `${count} unread`);
    nav.appendChild(badge);
  }

  async function render(root) {
    const user = await signedInUser();
    if (!user) {
      root.innerHTML = '<section class="checkout"><div class="state-panel"><h1>Your notifications</h1><p>Sign in to see updates about your orders.</p><a class="order-button inline-button" href="#/account">Sign in</a></div></section>';
      return;
    }
    root.innerHTML = `<section class="checkout notifications-page">${window.FINDS_LOADER('Loading notifications…')}</section>`;
    const {data, error} = await c.from('finds_notifications').select('*').order('id', {ascending: false}).limit(100);
    if (error) { root.innerHTML = `<section class="checkout"><p class="message is-error">Notifications couldn’t load. ${esc(error.message)}</p></section>`; return; }
    const unread = data.filter(n => !n.read_at).length;
    root.innerHTML = `<section class="checkout notifications-page"><div class="checkout-head account-head"><div><h1>Notifications</h1><p>${unread ? `${unread} unread.` : 'You’re all caught up.'}</p></div>${unread ? '<button type="button" class="button-secondary" id="read-all">Mark all as read</button>' : ''}</div>
      ${data.length ? `<ol class="notification-list">${data.map(n => `<li class="notification${n.read_at ? '' : ' is-unread'}"><a href="${esc(n.link || '#/notifications')}" data-note="${n.id}"><span class="notification-title">${esc(n.title)}</span>${n.body ? `<span class="notification-body">${esc(n.body)}</span>` : ''}<span class="notification-time">${esc(when(n.created_at))}</span></a></li>`).join('')}</ol>` : '<p class="dash-empty">No notifications yet. Updates about your orders and shop will show up here.</p>'}</section>`;
    root.querySelector('#read-all')?.addEventListener('click', async e => {
      e.target.disabled = true;
      await c.rpc('mark_notifications_read', {p_ids: null});
      await refresh(); render(root);
    });
    root.querySelectorAll('[data-note]').forEach(a => a.addEventListener('click', () => {
      if (a.closest('.is-unread')) c.rpc('mark_notifications_read', {p_ids: [Number(a.dataset.note)]}).then(refresh);
    }));
  }

  function start() {
    refresh();
    c.auth.onAuthStateChange(() => setTimeout(refresh, 0));
    window.addEventListener('hashchange', () => { if (userId) refresh(); });
    clearInterval(timer);
    timer = setInterval(() => { if (userId && document.visibilityState === 'visible') refresh(); }, 60000);
  }

  window.FINDS_NOTIFY = {render, refresh};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
