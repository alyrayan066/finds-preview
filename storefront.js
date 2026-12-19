// The signed-in seller's own storefront: the header buttons that lead to it, and editing it in place.
// Sellers (and Finds admins) see their shop exactly as buyers do, with an "Edit storefront" panel on top.
// Who is signed in is remembered on this device so the header is right before anything loads;
// it is checked against the database once per visit and on every sign-in or sign-out.
(() => {
  const c = window.findsClient, UI = window.FINDS_UI, esc = UI.esc;
  const t = s => window.FINDS_I18N?.t(s) || s;
  const cleanError = e => String(e?.message || e || 'Something went wrong').replace(/^FINDS:/, '');
  const KEY = 'finds-me';
  let me = null, checking = null;
  try { me = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}

  function remember(next) {
    me = next;
    try { next ? localStorage.setItem(KEY, JSON.stringify(next)) : localStorage.removeItem(KEY); } catch {}
    paintNav();
  }
  // Resolves {uid, role, shops} for the signed-in person, or null.
  function who() {
    if (checking) return checking;
    checking = (async () => {
      const {data: {session}} = await c.auth.getSession();
      if (!session) { remember(null); return null; }
      const [{data: profile}, {data: shops}] = await Promise.all([
        c.from('profiles').select('role').eq('id', session.user.id).maybeSingle(),
        c.from('shops').select('id').eq('owner_id', session.user.id).order('sort_order').order('name')]);
      remember({uid: session.user.id, role: profile?.role || 'buyer', shops: (shops || []).map(s => s.id)});
      return me;
    })().catch(() => me);
    return checking;
  }
  const canEdit = shopId => !!me && (me.role === 'admin' || (me.role === 'seller' && me.shops.includes(shopId)));

  // The header shows "Dashboard" to sellers and admins only. Buyers get "Account" (their orders and
  // addresses); signed-out visitors get neither, just Sign up. A seller's "For sellers" button becomes
  // "Shop", their own storefront.
  const ICON_DASHBOARD = '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"></rect><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"></rect><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"></rect><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"></rect>';
  const ICON_ACCOUNT = '<circle cx="12" cy="8" r="4"></circle><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"></path>';
  function paintNav() {
    const dash = document.querySelector('[data-nav="dashboard"]');
    if (dash) {
      const staff = !!me && ['seller', 'admin'].includes(me.role);
      dash.hidden = !me;
      dash.setAttribute('href', staff ? '#/dashboard' : '#/account');
      const label = dash.querySelector('.nav-label'), text = t(staff ? 'Dashboard' : 'Account');
      if (label && label.textContent !== text) label.textContent = text;
      const icon = dash.querySelector('.nav-icon'), shape = staff ? ICON_DASHBOARD : ICON_ACCOUNT;
      if (icon && icon.innerHTML !== shape) icon.innerHTML = shape;
    }
    document.querySelectorAll('[data-own-dashboard]').forEach(a => a.setAttribute('href', me && ['seller', 'admin'].includes(me.role) ? '#/dashboard' : '#/account'));
    const sell = document.querySelector('.nav-sell');
    if (!sell) return;
    const own = me?.role === 'seller' && me.shops[0];
    const href = own ? `#/shop/${encodeURIComponent(own)}` : '#/for-sellers';
    if (sell.getAttribute('href') === href) return;
    sell.setAttribute('href', href);
    sell.dataset.nav = own ? 'own-shop' : 'for-sellers';
    sell.textContent = t(own ? 'Shop' : 'For sellers');
    sell.classList.toggle('is-own-shop', !!own);
  }

  const mapShop = s => ({id: s.id, name: s.name, description: s.description, logo: s.logo, cover: s.cover, instagram: s.instagram, deliveryTimes: s.delivery_times, otherCitiesDays: s.other_cities_days, paymentNote: s.payment_note || '', acceptsReturns: s.accepts_returns ?? null, acceptsCod: s.accepts_cod !== false, acceptsInstapay: s.accepts_instapay === true || !!s.instapay_address, status: s.status});
  const mapProduct = p => ({id: p.id, shop: p.shop_id, name: p.name, price: p.price, size: p.size === 'Not specified' ? '' : p.size, condition: p.condition, style: p.style, itemType: p.item_type, thrifted: p.is_thrifted === true, status: p.status, image: p.image, alternateImage: p.alternate_image, description: p.description || '', photos: Array.isArray(p.photos) && p.photos.length ? p.photos : [p.image, p.alternate_image].filter(Boolean)});
  // A shop that isn't public yet (draft or suspended), loaded for its own seller or an admin.
  async function privateShop(id) {
    await who();
    if (!canEdit(id)) return null;
    const [{data: shop}, {data: products}] = await Promise.all([
      c.from('shops').select('*').eq('id', id).maybeSingle(),
      c.from('products').select('*').eq('shop_id', id).eq('listing_status', 'published').order('created_at', {ascending: false})]);
    return shop ? {shop: mapShop(shop), products: (products || []).map(mapProduct)} : null;
  }

  const statusNote = {draft: 'Your storefront is a draft, so buyers can’t see it yet. Finds sets it live.', suspended: 'This storefront is suspended and hidden from buyers. Contact Finds.'};
  function bar(shopId, status) {
    const admin = me?.role === 'admin';
    return `<div class="storefront-owner" data-storefront-owner>
      <div><p class="storefront-owner-title">${admin ? 'Finds admin view' : 'Your Storefront'}</p><p>${status && statusNote[status] ? statusNote[status] : admin ? 'Buyers see this page exactly like this. You can edit it for the seller.' : 'This is your shop exactly as buyers see it.'}</p></div>
      <div class="storefront-owner-actions"><button type="button" class="finds-btn" data-edit-storefront aria-expanded="false" aria-controls="storefront-editor">Edit storefront</button><a class="finds-btn is-quiet" href="${admin ? `#/dashboard/shop/${encodeURIComponent(shopId)}` : '#/dashboard'}">${admin ? 'Manage shop' : 'Dashboard'}</a></div>
    </div><div id="storefront-editor" class="storefront-editor" hidden></div>`;
  }
  function editor(s) {
    const d = window.FINDS_DASH.delivery;
    const returns = s.accepts_returns;
    return `<form class="finds-form storefront-form" novalidate><h2>Edit storefront</h2>
      <div class="rows"><label>Shop name<input name="name" required maxlength="120" value="${esc(s.name)}"></label><label>Instagram handle<input name="instagram" maxlength="31" pattern="@?[A-Za-z0-9._]{0,30}" value="${esc(s.instagram === 'seller_username' ? '' : s.instagram)}" placeholder="yourshop"></label></div>
      <label>Description<textarea name="description" maxlength="1000" rows="3" dir="auto">${esc(s.description)}</textarea></label>
      <fieldset class="storefront-pay"><legend>How buyers pay you</legend>
        <label class="dash-check"><input type="checkbox" name="accepts_cod"${s.accepts_cod !== false ? ' checked' : ''}> Cash on delivery</label>
        <label>InstaPay address <small>optional</small><input name="instapay_address" maxlength="60" dir="ltr" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(s.instapay_address || '')}" placeholder="yourname@instapay"></label>
        <p class="dash-note">Buyers who choose InstaPay see this address on their order page, with a Copy button, and have 24 hours to pay. It isn’t shown on your shop page. Check every payment in your own InstaPay or banking app before you confirm it.</p>
        <label>Note for buyers <small>optional</small><input name="payment_note" maxlength="300" dir="auto" value="${esc(s.payment_note)}" placeholder="e.g. The delivery fee is paid to the courier"></label>
      </fieldset>
      <fieldset class="storefront-delivery"><legend>Delivery times</legend>${window.FINDS_DASH.sampleDelivery(s) ? '<p class="stage-warning">These are sample delivery times. Replace them with your own.</p>' : ''}${d.markup(s.delivery_times || [], s.other_cities_days)}</fieldset>
      <label class="dash-check"><input type="checkbox" name="accepts_returns"${returns ? ' checked' : ''}> I accept returns</label>
      <p class="dash-note">${returns === null ? 'Not answered yet. Tick the box if you take pieces back; leave it empty if you don’t.' : 'Shown on your storefront next to the delivery times.'}</p>
      <div class="dash-row"><button type="submit">Save storefront</button><button type="button" class="danger" data-close-editor>Cancel</button></div><p class="form-feedback" role="status"></p></form>`;
  }

  // Adds the owner bar to a rendered shop page when the visitor runs this shop. rerender() repaints the page after a save.
  async function decorate(root, shopId, status, rerender) {
    await who();
    const page = root.querySelector('.storefront');
    if (!page || !page.isConnected || !canEdit(shopId) || page.querySelector('[data-storefront-owner]')) return;
    page.insertAdjacentHTML('afterbegin', bar(shopId, status));
    const box = page.querySelector('#storefront-editor'), toggle = page.querySelector('[data-edit-storefront]');
    const close = () => { box.hidden = true; box.innerHTML = ''; toggle.setAttribute('aria-expanded', 'false'); };
    toggle.onclick = async () => {
      if (!box.hidden) return close();
      toggle.disabled = true;
      const {data: s, error} = await c.from('shops').select('*').eq('id', shopId).maybeSingle();
      toggle.disabled = false;
      if (error || !s) { UI.toast(error ? cleanError(error) : 'Shop not found.', 'error'); return; }
      box.innerHTML = editor(s); box.hidden = false; toggle.setAttribute('aria-expanded', 'true');
      const f = box.querySelector('form');
      window.FINDS_DASH.delivery.attach(f);
      f.elements.name.focus();
      const returnsBox = f.elements.accepts_returns, touched = {returns: false};
      returnsBox.onchange = () => { touched.returns = true; };
      f.querySelector('[data-close-editor]').onclick = close;
      f.onsubmit = async e => {
        e.preventDefault();
        if (!f.reportValidity()) return;
        const out = f.querySelector('.form-feedback'), b = f.querySelector('button[type=submit]');
        if (!f.elements.accepts_cod.checked && !f.elements.instapay_address.value.trim()) { out.textContent = t('Offer at least one way to pay: cash on delivery or InstaPay.'); out.className = 'form-feedback is-error'; f.elements.accepts_cod.focus(); return; }
        b.disabled = true; out.textContent = t('Saving…'); out.className = 'form-feedback is-pending';
        const p = {name: f.elements.name.value, description: f.elements.description.value, instagram: f.elements.instagram.value.trim(), payment_note: f.elements.payment_note.value, accepts_cod: f.elements.accepts_cod.checked, instapay_address: f.elements.instapay_address.value.trim(), delivery_times: window.FINDS_DASH.delivery.values(f), other_cities_days: f.elements.otherCitiesDays.value};
        if (s.accepts_returns !== null || touched.returns) p.accepts_returns = returnsBox.checked;
        const {error: saveError} = await c.rpc('seller_save_shop', {p_shop: shopId, p});
        if (saveError) { b.disabled = false; out.textContent = cleanError(saveError); out.className = 'form-feedback is-error'; return; }
        try { await window.FINDS_LOAD({force: true}); } catch {}
        UI.toast(t('Storefront saved.'));
        rerender();
      };
    };
  }

  function start() {
    paintNav();
    who();
    c.auth.onAuthStateChange(event => { if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) { checking = null; setTimeout(who, 0); } });
  }
  window.FINDS_STOREFRONT = {who, me: () => me, canEdit, privateShop, decorate, refresh: () => { checking = null; return who(); }};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
