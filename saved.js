// Saved pieces and followed shops.
// Signed in: kept in the database (saved_pieces, shop_follows). Guests: pieces are kept on this device
// and moved into the account when the person signs in. Following needs an account.
(() => {
  const c = window.findsClient;
  const UI = window.FINDS_UI;
  const esc = UI.esc;
  const LOCAL = 'finds-saved';
  const FOLLOW_LATER = 'finds-follow-after-signin';
  const money = value => `EGP ${Number(value).toLocaleString('en-US')}`;
  const cleanError = err => String(err?.message || err || 'Something went wrong. Please try again.').replace(/^FINDS:/, '');
  const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.6 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4z"/></svg>';
  let userId = null, saved = new Set(), follows = new Map(), ready = null;

  const readLocal = () => { try { const v = JSON.parse(localStorage.getItem(LOCAL) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 500) : []; } catch { return []; } };
  const writeLocal = ids => { try { localStorage.setItem(LOCAL, JSON.stringify([...ids])); } catch {} };

  async function load() {
    const {data: {session}} = await c.auth.getSession();
    userId = session?.user?.id || null;
    follows = new Map();
    if (!userId) { saved = new Set(readLocal()); return; }
    const local = readLocal();
    if (local.length) {
      const {error} = await c.from('saved_pieces').upsert(local.map(product_id => ({product_id})), {onConflict: 'user_id,product_id', ignoreDuplicates: true});
      if (error) for (const product_id of local) await c.from('saved_pieces').insert({product_id});
      writeLocal([]);
    }
    let later = '';
    try { later = sessionStorage.getItem(FOLLOW_LATER) || ''; sessionStorage.removeItem(FOLLOW_LATER); } catch {}
    if (later) await c.from('shop_follows').insert({shop_id: later});
    const [s, f] = await Promise.all([c.from('saved_pieces').select('product_id'), c.from('shop_follows').select('shop_id,notify')]);
    saved = new Set((s.data || []).map(r => r.product_id));
    (f.data || []).forEach(r => follows.set(r.shop_id, r.notify));
    if (later && follows.has(later)) UI.toast('You’re following this shop now.');
  }
  const whenReady = () => ready || (ready = load().catch(err => console.error('Finds saved:', err)));
  c.auth.onAuthStateChange(event => {
    if (!['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) return;
    const before = userId;
    setTimeout(async () => {
      const {data: {session}} = await c.auth.getSession();
      if ((session?.user?.id || null) === before) return;
      ready = null; await whenReady(); paint(document);
    }, 0);
  });

  // ---------- Buttons ----------
  const isSaved = id => saved.has(id);
  const saveButton = (id, name, big = false) => `<button type="button" class="${big ? 'share-button save-button' : 'save-toggle'}" data-save="${esc(id)}" aria-pressed="${isSaved(id)}" aria-label="${big ? '' : `Save ${esc(name)}`}"${big ? '' : ` title="Save"`}>${heart}${big ? `<span>${isSaved(id) ? 'Saved' : 'Save'}</span>` : ''}</button>`.replace(' aria-label=""', '');
  const followButton = (id, name) => `<button type="button" class="share-button follow-button" data-follow="${esc(id)}" data-name="${esc(name)}" aria-pressed="${follows.has(id)}">${follows.has(id) ? 'Following' : 'Follow shop'}</button>`;

  function paint(scope) {
    scope.querySelectorAll('[data-save]').forEach(b => {
      const on = isSaved(b.dataset.save);
      b.setAttribute('aria-pressed', String(on));
      const label = b.querySelector('span');
      if (label) label.textContent = on ? 'Saved' : 'Save';
    });
    scope.querySelectorAll('[data-follow]').forEach(b => {
      const on = follows.has(b.dataset.follow);
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on ? 'Following' : 'Follow shop';
    });
  }

  async function toggleSave(id) {
    await whenReady();
    const on = !isSaved(id);
    on ? saved.add(id) : saved.delete(id);
    paint(document);
    if (!userId) {
      writeLocal(saved);
      if (on) UI.toast('Saved on this device. Sign in to keep your saved pieces everywhere.');
      return;
    }
    const {error} = on ? await c.from('saved_pieces').insert({product_id: id}) : await c.from('saved_pieces').delete().eq('product_id', id);
    if (error && error.code !== '23505') {
      on ? saved.delete(id) : saved.add(id);
      paint(document);
      UI.toast(cleanError(error), 'error');
    }
  }

  async function toggleFollow(id, name) {
    await whenReady();
    if (!userId) {
      const go = await UI.confirm({title: `Follow ${name}?`, body: 'Sign in or create a free account to follow shops. We’ll let you know here when they add new pieces.', confirm: 'Sign in', cancel: 'Not now'});
      if (!go) return;
      try { sessionStorage.setItem(FOLLOW_LATER, id); } catch {}
      location.href = new URL('#/account', window.FINDS_SITE).href;
      return;
    }
    const on = !follows.has(id);
    on ? follows.set(id, true) : follows.delete(id);
    paint(document);
    const {error} = on ? await c.from('shop_follows').insert({shop_id: id}) : await c.from('shop_follows').delete().eq('shop_id', id);
    if (error && error.code !== '23505') {
      on ? follows.delete(id) : follows.set(id, true);
      paint(document);
      UI.toast(cleanError(error), 'error');
      return;
    }
    if (on) UI.toast(`Following ${name}. New pieces show up in your notifications.`);
  }

  document.addEventListener('click', event => {
    const save = event.target.closest('[data-save]');
    if (save) { event.preventDefault(); toggleSave(save.dataset.save); return; }
    const follow = event.target.closest('[data-follow]');
    if (follow) { event.preventDefault(); toggleFollow(follow.dataset.follow, follow.dataset.name || 'this shop'); }
  });

  // ---------- Saved page ----------
  const states = {available: '', reserved: 'Reserved: someone has ordered it', sold: 'Sold', unavailable: 'No longer listed'};
  const tabs = current => `<nav class="account-tabs" aria-label="Saved"><a href="#/saved"${current === '' ? ' aria-current="page"' : ''}>Pieces</a><a href="#/saved/shops"${current === 'shops' ? ' aria-current="page"' : ''}>Shops you follow</a></nav>`;
  const head = (title, text) => `<div class="checkout-head"><h1>${title}</h1><p>${text}</p></div>`;

  async function render(root, page = '') {
    root.innerHTML = '<section class="checkout saved-page"><p class="loading-line" role="status">Loading…</p></section>';
    await whenReady();
    if (page === 'shops') return shopsPage(root);
    let rows;
    if (userId) {
      const {data, error} = await c.rpc('my_saved_pieces');
      if (error) { root.innerHTML = `<section class="checkout saved-page">${head('Saved pieces', '')}<p class="form-feedback is-error" role="alert">${esc(cleanError(error))}</p></section>`; return; }
      rows = data;
      saved = new Set(rows.map(r => r.product_id));
    } else {
      try { await window.FINDS_LOAD(); } catch {}
      const d = window.FINDS_DATA;
      rows = [...saved].reverse().map(id => {
        const p = d.products.find(x => x.id === id);
        const shop = p && d.shops.find(s => s.id === p.shop);
        return p ? {product_id: id, name: p.name, price: p.price, photo: p.photos?.[0] || p.image, shop_id: p.shop, shop_name: shop?.name || '', state: p.status === 'available' ? 'available' : 'sold'}
          : {product_id: id, name: 'A piece you saved', price: null, photo: '', shop_id: '', shop_name: '', state: 'unavailable'};
      });
    }
    const intro = userId ? 'Pieces you’ve saved. Each one is one of a kind, so they can sell at any time.'
      : 'Saved on this device. <a href="#/account">Sign in</a> to keep them in your account and see them on any device.';
    const card = r => {
      const open = r.state !== 'unavailable';
      const pic = r.photo ? `<img src="${esc(window.FINDS_PREVIEW(r.photo))}" data-full="${esc(r.photo)}" onerror="this.onerror=null;this.src=this.dataset.full" alt="" loading="lazy">` : '<span class="saved-ph"></span>';
      const href = `#/product/${encodeURIComponent(r.product_id)}`;
      return `<article class="saved-item is-${r.state}" data-row="${esc(r.product_id)}">${open ? `<a class="saved-pic" href="${href}" tabindex="-1" aria-hidden="true">${pic}</a>` : `<span class="saved-pic">${pic}</span>`}
        <div class="saved-copy">${open ? `<a class="saved-name" href="${href}">${esc(r.name)}</a>` : `<span class="saved-name">${esc(r.name)}</span>`}
          ${r.shop_name ? `<a class="saved-shop" href="#/shop/${encodeURIComponent(r.shop_id)}">${esc(r.shop_name)}${window.FINDS_REVIEWS?.verifiedMark(r.shop_id) || ''}</a>` : ''}
          <span class="saved-meta">${r.price != null ? `<b>${money(r.price)}</b>` : ''}${states[r.state] ? `<span class="saved-state">${states[r.state]}</span>` : ''}</span></div>
        <button type="button" class="text-button" data-unsave="${esc(r.product_id)}">Remove<span class="visually-hidden"> ${esc(r.name)}</span></button></article>`;
    };
    root.innerHTML = `<section class="checkout saved-page">${head('Saved', intro)}${tabs('')}
      ${rows.length ? `<div class="saved-list">${rows.map(card).join('')}</div>` : '<div class="empty-state"><h2>Nothing saved yet</h2><p>Tap the heart on any piece to keep it here while you decide.</p><a class="order-button inline-button" href="#/items">Browse pieces</a></div>'}</section>`;
    root.querySelectorAll('[data-unsave]').forEach(b => b.onclick = async () => {
      const id = b.dataset.unsave;
      b.disabled = true;
      if (userId) {
        const {error} = await c.from('saved_pieces').delete().eq('product_id', id);
        if (error) { b.disabled = false; UI.toast(cleanError(error), 'error'); return; }
      }
      saved.delete(id);
      if (!userId) writeLocal(saved);
      render(root, page);
    });
  }

  async function shopsPage(root) {
    if (!userId) {
      root.innerHTML = `<section class="checkout saved-page">${head('Saved', 'Follow shops to hear when they add new pieces.')}${tabs('shops')}<div class="state-panel"><h2>Sign in to follow shops</h2><p>With a free account you can follow shops and get a notification when they add something new.</p><a class="order-button inline-button" href="#/account">Sign in</a> <a class="text-link" href="#/account/signup">Create an account</a></div></section>`;
      return;
    }
    const [list, prof] = await Promise.all([c.rpc('my_followed_shops'), c.from('profiles').select('notify_new_pieces').eq('id', userId).maybeSingle()]);
    if (list.error) { root.innerHTML = `<section class="checkout saved-page">${head('Shops you follow', '')}<p class="form-feedback is-error" role="alert">${esc(cleanError(list.error))}</p></section>`; return; }
    follows = new Map(list.data.map(r => [r.shop_id, r.notify]));
    const allOn = prof.data?.notify_new_pieces !== false;
    const row = s => `<article class="saved-item follow-item${s.live ? '' : ' is-unavailable'}">
      <span class="saved-pic follow-logo">${s.logo ? `<img src="${esc(s.logo)}" alt="" loading="lazy">` : '<span class="saved-ph"></span>'}</span>
      <div class="saved-copy">${s.live ? `<a class="saved-name" href="#/shop/${encodeURIComponent(s.shop_id)}">${esc(s.name)}${window.FINDS_REVIEWS?.verifiedMark(s.shop_id) || ''}</a>` : `<span class="saved-name">${esc(s.name)}</span>`}
        <span class="saved-meta">${s.live ? `${s.available} ${s.available === 1 ? 'piece' : 'pieces'} for sale` : '<span class="saved-state">Not open right now</span>'}</span>
        <label class="follow-notify"><input type="checkbox" data-mute="${esc(s.shop_id)}"${s.notify ? ' checked' : ''}${allOn ? '' : ' disabled'}> Tell me about new pieces</label></div>
      <button type="button" class="text-button" data-unfollow="${esc(s.shop_id)}">Unfollow<span class="visually-hidden"> ${esc(s.name)}</span></button></article>`;
    root.innerHTML = `<section class="checkout saved-page">${head('Saved', 'Shops you follow. When one adds new pieces, you get one notification that day, not one per piece.')}${tabs('shops')}
      <label class="follow-all"><input type="checkbox" id="notify-all"${allOn ? ' checked' : ''}> Notify me when shops I follow add new pieces</label>
      ${list.data.length ? `<div class="saved-list">${list.data.map(row).join('')}</div>` : '<div class="empty-state"><h2>No shops followed yet</h2><p>Open a shop and tap Follow shop to hear about its new pieces.</p><a class="order-button inline-button" href="#/shops">Meet the shops</a></div>'}</section>`;
    root.querySelector('#notify-all').onchange = async e => {
      const on = e.target.checked;
      e.target.disabled = true;
      const {error} = await c.rpc('set_notify_new_pieces', {p_on: on});
      e.target.disabled = false;
      if (error) { e.target.checked = !on; UI.toast(cleanError(error), 'error'); return; }
      root.querySelectorAll('[data-mute]').forEach(x => x.disabled = !on);
      UI.toast(on ? 'New-piece notifications are on.' : 'New-piece notifications are off.');
    };
    root.querySelectorAll('[data-mute]').forEach(box => box.onchange = async () => {
      const on = box.checked;
      const {error} = await c.from('shop_follows').update({notify: on}).eq('shop_id', box.dataset.mute);
      if (error) { box.checked = !on; UI.toast(cleanError(error), 'error'); }
    });
    root.querySelectorAll('[data-unfollow]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      const {error} = await c.from('shop_follows').delete().eq('shop_id', b.dataset.unfollow);
      if (error) { b.disabled = false; UI.toast(cleanError(error), 'error'); return; }
      follows.delete(b.dataset.unfollow);
      shopsPage(root);
    });
  }

  window.FINDS_SAVED = {render, saveButton, followButton, paint, ready: whenReady, heart};
  whenReady().then(() => paint(document));
})();
