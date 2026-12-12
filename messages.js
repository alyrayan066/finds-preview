// Messages between each seller and the Finds team: one conversation per shop.
// They are stored in finds_messages, which only that shop's seller and Finds admins can read,
// and written only through send_shop_message. Opening a conversation marks the other side's messages read.
(() => {
  const c = window.findsClient, UI = window.FINDS_UI, esc = UI.esc;
  const cleanError = e => String(e?.message || e || 'Something went wrong').replace(/^FINDS:/, '');
  const when = d => new Date(d).toLocaleString((window.FINDS_I18N?.locale || 'en-GB'), {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'});
  const draft = new Map();

  async function page(ctx, shopId) {
    if (!ctx.admin) return ctx.shop ? thread(ctx, ctx.shop) : '<p class="dash-empty">No shop assigned yet.</p>';
    const shop = shopId && ctx.allShops.find(s => s.id === shopId);
    return shop ? thread(ctx, shop) : inbox(ctx);
  }

  async function inbox(ctx) {
    const {data, error} = await c.from('finds_messages').select('id,shop_id,from_admin,body,created_at,read_at').order('id', {ascending: false}).limit(2000);
    if (error) return `<p class="message is-error">${esc(cleanError(error))}</p>`;
    const by = new Map();
    for (const m of data) {
      if (!by.has(m.shop_id)) by.set(m.shop_id, {last: m, unread: 0});
      if (!m.from_admin && !m.read_at) by.get(m.shop_id).unread += 1;
    }
    const talks = ctx.allShops.filter(s => by.has(s.id)).sort((a, b) => by.get(b.id).last.id - by.get(a.id).last.id);
    const list = talks.length ? `<ul class="msg-inbox">${talks.map(s => { const x = by.get(s.id); return `<li><a class="msg-inbox-row${x.unread ? ' is-unread' : ''}" href="#/dashboard/messages/${encodeURIComponent(s.id)}"><span class="msg-inbox-shop" dir="auto">${esc(s.name)}</span>${x.unread ? `<span class="dash-count" aria-label="${x.unread} unread">${x.unread}</span>` : ''}<span class="msg-inbox-time">${esc(when(x.last.created_at))}</span><span class="msg-inbox-last"><span>${x.last.from_admin ? 'Finds:' : 'Seller:'}</span> <span dir="auto">${esc(x.last.body)}</span></span></a></li>`; }).join('')}</ul>`
      : '<p class="dash-empty">No conversations yet. Start one below.</p>';
    return `${list}<form id="msg-start" class="stage-panel"><h2>Message a seller</h2><div class="rows"><label>Shop<select name="shop" required><option value="">Choose a shop</option>${ctx.allShops.map(s => `<option value="${esc(s.id)}">${esc(s.name)}${s.status === 'live' ? '' : ` (${esc(s.status)})`}</option>`).join('')}</select></label></div><button>Open conversation</button></form>`;
  }

  async function thread(ctx, shop) {
    const {data, error} = await c.from('finds_messages').select('*').eq('shop_id', shop.id).order('id', {ascending: true}).limit(500);
    if (error) return `<p class="message is-error">${esc(cleanError(error))}</p>`;
    if (data.some(m => !m.read_at && m.from_admin !== ctx.admin)) {
      await c.rpc('mark_shop_messages_read', {p_shop: shop.id});
      window.dispatchEvent(new CustomEvent('finds:messages-read'));
    }
    const mine = m => m.from_admin === ctx.admin;
    const items = data.map(m => `<li class="msg${mine(m) ? ' is-mine' : ''}"><p class="msg-meta"><b dir="auto">${esc(m.sender_name || (m.from_admin ? 'Finds' : shop.name))}</b> <time datetime="${esc(m.created_at)}">${esc(when(m.created_at))}</time>${mine(m) ? `<span class="msg-state">${m.read_at ? 'Read' : 'Sent'}</span>` : ''}</p><p class="msg-body" dir="auto">${esc(m.body)}</p></li>`).join('');
    return `${ctx.admin ? `<p class="dash-kicker-row"><a href="#/dashboard/messages">← All conversations</a> · <a href="#/dashboard/shop/${encodeURIComponent(shop.id)}">Shop page</a></p><h2 class="msg-title" dir="auto">${esc(shop.name)}</h2>` : ''}
      ${data.length ? `<ol class="msg-thread" aria-label="Messages">${items}</ol>` : `<p class="dash-empty">${ctx.admin ? 'No messages with this seller yet.' : 'No messages yet. Write to the Finds team about anything to do with your shop.'}</p>`}
      <form id="msg-form" class="msg-compose" data-shop="${esc(shop.id)}"><label>${ctx.admin ? 'Message the seller' : 'Message Finds'}<textarea name="body" required maxlength="2000" rows="3" dir="auto" placeholder="${ctx.admin ? 'Write to the seller' : 'Write to the Finds team'}">${esc(draft.get(shop.id) || '')}</textarea></label><div class="dash-row"><button type="submit">Send</button><small class="msg-hint">${ctx.admin ? 'The seller gets a notification.' : 'Finds admins get a notification.'}</small></div><p class="form-feedback" role="status"></p></form>`;
  }

  function bind(root, refresh) {
    const start = root.querySelector('#msg-start');
    if (start) start.onsubmit = e => { e.preventDefault(); if (start.elements.shop.value) location.hash = `#/dashboard/messages/${encodeURIComponent(start.elements.shop.value)}`; };
    const list = root.querySelector('.msg-thread');
    if (list) list.lastElementChild?.scrollIntoView({block: 'nearest'});
    const f = root.querySelector('#msg-form');
    if (!f) return;
    const shop = f.dataset.shop, box = f.elements.body;
    box.oninput = () => draft.set(shop, box.value);
    box.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) f.requestSubmit(); };
    f.onsubmit = async e => {
      e.preventDefault();
      if (!box.value.trim()) { box.focus(); return; }
      const b = f.querySelector('button[type=submit]'), out = f.querySelector('.form-feedback');
      b.disabled = true;
      const {error} = await c.rpc('send_shop_message', {p_shop: shop, p_body: box.value});
      if (error) { b.disabled = false; out.textContent = cleanError(error); out.className = 'form-feedback is-error'; return; }
      draft.delete(shop);
      refresh('Message sent.');
    };
  }

  window.FINDS_MESSAGES = {page, bind};
})();
