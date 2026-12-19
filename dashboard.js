(() => {
  const c = window.findsClient, cfg = window.FINDS_CONFIG;
  const esc = x => String(x ?? '').replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
  const cities = ['Cairo','Giza','Alexandria','Dakahlia','Red Sea','Beheira','Fayoum','Gharbia','Ismailia','Menofia','Minya','Qalyubia','New Valley','Suez','Aswan','Assiut','Beni Suef','Port Said','Damietta','Sharkia','South Sinai','Kafr El Sheikh','Matrouh','Luxor','Qena','North Sinai','Sohag'];
  const conditions = ['New','Very Good','Good','OK'];
  const sampleDelivery = s => s.delivery_is_sample === true || (s.delivery_is_sample == null && ['velvet-loop','cobalt-club','sunday-elsewhere'].includes(s.id) && s.other_cities_days === '3-5' && Array.isArray(s.delivery_times) && s.delivery_times.length === 2 && s.delivery_times.some(d => d.city === 'Alexandria' && d.days === '1-2') && s.delivery_times.some(d => d.city === 'Cairo' && d.days === '2-3'));
  const cityOptions = value => cities.map(s => `<option ${s === value ? 'selected' : ''}>${esc(s)}</option>`).join('');
  // A piece saved before the size list existed keeps its old size as an extra choice until the seller picks a new one.
  const sizeOptions = value => listOptions(value && !cfg.sizes.includes(value) ? [value, ...cfg.sizes] : cfg.sizes, value, true);
  const listOptions = (items, value, allowEmpty = false) => `${allowEmpty ? '<option value="">Choose one</option>' : ''}${items.map(v => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
  const siteUrl = () => window.FINDS_SITE.href;
  const orderDetails = (o, shopName) => `${o.order_number}\nShop: ${shopName}\nPiece: ${o.product_name}\nPrice: EGP ${o.price}\nPayment: ${o.payment_method === 'instapay' ? 'InstaPay' + (o.payment_confirmed_at ? ' (received)' : ' (not confirmed yet)') : 'Cash on delivery'}\nBuyer: ${o.buyer_name}\nPhone: ${o.phone}${o.buyer_email ? '\nEmail: ' + o.buyer_email : ''}\nCity: ${o.city}\nAddress: ${o.address}${o.map_link ? '\nMap: ' + o.map_link : ''}`;
  const money = n => `EGP ${Number(n || 0).toLocaleString('en-US', {maximumFractionDigits: 2})}`;
  const when = d => d ? new Date(d).toLocaleString((window.FINDS_I18N?.locale || 'en-GB'), {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'}) : '—';
  const hoursSince = d => (Date.now() - Date.parse(d)) / 3600000;
  const cleanError = e => String(e?.message || e || 'Something went wrong').replace(/^FINDS:/, '');
  async function allRows(query) { const out = []; for (let n = 0; ; n += 1000) { const {data, error} = await query.range(n, n + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; } }
  const rows = (delivery = []) => delivery.map(d => `<div class="stage-delivery-row"><label>City / governorate<select name="city">${cityOptions(d.city)}</select></label><label>Days<input name="days" value="${esc(d.days)}" required pattern="[0-9]+([ ]*-[ ]*[0-9]+)?" placeholder="1-2"></label><button type="button" data-remove-row class="danger">Remove</button></div>`).join('');
  const deliveryMarkup = (delivery = [], other = '') => `<div data-delivery>${rows(delivery)}</div><button type="button" data-add-row class="danger">+ Add city</button><label>Other cities — days<input name="otherCitiesDays" value="${esc(other)}" required pattern="[0-9]+([ ]*-[ ]*[0-9]+)?" title="Required: enter a number or range such as 3-5" placeholder="e.g. 3-5"></label>`;
  const deliveryValues = form => [...form.querySelectorAll('.stage-delivery-row')].map(row => ({city: row.querySelector('[name=city]').value, days: row.querySelector('[name=days]').value.trim()})).filter(x => x.days);
  const attachRows = form => form.addEventListener('click', e => { if (e.target.closest('[data-add-row]')) form.querySelector('[data-delivery]').insertAdjacentHTML('beforeend', rows([{city: 'Cairo', days: ''}])); if (e.target.closest('[data-remove-row]')) e.target.closest('.stage-delivery-row').remove(); });

  let selectedShop = '', notice = '', noticeError = false, orderFilter = 'active', orderShopFilter = '', productFilter = 'all', productSearch = '', editing = null, timerId;
  const say = (text, isError = false) => { notice = text; noticeError = isError; };
  const fail = e => say(cleanError(e), true);
  const toastable = () => !!window.FINDS_UI && !/https?:\/\//.test(notice);
  const msg = (inline = false) => notice && (inline || !toastable()) ? `<p class="message${noticeError ? ' is-error' : ''}" role="${noticeError ? 'alert' : 'status'}">${esc(notice)}</p>` : '';
  const flush = () => { if (notice && toastable()) window.FINDS_UI.toast(notice, noticeError ? 'error' : 'success'); notice = ''; };
  const ask = (title, body, confirm, danger = false) => window.FINDS_UI ? window.FINDS_UI.confirm({title, body, confirm, cancel: 'Not now', danger}) : Promise.resolve(window.confirm(`${title}\n\n${body}`));
  const steps = ['confirmed', 'shipped', 'delivered', 'completed'];
  const stepIndex = status => status === 'preparing' ? 0 : status === 'disputed' ? 2 : steps.indexOf(status);
  const statusColors = {confirmed: 'var(--blue)', preparing: 'var(--blue-ink)', shipped: '#8C7BD1', delivered: '#D9A441', disputed: 'var(--stamp)', completed: 'var(--ok)'};
  function ticking() { clearInterval(timerId); const tick = () => document.querySelectorAll('[data-due]').forEach(el => { const ms = Date.parse(el.dataset.due) - Date.now(); el.textContent = ms <= 0 ? 'due now' : `${Math.floor(ms / 3600000)}h ${Math.floor(ms % 3600000 / 60000)}m left`; }); tick(); timerId = setInterval(tick, 30000); }

  async function compressed(image, size, quality) {
    const scale = Math.min(1, size / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    let blob; do { blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality)); quality -= .1; } while (blob && blob.size > 3 * 1024 * 1024 && quality > .3);
    if (!blob || blob.size > 3 * 1024 * 1024) throw new Error('Photo could not be compressed below 3 MB.'); return blob;
  }
  // Each photo is stored twice: name_m.webp (up to 1600 px, the product page) and
  // name_t.webp (up to 640 px, grids and lists). A missing preview falls back to the full photo.
  async function upload(file, shop) {
    if (!file.type.startsWith('image/')) throw new Error('Please select an image file.');
    const image = await createImageBitmap(file);
    let full, small; try { full = await compressed(image, 1600, .82); small = await compressed(image, 640, .78); } finally { image.close(); }
    const name = `${shop}/${crypto.randomUUID()}`, bucket = c.storage.from('product-photos');
    const {error} = await bucket.upload(`${name}_m.webp`, full, {contentType: 'image/webp', upsert: false, cacheControl: '31536000'}); if (error) throw error;
    await bucket.upload(`${name}_t.webp`, small, {contentType: 'image/webp', upsert: false, cacheControl: '31536000'});
    return bucket.getPublicUrl(`${name}_m.webp`).data.publicUrl;
  }
  const storagePath = url => { const m = String(url).match(/\/storage\/v1\/object\/public\/product-photos\/(.+)$/); return m ? decodeURIComponent(m[1]) : null; };
  async function removePhotos(urls) { const paths = urls.map(storagePath).filter(Boolean).flatMap(p => /_m\.webp$/.test(p) ? [p, p.replace(/_m\.webp$/, '_t.webp')] : [p]); if (paths.length) await c.storage.from('product-photos').remove(paths); }

  const orderLabels = {confirmed: 'Confirmed', preparing: 'Preparing', shipped: 'In transit', delivered: 'Delivered', completed: 'Completed', disputed: 'Problem reported', returned: 'Returned', cancelled: 'Cancelled'};
  const listingLabels = {draft: 'Draft', pending_review: 'In review', published: 'Live', archived: 'Archived', rejected: 'Needs changes'};
  const saleLabels = {available: 'Available', ordered: 'Reserved', in_transit: 'Reserved', sold: 'Sold'};
  const reasonLabels = {buyer_cancelled: 'Buyer cancelled', buyer_unreachable: 'Buyer unreachable', buyer_refused_delivery: 'Buyer refused delivery', item_unavailable: 'Item unavailable', seller_timeout: 'Seller didn’t confirm in time', payment_timeout: 'InstaPay payment not confirmed within 24 hours', admin: 'Cancelled by Finds', legacy: 'Cancelled (before this update)', other: 'Other'};
  const activeStatuses = ['confirmed','preparing','shipped','delivered','disputed'];

  // ---------- Sign in, password, access ----------
  function loginPage(root) {
    document.querySelector('[data-nav="dashboard"] .waiting-count')?.remove();
    root.innerHTML = `<section class="stage-dashboard is-solo"><p class="dash-kicker">For sellers</p><h1>Sign in to your shop</h1>${msg(true)}<form id="login-form"><label>Email<input name="email" type="email" required autocomplete="username"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><div class="dash-row"><button>Sign in</button><button type="button" class="danger" id="forgot-password">Forgot password?</button></div></form><p>Seller accounts are invite-only. <a href="#/for-sellers">See how to join Finds</a>, or contact us: <a href="https://www.instagram.com/finds.egypt/" target="_blank" rel="noopener noreferrer">@finds.egypt</a></p></section>`;
    notice = '';
    const form = root.querySelector('#login-form');
    form.onsubmit = async e => { e.preventDefault(); const {error} = await c.auth.signInWithPassword({email: form.email.value, password: form.password.value}); if (error) fail(error); else say('Signed in.'); render(root); };
    root.querySelector('#forgot-password').onclick = async () => {
      const email = form.email;
      if (!email.value || !email.validity.valid) { email.setCustomValidity('Enter your seller email to reset your password.'); email.reportValidity(); email.setCustomValidity(''); return; }
      const {error} = await c.auth.resetPasswordForEmail(email.value.trim(), {redirectTo: siteUrl()});
      say(error ? 'Unable to send the reset email. Ask the admin for a new link.' : 'If the account exists, a password reset email is on its way.', !!error); render(root);
    };
  }
  function passwordPage(root, session) {
    const link = window.FINDS_LINK;
    // Setting a password without the current one is only for invitation and reset links (the email proves who it is).
    if (!link && !window.FINDS_INVITE_RETURN && session) { location.replace('#/dashboard/account'); return; }
    const canSet = !!link || !!session;
    root.innerHTML = `<section class="stage-dashboard is-solo"><p class="dash-kicker">Your Finds account</p><h1>Set your password</h1>${msg(true)}${canSet ? `${link ? '<p>Choose a password for your Finds account. You’ll use it to sign in on this website and in the Finds Importer app.</p>' : ''}<form id="password-form"><label>New password<input name="password" type="password" minlength="8" maxlength="72" required autocomplete="new-password"></label><label>Confirm new password<input name="confirm" type="password" minlength="8" maxlength="72" required autocomplete="new-password"></label><button>Save password</button></form>` : `${notice ? '' : '<p>This link has expired or is invalid. Ask for a new one.</p>'}<p>Already set your password? <a href="#/dashboard">Sign in to your dashboard</a>.</p>`}</section>`;
    notice = '';
    const form = root.querySelector('#password-form');
    if (form) form.onsubmit = async e => {
      e.preventDefault();
      if (form.password.value !== form.confirm.value) { window.FINDS_UI.toast('The two passwords don’t match.', 'error'); form.confirm.focus(); return; }
      const button = form.querySelector('button'); button.disabled = true;
      const joining = (link?.type || window.FINDS_INVITE_TYPE) === 'invite';
      if (link) {
        const {error: linkError} = await c.auth.verifyOtp({token_hash: link.token, type: link.type});
        if (linkError) {
          window.FINDS_LINK = null; history.replaceState(null, '', window.FINDS_SITE.pathname + '#/set-password');
          say('This link has expired or was already used. Ask for a new one.', true);
          return passwordPage(root, null);
        }
        window.FINDS_LINK = null; history.replaceState(null, '', window.FINDS_SITE.pathname + location.hash);
      }
      const {error} = await c.auth.updateUser({password: form.password.value});
      if (error) { fail(error); const {data: {session: now}} = await c.auth.getSession(); return passwordPage(root, now); }
      say('Password saved.'); window.FINDS_INVITE_RETURN = false; location.hash = '#/dashboard';
      // Only after the password is saved, never before: the seller is now registered.
      if (joining) { window.FINDS_INVITE_TYPE = ''; window.FINDS_UI?.notice({title: 'It\'s an honour to have you join the Finds team!'}); }
    };
  }

  // ---------- Layout ----------
  // Sections, grouped the way people think about the work. Admins also reach a shop's own page from Sellers.
  // "storefront" isn't a dashboard page: it opens the seller's shop, where they edit it in place.
  const sellerNav = [['', [['', 'Overview'], ['orders', 'Orders'], ['products', 'Products'], ['messages', 'Messages'], ['notifications', 'Notifications']]], ['Your Storefront', [['storefront', 'View and edit'], ['reviews', 'Reviews'], ['stats', 'Stats']]], ['Money', [['balance', 'Balance']]]];
  const adminNav = [['', [['', 'Overview'], ['stats', 'Stats'], ['notifications', 'Notifications']]], ['Orders and money', [['orders', 'Orders'], ['commissions', 'Commissions']]], ['Sellers', [['sellers', 'Sellers'], ['messages', 'Messages'], ['products', 'Products'], ['reviews', 'Reviews']]], ['Team and setup', [['admins', 'Admins'], ['activity', 'Activity'], ['settings', 'Settings'], ['system-check', 'System']]]];
  const navTabs = admin => (admin ? adminNav : sellerNav).flatMap(([, items]) => items).filter(([k]) => k !== 'storefront');
  function shell(ctx, page, body) {
    const tabs = navTabs(ctx.admin);
    const badge = k => { const n = ctx.badges?.[k]; return n ? `<span class="dash-count" aria-label="${n} need attention">${n}</span>` : ''; };
    const showShop = ctx.shops.length > 1 && ['', 'orders', 'products', 'messages'].includes(page) && !(ctx.admin && ['', 'orders', 'messages'].includes(page));
    const adminShop = ctx.admin && page === 'shop';
    const title = adminShop ? ctx.shop?.name || 'Shop' : page === 'account' ? 'Your account' : tabs.find(t => t[0] === page)?.[1] || 'Overview';
    const kicker = ctx.admin ? 'Finds admin' : ctx.shop ? ctx.shop.name : 'Seller dashboard';
    const current = adminShop ? 'sellers' : page;
    const viewShop = adminShop && ctx.shop ? `<a class="finds-btn is-quiet" href="#/shop/${encodeURIComponent(ctx.shop.id)}">Open storefront</a><a class="finds-btn is-quiet" href="#/dashboard/messages/${encodeURIComponent(ctx.shop.id)}">Message seller</a>` : '';
    const link = k => k === 'storefront' ? (ctx.shop ? `#/shop/${encodeURIComponent(ctx.shop.id)}` : '') : `#/dashboard${k ? '/' + k : ''}`;
    const nav = (ctx.admin ? adminNav : sellerNav).map(([label, items]) => `<div class="dash-nav-group">${label ? `<p class="dash-nav-label">${esc(label)}</p>` : ''}${items.filter(([k]) => link(k)).map(([k, v]) => `<a href="${link(k)}"${k === current ? ' aria-current="page"' : ''}${k === 'storefront' ? ' class="dash-nav-out"' : ''}><span>${v}</span>${badge(k)}</a>`).join('')}</div>`).join('');
    return `<section class="stage-dashboard">
      <div class="dash-head"><div><p class="dash-kicker">${adminShop ? '<a href="#/dashboard/sellers">← All sellers</a>' : esc(kicker)}</p><h1>${esc(title)}</h1></div><div class="dash-head-tools">${viewShop}<a class="dash-who" href="#/dashboard/account" title="Your account"${page === 'account' ? ' aria-current="page"' : ''}>${esc(ctx.session.user.email)}</a><button id="signout" class="danger" type="button">Sign out</button></div></div>
      <nav class="dash-tabs" aria-label="Dashboard sections">${nav}</nav>
      <div class="dash-main">${showShop ? `<label class="dash-shop-select">Shop<select id="shop-select">${ctx.shops.map(s => `<option value="${esc(s.id)}" ${s.id === selectedShop ? 'selected' : ''}>${esc(s.name)}${ctx.admin ? ` (${esc(s.status)})` : ''}</option>`).join('')}</select></label>` : ''}
      ${msg()}${body}</div></section>`;
  }
  function bindShell(root, ctx, page) {
    root.querySelector('#signout').onclick = async () => { await c.auth.signOut(); selectedShop = ''; say('Signed out.'); location.hash = '#/dashboard'; render(root, 'dashboard', ''); };
    const chooser = root.querySelector('#shop-select');
    if (chooser) chooser.onchange = () => { selectedShop = chooser.value; editing = null; say(''); render(root, 'dashboard', page); };
    root.querySelectorAll('[data-goto-filter]').forEach(a => a.addEventListener('click', () => { orderFilter = a.dataset.gotoFilter; }));
    flush();
  }

  // ---------- Orders ----------
  function orderActions(o, ctx) {
    const mine = !ctx.admin || ctx.shops.find(s => s.id === o.shop_id)?.owner_id === ctx.session.user.id;
    const canAct = mine;
    const a = [];
    if (canAct && o.cancel_request_status === 'open') a.push(`<div class="dash-callout"><strong>The buyer asked to cancel</strong>${o.cancel_request_reason ? `: “${esc(o.cancel_request_reason)}”` : ''}<div class="dash-row"><button type="button" data-order-act="approve_cancel">Approve and relist</button><button type="button" class="danger" data-toggle="decline-${o.id}">Decline</button></div><form class="dash-inline" id="decline-${o.id}" hidden data-order-form="decline_cancel"><label>Tell the buyer why<input name="note" required minlength="3" maxlength="500"></label><button>Decline request</button></form></div>`);
    const unpaid = o.payment_method === 'instapay' && !o.payment_confirmed_at;
    if (canAct) {
      if (unpaid && o.status === 'confirmed') {
        a.push('<button type="button" data-order-act="confirm_payment">Payment confirmed</button>');
        if (o.buyer_paid_at && !o.payment_missing_at) a.push('<button type="button" class="danger" data-order-act="payment_missing">Not received yet</button>');
      }
      if (!unpaid && ['confirmed', 'preparing'].includes(o.status) && o.cancel_request_status !== 'open') a.push(`<button type="button" data-toggle="ship-${o.id}">Mark in transit</button>`);
      if (o.status === 'shipped') a.push('<button type="button" data-order-act="deliver">Mark delivered</button>');
      if (['confirmed', 'preparing', 'shipped'].includes(o.status)) a.push(`<button type="button" class="danger" data-toggle="cancel-${o.id}">Cancel order</button>`);
      if (o.status === 'disputed') a.push(`<button type="button" data-toggle="return-${o.id}">Accept return</button>`);
    }
    const forms = canAct ? `
      <form class="dash-inline" id="ship-${o.id}" hidden data-order-form="ship"><div class="rows"><label>Courier <small>optional</small><input name="courier" maxlength="120" placeholder="e.g. Bosta, own delivery"></label><label>Tracking note <small>optional</small><input name="tracking" maxlength="300" placeholder="Tracking number or ETA"></label></div><button>Confirm shipped</button></form>
      <form class="dash-inline" id="cancel-${o.id}" hidden data-order-form="cancel"><label>Reason<select name="reason" required><option value="">Choose a reason</option><option value="buyer_unreachable">Buyer unreachable</option><option value="buyer_refused_delivery">Buyer refused delivery</option><option value="item_unavailable">Item no longer available</option><option value="other">Other</option></select></label><label>Note for the buyer <small>required for “Other”</small><input name="note" maxlength="300"></label>${o.status === 'shipped' ? '<label class="dash-check"><input type="checkbox" name="relist"> I have the piece back; put it on sale again</label>' : ''}<button class="danger">Cancel this order</button></form>
      <form class="dash-inline" id="return-${o.id}" hidden data-order-form="accept_return"><label>Note for the buyer <small>optional</small><input name="note" maxlength="500" placeholder="e.g. Refunded on pickup"></label><label class="dash-check"><input type="checkbox" name="relist"> I have the piece back; put it on sale again</label><button>Mark returned</button></form>` : '';
    const watchOnly = !canAct && !['completed', 'returned', 'cancelled'].includes(o.status) ? '<p class="dash-viewonly" data-view-only>View only. The seller and the buyer manage this order.</p>' : '';
    return `${a.length ? `<div class="dash-row">${a.join('')}</div>` : ''}${forms}${watchOnly}`;
  }
  const emailKinds = {buyer_paid: 'Buyer says they paid', payment_missing: 'Payment not received yet', placed: 'Order placed', accepted: 'Seller confirmed', shipped: 'Shipped', delivered: 'Delivered, please confirm', completed: 'Completed', cancelled: 'Cancelled', returned: 'Returned', cancel_declined: 'Cancellation declined', new_order: 'New order', cancel_request: 'Cancellation request', dispute: 'Problem reported'};
  const emailStatus = {pending: 'Queued', sending: 'Sending', sent: 'Sent', failed: 'Failed', skipped: 'Not sent'};
  const sendEmails = () => c.functions.invoke('orders', {body: {action: 'send-emails'}}).catch(() => {});
  function emailList(o, ctx) {
    const list = (ctx.emails || []).filter(e => e.order_id === o.id);
    return `<details><summary>Emails (${list.filter(e => e.status === 'sent').length} sent${list.some(e => e.status === 'failed') ? `, ${list.filter(e => e.status === 'failed').length} failed` : ''})</summary>${list.length ? `<ol class="dash-timeline">${list.map(e => `<li><span>${esc(when(e.sent_at || e.created_at))}</span> ${esc(emailStatus[e.status] || e.status)}: ${esc(emailKinds[e.kind] || e.kind)} to ${esc(e.recipient)} (${esc(e.to_email)})${e.last_error ? ` — <span class="stage-warning">${esc(e.last_error)}</span>` : ''}</li>`).join('')}</ol>` : '<p>No emails for this order.</p>'}</details>`;
  }
  // One plain sentence on every open order: what happens next, and who does it.
  function nextStep(o, ctx) {
    const mine = !ctx.admin || ctx.shops.find(s => s.id === o.shop_id)?.owner_id === ctx.session.user.id;
    const due = o.protection_ends_at ? when(o.protection_ends_at) : 'soon';
    const seller = {
      request: 'Answer the buyer’s cancellation request below before you ship.',
      confirmed: o.payment_method === 'instapay' ? 'The payment is confirmed. Contact the buyer to arrange delivery, then mark it in transit.' : 'Cash on delivery. Contact the buyer to arrange delivery, then mark it in transit. The piece is reserved for them.',
      shipped: 'Mark it delivered once the buyer has it.',
      delivered: `Nothing to do. The buyer confirms they received it, or it completes on its own ${due}.`,
      disputed: 'Contact the buyer to sort out the problem below.'};
    const watcher = {
      request: 'Waiting for the seller to answer the buyer’s cancellation request.',
      confirmed: 'Waiting for the seller to arrange delivery with the buyer.',
      shipped: 'In transit. Waiting for the seller to mark it delivered.',
      delivered: `Waiting for the buyer to confirm. Completes on its own ${due}.`,
      disputed: 'Waiting for the buyer and the seller to settle the reported problem.'};
    // InstaPay orders wait for the payment before anything else.
    if (o.payment_method === 'instapay' && !o.payment_confirmed_at && o.status === 'confirmed') {
      const ends = when(o.payment_due_at);
      const payText = mine
        ? o.payment_missing_at ? `You told the buyer the payment hasn’t arrived. If it comes in, tap Payment confirmed. If it isn’t confirmed by ${ends}, the order cancels itself.`
          : o.buyer_paid_at ? `The buyer says they paid. Check your own InstaPay or banking app, then tap Payment confirmed, or Not received yet. If it isn’t confirmed by ${ends}, the order cancels itself.`
          : `Wait for the buyer’s InstaPay payment. When the money is in your InstaPay or banking app, tap Payment confirmed. If it isn’t confirmed by ${ends}, the order cancels itself.`
        : `Waiting for the seller to confirm the buyer’s InstaPay payment. If it isn’t confirmed by ${ends}, the order cancels itself.`;
      return `<p class="dash-next${mine ? ' is-yours' : ''}"><strong>${mine ? 'Your next step' : 'Next'}</strong>${esc(payText)}</p>`;
    }
    const key = o.cancel_request_status === 'open' ? 'request' : o.status === 'preparing' ? 'confirmed' : o.status;
    const text = (mine ? seller : watcher)[key];
    return text ? `<p class="dash-next${mine && key !== 'delivered' ? ' is-yours' : ''}"><strong>${mine && key !== 'delivered' ? 'Your next step' : 'Next'}</strong>${esc(text)}</p>` : '';
  }
  function paymentLine(o) {
    if (o.payment_method !== 'instapay') return '<span>Payment: cash on delivery</span>';
    if (o.payment_confirmed_at) return `<span>Payment: InstaPay, confirmed</span> <span class="dash-when">${esc(when(o.payment_confirmed_at))}</span>`;
    if (o.payment_missing_at) return '<span>Payment: InstaPay, you said not received yet</span>';
    if (o.buyer_paid_at) return `<span>Payment: InstaPay, the buyer says they paid</span>${o.buyer_paid_ref ? ` · <span>Reference:</span> <span dir="ltr">${esc(o.buyer_paid_ref)}</span>` : ''}`;
    return '<span>Payment: InstaPay, not paid yet</span>';
  }
  function orderCard(o, ctx) {
    const shop = ctx.allShops.find(s => s.id === o.shop_id);
    const code = ctx.products.find(p => p.id === o.product_id)?.code || '';
    const timeline = (ctx.events || []).filter(e => e.order_id === o.id);
    const flags = [];
    if (['confirmed', 'preparing'].includes(o.status) && ctx.settings && hoursSince(o.created_at) > ctx.settings.preparing_overdue_days * 24) flags.push(`<strong class="stage-warning">Ordered over ${ctx.settings.preparing_overdue_days} days ago and not in transit yet</strong>`);
    if (ctx.admin && o.cancel_request_status === 'open' && ctx.settings && hoursSince(o.cancel_requested_at) > ctx.settings.cancel_request_escalate_hours) flags.push(`<strong class="stage-warning">Cancellation request unanswered for over ${ctx.settings.cancel_request_escalate_hours} hours</strong>`);
    const reached = stepIndex(o.status);
    const progress = reached < 0 ? '' : `<ol class="mini-steps" aria-label="Step ${reached + 1} of ${steps.length}: ${esc(orderLabels[o.status] || o.status)}">${steps.map((k, i) => `<li class="${i <= reached ? 'is-done' : ''}"></li>`).join('')}</ol>`;
    return `<article class="dash-order" data-order="${o.id}" data-number="${esc(o.order_number)}" data-status="${esc(o.status)}">
      <header><div><h3><small>${esc(o.order_number)}</small><span dir="auto">${esc(o.product_name)}</span></h3><p class="dash-meta">${code ? `<span class="dash-code">${esc(code)}</span> · ` : ''}${ctx.admin ? `<span dir="auto">${esc(shop?.name || o.shop_id)}</span> · ` : ''}${money(o.price)} · ordered ${esc(when(o.created_at))}</p></div><span class="order-badge status-${esc(o.status)}">${esc(orderLabels[o.status] || o.status)}</span></header>
      ${progress}${flags.join('')}
      ${nextStep(o, ctx)}
      ${o.status === 'disputed' ? `<div class="dash-callout is-danger"><strong>Buyer reported: ${esc((o.dispute_reason || 'other').replace(/_/g, ' '))}</strong>${o.dispute_message ? `<p>“${esc(o.dispute_message)}”</p>` : ''}<p>${ctx.admin ? 'The buyer and the seller settle this between them: the buyer can withdraw the report, or the seller can accept the return.' : 'Contact the buyer to sort it out. If you take the piece back, accept the return. If the buyer is happy after all, they withdraw the report and the order completes.'}</p></div>` : ''}
      ${['cancelled', 'returned'].includes(o.status) ? `<p class="dash-note">${esc(reasonLabels[o.cancel_reason] || o.status)}${o.status_note ? ` — “${esc(o.status_note)}”` : ''}</p>` : ''}
      ${o.cancel_request_status === 'declined' ? `<p class="dash-note">Cancellation request declined: <span dir="auto">“${esc(o.cancel_request_answer)}”</span></p>` : ''}
      <div class="dash-buyer"><p><strong>${esc(o.buyer_name)}</strong> · <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>${o.buyer_email ? ` · <a href="mailto:${esc(o.buyer_email)}">${esc(o.buyer_email)}</a>` : ''}${o.buyer_id ? ' · <span class="dash-tag">Registered buyer</span>' : ''}<br>${esc(o.city)} · <span dir="auto">${esc(o.address)}</span>${o.map_link ? ` · <a href="${esc(o.map_link)}" target="_blank" rel="noopener noreferrer">Map pin</a>` : ''}<br>${paymentLine(o)}<br>Delivery estimate: ${esc(o.delivery_days)} days${o.courier ? ` · Courier: <span dir="auto">${esc(o.courier)}</span>` : ''}${o.tracking_note ? ` · <span dir="auto">${esc(o.tracking_note)}</span>` : ''}</p>
        <div class="dash-row"><button type="button" class="danger" data-copy-order>Copy details</button></div></div>
      ${orderActions(o, ctx)}
      ${ctx.admin ? emailList(o, ctx) : ''}
      <details><summary>Timeline</summary>${timeline.length ? `<ol class="dash-timeline">${timeline.map(e => `<li><span>${esc(when(e.occurred_at))}</span> ${esc(e.actor)}: ${esc(e.message)}</li>`).join('')}</ol>` : '<p>No events recorded.</p>'}</details>
    </article>`;
  }
  function bindOrders(root, ctx, page) {
    root.querySelectorAll('.dash-order').forEach(card => {
      const id = Number(card.dataset.order), o = ctx.orders.find(x => x.id === id);
      const run = async (args, button) => {
        if (button) button.disabled = true;
        const {error} = await c.rpc('seller_order_action', {p_order: id, ...args});
        if (error) fail(error); else { say(`Order ${o.order_number} updated.`); sendEmails(); }
        render(root, 'dashboard', page);
      };
      card.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => { const f = card.querySelector('#' + b.dataset.toggle); f.hidden = !f.hidden; f.querySelector('input,select')?.focus(); });
      card.querySelectorAll('[data-order-act]').forEach(b => b.onclick = async () => {
        const act = b.dataset.orderAct;
        if (act === 'deliver' && !await ask('Mark this order delivered?', 'The buyer then has a few days to confirm it arrived or report a problem.', 'Mark delivered')) return;
        if (act === 'confirm_payment' && !await ask('Confirm the payment?', 'Only confirm after you’ve opened your own InstaPay or banking app and the money is there. Never rely on a screenshot. The buyer is told and the order moves to preparing.', 'Payment confirmed')) return;
        if (act === 'payment_missing' && !await ask('Tell the buyer it hasn’t arrived?', 'They’re asked to check their transfer and tap “I’ve paid” again. The 24-hour deadline doesn’t change.', 'Not received yet')) return;
        if (act === 'approve_cancel' && !await ask('Cancel this order?', 'The buyer’s request is approved and the piece goes back on sale.', 'Approve and relist')) return;
        run({p_action: act, p_relist: act === 'approve_cancel' ? true : null}, b);
      });
      card.querySelectorAll('[data-order-form]').forEach(f => f.onsubmit = e => {
        e.preventDefault(); const act = f.dataset.orderForm;
        run({p_action: act, p_note: f.elements.note?.value || null, p_reason: f.elements.reason?.value || null, p_relist: f.elements.relist ? f.elements.relist.checked : null, p_courier: f.elements.courier?.value || null, p_tracking: f.elements.tracking?.value || null}, f.querySelector('button'));
      });
      card.querySelector('[data-copy-order]').onclick = async e => { try { await navigator.clipboard.writeText(orderDetails(o, ctx.allShops.find(s => s.id === o.shop_id)?.name || '')); e.target.textContent = 'Copied'; window.FINDS_UI?.toast(`Details for ${o.order_number} copied.`); } catch { say('Copy failed. Select and copy the details instead.', true); render(root, 'dashboard', page); } };
    });
    ticking();
  }
  function ordersPage(ctx) {
    const groups = {active: o => activeStatuses.includes(o.status), action: o => o.status === 'confirmed' || o.cancel_request_status === 'open' || o.status === 'disputed', completed: o => o.status === 'completed', ended: o => ['cancelled', 'returned'].includes(o.status), all: () => true};
    const names = {action: 'Needs action', active: 'In progress', completed: 'Completed', ended: 'Cancelled & returned', all: 'All'};
    const list = ctx.orders.filter(o => (!ctx.admin || !orderShopFilter || o.shop_id === orderShopFilter));
    const shown = list.filter(groups[orderFilter] || groups.active);
    return `<div class="dash-filters"><div class="dash-chips" role="group" aria-label="Filter orders">${Object.keys(names).map(k => `<button type="button" class="dash-chip" data-filter="${k}" aria-pressed="${k === orderFilter}">${names[k]} <span>${list.filter(groups[k]).length}</span></button>`).join('')}</div>
      ${ctx.admin ? `<label>Shop<select id="order-shop-filter"><option value="">All shops</option>${ctx.allShops.map(s => `<option value="${esc(s.id)}" ${s.id === orderShopFilter ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}</div>
      ${shown.length ? shown.map(o => orderCard(o, ctx)).join('') : '<p class="dash-empty">No orders here.</p>'}`;
  }
  function bindOrderFilters(root, page) {
    root.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { orderFilter = b.dataset.filter; render(root, 'dashboard', page); });
    const fs = root.querySelector('#order-shop-filter'); if (fs) fs.onchange = () => { orderShopFilter = fs.value; render(root, 'dashboard', page); };
  }

  // ---------- Products ----------
  const thumb = url => url ? `<img class="dash-thumb" src="${esc(window.FINDS_PREVIEW(url))}" data-full="${esc(url)}" onerror="this.onerror=null;this.src=this.dataset.full" alt="" loading="lazy">` : '<span class="dash-thumb is-empty"></span>';
  // One status per piece, combining whether it's listed and whether it's sold.
  const pieceState = p => p.listing_status === 'archived' ? 'archived' : p.listing_status !== 'published' ? 'draft' : p.status === 'sold' ? 'sold' : ['ordered', 'in_transit'].includes(p.status) ? 'reserved' : 'forsale';
  const stateLabels = {forsale: 'For sale', reserved: 'Reserved', sold: 'Sold', draft: 'Draft', archived: 'Archived'};
  const stateHints = {forsale: 'Visible and can be ordered', reserved: 'An order is in progress', sold: 'Shows as sold in your shop', draft: 'Not visible to buyers', archived: 'Hidden from buyers'};
  function statusMoves(p, ctx) {
    const soldOnFinds = ctx.orders.some(o => o.product_id === p.id && o.status === 'completed');
    return {forsale: [['mark_sold', 'Sold elsewhere'], ['archive', 'Archived (hide it)']],
      sold: [...(soldOnFinds ? [] : [['mark_available', 'For sale again']]), ['archive', 'Archived (hide it)']],
      draft: [['publish', 'Publish (for sale)'], ['archive', 'Archived (hide it)']],
      archived: [['unarchive', p.published_at ? 'Restore (back in shop)' : 'Restore as draft']],
      reserved: []}[pieceState(p)];
  }
  function productRow(p, ctx) {
    const state = pieceState(p), moves = statusMoves(p, ctx);
    const canDelete = (!p.published_at || ctx.admin) && !ctx.orders.some(o => o.product_id === p.id);
    const control = moves.length
      ? `<label class="dash-status-menu"><span class="visually-hidden">Change status of ${esc(p.name)}</span><select data-status-change data-id="${esc(p.id)}"><option value="" selected>Change status…</option>${moves.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>`
      : '<small class="dash-locked">Locked while the order is in progress</small>';
    return `<tr data-name="${esc(`${p.name} ${p.code || ''}`.toLowerCase())}" data-state="${state}"><td>${thumb(p.photos?.[0] || p.image)}</td><td><strong>${esc(p.name)}</strong><br><small class="dash-piece-meta">${p.code ? `<span class="dash-code">${esc(p.code)}</span> · ` : ''}${money(p.price)} · Size ${esc(p.size || '—')}${ctx.audience?.saves?.[p.id] ? ` · Saved by ${ctx.audience.saves[p.id]}` : ''}${ctx.admin && ctx.showShopCol ? ` · ${esc(ctx.allShops.find(s => s.id === p.shop_id)?.name || '')}` : ''}</small></td><td class="dash-state"><span class="piece-state is-${state}">${stateLabels[state]}</span><small class="dash-state-hint">${stateHints[state]}</small></td><td class="dash-actions">${control}<button type="button" data-edit="${esc(p.id)}">Edit</button>${canDelete ? `<button type="button" class="danger" data-product-act="delete" data-id="${esc(p.id)}">Delete</button>` : ''}</td></tr>`;
  }
  function productsPage(ctx) {
    if (editing) return productEditor(ctx);
    const filters = {all: () => true, forsale: p => ['forsale', 'reserved'].includes(pieceState(p)), sold: p => pieceState(p) === 'sold', draft: p => pieceState(p) === 'draft', archived: p => pieceState(p) === 'archived'};
    const names = {all: 'All', forsale: 'For sale', sold: 'Sold', draft: 'Drafts', archived: 'Archived'};
    const list = ctx.products.filter(filters[productFilter] || filters.all);
    if (!ctx.shop) return '<p class="dash-empty">No shop assigned yet.</p>';
    return `<div class="dash-toolbar"><button type="button" id="add-product">Add a piece</button><label class="dash-search"><span class="visually-hidden">Search pieces</span><input id="product-search" type="search" value="${esc(productSearch)}" placeholder="Search by name or code"></label></div>
      <div class="dash-chips" role="group" aria-label="Filter products">${Object.keys(names).map(k => `<button type="button" class="dash-chip" data-pfilter="${k}" aria-pressed="${k === productFilter}">${names[k]} <span>${ctx.products.filter(filters[k]).length}</span></button>`).join('')}</div>
      ${list.length ? `<div class="stage-table"><table class="products-table"><thead><tr><th><span class="visually-hidden">Photo</span></th><th>Piece</th><th>Status</th><th><span class="visually-hidden">Actions</span></th></tr></thead><tbody>${list.map(p => productRow(p, ctx)).join('')}</tbody></table></div>` : `<p class="dash-empty">${productFilter === 'all' ? 'No pieces yet. Add your first piece to start selling.' : 'No pieces with this status.'}</p>`}`;
  }
  function productEditor(ctx) {
    const p = editing.product || {};
    const live = p.listing_status === 'published';
    const val = k => editing.form?.[k] ?? p[k] ?? '';
    const photos = editing.photos;
    const submitLabel = live ? 'Save changes' : p.listing_status === 'archived' ? 'Save' : 'Publish';
    return `<form id="product-form" class="dash-editor"><a href="#" data-cancel-edit><svg class="arrow-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m0 0 7-7m-7 7 7 7"/></svg> Back to products</a><h2>${p.id ? 'Edit piece' : 'Add a piece'}</h2>${p.code ? `<p class="dash-note">Product code <span class="dash-code">${esc(p.code)}</span></p>` : ''}
      <div class="dash-photos" aria-label="Photos">${photos.map((u, i) => `<figure><img src="${esc(window.FINDS_PREVIEW(u))}" data-full="${esc(u)}" onerror="this.onerror=null;this.src=this.dataset.full" alt="Photo ${i + 1}" loading="lazy">${i === 0 ? '<figcaption>Cover</figcaption>' : ''}<div class="dash-photo-tools"><button type="button" class="danger" data-move="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move photo ${i + 1} earlier">←</button><button type="button" class="danger" data-move="${i}" data-dir="1" ${i === photos.length - 1 ? 'disabled' : ''} aria-label="Move photo ${i + 1} later">→</button><button type="button" class="danger" data-remove-photo="${i}" aria-label="Remove photo ${i + 1}">×</button></div></figure>`).join('')}
        ${photos.length < 6 ? `<label class="dash-photo-add">Add photos<input type="file" id="photo-input" accept="image/*" multiple></label>` : ''}</div>
      <p class="dash-note">Up to 6 photos. The first is the cover. Photos are compressed before upload.</p><p id="photo-status" role="status"></p>
      <div class="rows"><label>Name<input name="name" required maxlength="120" value="${esc(val('name'))}"></label><label>Price (EGP)<input name="price" type="number" min="0" step="1" required value="${esc(val('price'))}"></label><label>Size<select name="size">${sizeOptions(val('size'))}</select></label><label>Condition<select name="condition">${listOptions(conditions, val('condition') || 'Good')}</select></label><label>Style<select name="style">${listOptions(cfg.styles, val('style'), true)}</select></label><label>Item type<select name="item_type">${listOptions(cfg.itemTypes, val('item_type'), true)}</select></label></div>
      <label>Description<textarea name="description" maxlength="2000" rows="4" placeholder="Fabric, fit, measurements, any flaws">${esc(val('description'))}</textarea></label>
      <div class="dash-row">${live || p.listing_status === 'archived' ? '' : '<button type="button" class="danger" data-save="draft">Save draft</button>'}<button type="button" data-save="submit">${submitLabel}</button><button type="button" class="danger" data-cancel-edit>Cancel</button></div><p id="save-status" role="status"></p></form>`;
  }
  function bindProducts(root, ctx, page) {
    root.querySelectorAll('[data-pfilter]').forEach(b => b.onclick = () => { productFilter = b.dataset.pfilter; render(root, 'dashboard', page); });
    const search = root.querySelector('#product-search'); if (search) search.oninput = () => { productSearch = search.value; const q = productSearch.trim().toLowerCase(); root.querySelectorAll('tr[data-name]').forEach(r => { r.hidden = !!q && !r.dataset.name.includes(q); }); }; if (search?.value) search.oninput();
    const add = root.querySelector('#add-product'); if (add) add.onclick = () => { editing = {product: null, photos: [], uploaded: []}; render(root, 'dashboard', page); };
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { const p = ctx.products.find(x => x.id === b.dataset.edit); editing = {product: p, photos: [...(p.photos || [])], uploaded: []}; render(root, 'dashboard', page); });
    const questions = p => ({delete: [`Delete “${p.name}”?`, 'The piece and its photos are removed permanently.', 'Delete piece', true], archive: [`Archive “${p.name}”?`, 'It’s hidden from your shop. You can restore it later.', 'Archive', false], mark_sold: [`Mark “${p.name}” sold?`, 'Use this when it sold outside Finds. It shows as sold in your shop.', 'Mark sold', false], publish: [`Publish “${p.name}”?`, 'It goes on sale on Finds straight away.', 'Publish', false]});
    const done = {delete: 'deleted', archive: 'archived', unarchive: 'restored', mark_sold: 'marked sold', mark_available: 'is for sale again', publish: 'published'};
    const change = async (p, act, control) => {
      const question = questions(p)[act];
      if (question && !await ask(...question)) { if (control.tagName === 'SELECT') control.value = ''; return; }
      control.disabled = true;
      const {error} = act === 'publish'
        ? await c.rpc('seller_save_product', {p: {id: p.id, shop_id: p.shop_id, name: p.name, description: p.description, price: Number(p.price), size: p.size, condition: p.condition, style: p.style, item_type: p.item_type, photos: p.photos || [], submit: true}})
        : await c.rpc('seller_product_action', {p_id: p.id, p_action: act});
      if (error) fail(error); else { say(`“${p.name}” ${done[act] || 'updated'}.`); if (act === 'delete') await removePhotos(p.photos || []); }
      render(root, 'dashboard', page);
    };
    root.querySelectorAll('[data-product-act]').forEach(b => b.onclick = () => change(ctx.products.find(x => x.id === b.dataset.id), b.dataset.productAct, b));
    root.querySelectorAll('[data-status-change]').forEach(sel => sel.onchange = () => { if (sel.value) change(ctx.products.find(x => x.id === sel.dataset.id), sel.value, sel); });
    const form = root.querySelector('#product-form');
    if (!form) return;
    const keep = () => { editing.form = {...Object.fromEntries(['name','price','size','condition','style','item_type','description'].map(k => [k, form.elements[k].value]))}; };
    form.querySelectorAll('[data-cancel-edit]').forEach(b => b.onclick = async e => { e.preventDefault(); await removePhotos(editing.uploaded); editing = null; render(root, 'dashboard', page); });
    form.querySelectorAll('[data-move]').forEach(b => b.onclick = () => { keep(); const i = Number(b.dataset.move), j = i + Number(b.dataset.dir); [editing.photos[i], editing.photos[j]] = [editing.photos[j], editing.photos[i]]; render(root, 'dashboard', page); });
    form.querySelectorAll('[data-remove-photo]').forEach(b => b.onclick = () => { keep(); editing.photos.splice(Number(b.dataset.removePhoto), 1); render(root, 'dashboard', page); });
    const input = form.querySelector('#photo-input');
    if (input) input.onchange = async () => {
      keep(); const status = form.querySelector('#photo-status'); const files = [...input.files].slice(0, 6 - editing.photos.length);
      try {
        for (const [i, file] of files.entries()) { status.textContent = `Uploading photo ${i + 1} of ${files.length}…`; const url = await upload(file, ctx.shop.id); editing.photos.push(url); editing.uploaded.push(url); }
      } catch (err) { fail(err); }
      render(root, 'dashboard', page);
    };
    form.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
      if (!form.reportValidity()) return;
      keep(); b.disabled = true; form.querySelector('#save-status').textContent = 'Saving…';
      const p = editing.product || {};
      const before = [...(p.photos || []), ...(p.pending_changes?.photos || [])];
      const {data: id, error} = await c.rpc('seller_save_product', {p: {id: p.id || null, shop_id: ctx.shop.id, ...editing.form, price: Number(editing.form.price), photos: editing.photos, submit: b.dataset.save === 'submit'}});
      if (error) { b.disabled = false; form.querySelector('#save-status').textContent = cleanError(error); form.querySelector('#save-status').className = 'is-error'; return; }
      const {data: saved} = await c.from('products').select('photos,pending_changes').eq('id', id).maybeSingle();
      const still = new Set([...(saved?.photos || []), ...(saved?.pending_changes?.photos || [])]);
      await removePhotos([...new Set([...before, ...editing.uploaded])].filter(u => !still.has(u)));
      say(b.dataset.save === 'draft' ? 'Draft saved.' : 'Piece saved.'); editing = null; render(root, 'dashboard', page);
    });
  }

  // ---------- Shop (admins): listing, verification and the seller's login ----------
  // What buyers see (name, description, delivery, payment, returns) is edited on the storefront itself.
  function shopPage(ctx) {
    const shop = ctx.shop;
    if (!shop) return '<p class="dash-empty">No shop assigned yet.</p>';
    const owner = ctx.accounts?.find(a => a.id === shop.owner_id);
    const returns = shop.accepts_returns == null ? 'Not answered yet' : shop.accepts_returns ? 'Accepts returns' : 'No returns';
    return `<form id="shop-admin" class="stage-panel"><h2>Listing</h2><div class="rows"><label>Status<select name="status">${['draft','live','suspended'].map(s => `<option value="${s}" ${s === shop.status ? 'selected' : ''}>${{draft: 'Draft (hidden)', live: 'Live', suspended: 'Suspended (hidden)'}[s]}</option>`).join('')}</select></label><label>Sort order<input name="sort" type="number" step="1" value="${esc(shop.sort_order)}"></label></div><p class="dash-note">Going live for the first time starts the commission clock (${esc(shop.commission_free_days)} days free). ${shop.commission_live_at ? `Commission start: ${esc(when(shop.commission_live_at))}.` : 'Commission start: not set.'}</p><button>Save listing settings</button></form>
      <div class="stage-panel"><h2>Storefront</h2><p>${sampleDelivery(shop) ? '<span class="stage-warning">Sample delivery estimates.</span> ' : ''}Returns: <strong>${returns}</strong>.</p><p class="dash-note">Name, description, delivery times, payment and returns are edited on the storefront, where you see them as buyers do.</p><a class="finds-btn" href="#/shop/${encodeURIComponent(shop.id)}">Open and edit storefront</a></div>
      <div class="stage-panel"><h2>Seller login</h2>${shop.owner_id ? `<p>${owner ? `${esc(owner.email)} · last sign-in ${esc(when(owner.last_sign_in_at))}` : 'Attached'}</p>${owner?.role === 'seller' ? '<button type="button" class="danger" id="renew-invite">Generate copyable seller link</button><button type="button" class="danger" id="test-reset">Send password reset email</button>' : '<p class="stage-warning">Owner is not a seller account. Review the assignment before inviting a seller.</p>'}` : '<label>Seller email to attach<input id="attach-email" type="email" required placeholder="seller@example.com"></label><button type="button" class="danger" id="attach-seller">Attach seller and generate invite link</button>'}<div id="invite-result" role="status"></div></div>`;
  }
  function bindShop(root, ctx, page) {
    const shop = ctx.shop; if (!shop) return;
    const af = root.querySelector('#shop-admin');
    if (af) af.onsubmit = async e => { e.preventDefault(); const {error} = await c.rpc('admin_save_shop', {p_shop: shop.id, p_status: af.elements.status.value, p_trust: shop.trust_level, p_sort: Number(af.elements.sort.value)}); if (error) fail(error); else say('Listing settings saved.'); render(root, 'dashboard', page); };
    const out = root.querySelector('#invite-result');
    const showLink = (text, link) => { out.innerHTML = `<p>${esc(text)}</p><label>Link<input readonly value="${esc(link)}"></label><button type="button">Copy link</button>`; out.querySelector('button').onclick = async () => { await navigator.clipboard.writeText(link); out.querySelector('button').textContent = 'Copied'; }; };
    const invoke = async (button, body) => { button.disabled = true; try { const {data, error} = await c.functions.invoke('invite-seller', {body}); if (error || data?.error) throw error || new Error(data.error); return data; } finally { button.disabled = false; } };
    const renew = root.querySelector('#renew-invite'); if (renew) renew.onclick = async () => { try { const d = await invoke(renew, {action: 'regenerate', shopId: shop.id}); showLink('Copy this sign-in link and send it to the seller privately.', d.inviteLink); } catch { out.textContent = 'Could not generate a link. Try again.'; } };
    const reset = root.querySelector('#test-reset'); if (reset) reset.onclick = async () => { if (!await ask('Send a password reset email?', 'The seller gets an email with a link to set a new password.', 'Send email')) return; try { await invoke(reset, {action: 'test-reset', shopId: shop.id}); out.textContent = 'Reset request accepted by the email service; delivery is not guaranteed.'; } catch (err) { out.textContent = cleanError(err); } };
    const attach = root.querySelector('#attach-seller'); if (attach) attach.onclick = async () => { const email = root.querySelector('#attach-email'); if (!email.value || !email.validity.valid) { email.reportValidity(); return; } try { const d = await invoke(attach, {action: 'attach-orphan', shopId: shop.id, email: email.value.trim()}); showLink('Seller attached. No email was sent. Copy this link now.', d.inviteLink); } catch (err) { out.textContent = cleanError(err); } };
  }

  // ---------- Admin pages ----------
  function sellersPage(ctx) {
    const count = (id, f) => ctx.allProducts.filter(p => p.shop_id === id && f(p)).length;
    return `<div class="stage-panel"><h2>Shops <small class="dash-count">${ctx.allShops.length}</small></h2><div class="stage-table"><table><thead><tr><th>Shop</th><th>Status</th><th>Seller</th><th>Live pieces</th><th>Commission start</th><th></th></tr></thead><tbody>${ctx.allShops.map(s => { const owner = ctx.accounts.find(a => a.id === s.owner_id); return `<tr><td><strong>${esc(s.name)}</strong></td><td><span class="order-badge shop-${esc(s.status)}">${esc(s.status)}</span></td><td>${owner ? esc(owner.email) : '<span class="dash-reject">No login attached</span>'}</td><td>${count(s.id, p => p.listing_status === 'published')}</td><td>${s.commission_live_at ? esc(when(s.commission_live_at)) : s.status === 'live' ? '<span class="dash-reject">Not set</span>' : '—'}</td><td><button type="button" data-manage="${esc(s.id)}">Manage</button></td></tr>`; }).join('')}</tbody></table></div></div>
      <details class="stage-panel dash-invite"${ctx.allShops.length ? '' : ' open'}><summary><h2>Invite a seller</h2><span>New sellers get a login and a draft shop</span></summary><form id="invite-form"><p class="dash-note">Creates the seller login and a draft shop. The shop stays hidden until you set it live on its Shop page.</p><div class="rows"><label>Seller email<input name="email" type="email" required></label><label>Shop name<input name="shopName" required maxlength="120"></label></div>${deliveryMarkup()}<label class="dash-check"><input type="checkbox" name="acceptsReturns"> The shop accepts returns</label><p class="dash-note">Leave it empty if you don’t know yet: the seller is asked when they first open their dashboard.</p><label class="dash-check"><input type="checkbox" name="sendEmail" checked> Send invite email</label><button>Create seller and invite</button><p class="dash-note">If the box is unchecked, no email is sent and you get a copyable invite link instead.</p></form></details>
      <div class="stage-panel"><h2>Accounts</h2><p class="dash-note">${ctx.accounts.filter(a => a.role === 'buyer').length} buyer accounts · ${ctx.accounts.filter(a => a.role === 'seller').length} sellers · ${ctx.accounts.filter(a => a.role === 'admin').length} admins</p><details><summary>Show sellers and admins</summary><ul>${ctx.accounts.filter(a => a.role !== 'buyer').map(a => `<li>${esc(a.email)} — ${esc(a.role)} · last sign-in ${esc(when(a.last_sign_in_at))}</li>`).join('')}</ul></details></div>`;
  }
  function bindSellers(root, ctx, page) {
    root.querySelectorAll('[data-manage]').forEach(b => b.onclick = () => { selectedShop = b.dataset.manage; location.hash = `#/dashboard/shop/${encodeURIComponent(b.dataset.manage)}`; });
    const invite = root.querySelector('#invite-form'); if (!invite) return;
    attachRows(invite);
    invite.onsubmit = async e => {
      e.preventDefault(); const f = e.currentTarget; const sendEmail = f.sendEmail.checked;
      if (sendEmail && !await ask('Send the invitation?', `An invite email goes to ${f.email.value}.`, 'Send invite')) return;
      const button = f.querySelector('button:not([type])'); button.disabled = true;
      try {
        const {data, error} = await c.functions.invoke('invite-seller', {body: {email: f.email.value, shopName: f.shopName.value, deliveryTimes: deliveryValues(f), otherCitiesDays: f.otherCitiesDays.value, acceptsReturns: f.acceptsReturns.checked || null, sendEmail}});
        if (error) throw error; if (data.error) throw new Error(data.error);
        say(data.emailSent ? 'Invite email sent. The new shop is a draft until you set it live.' : ('Email not sent' + (data.emailError ? `: ${data.emailError}` : '.') + '\nCopy this invite link: ' + data.inviteLink));
      } catch (err) { fail(err); }
      render(root, 'dashboard', page);
    };
  }
  function activityPage(ctx) {
    const shopName = id => ctx.allShops.find(s => s.id === id)?.name || '';
    const items = [
      ...ctx.activity.map(a => ({at: a.occurred_at, kind: a.kind, text: `${shopName(a.shop_id) ? shopName(a.shop_id) + ': ' : ''}${a.message}`, who: ctx.accounts.find(x => x.id === a.actor_id)?.email || (a.actor_id ? 'User' : 'System')})),
      ...ctx.events.map(e => ({at: e.occurred_at, kind: 'order', text: `${ctx.orders.find(o => o.id === e.order_id)?.order_number || 'Order'}: ${e.message}`, who: e.actor})),
      ...ctx.logs.map(l => ({at: l.changed_at, kind: 'stock', text: `${l.product_name}: ${saleLabels[l.old_status] || l.old_status} → ${saleLabels[l.new_status] || l.new_status}`, who: l.actor}))
    ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 300);
    return items.length ? `<ol class="dash-feed">${items.map(i => `<li><span class="dash-feed-time">${esc(when(i.at))}</span><span class="dash-tag">${esc(i.kind)}</span> <span dir="auto">${esc(i.text)}</span> <small>— ${esc(i.who)}</small></li>`).join('')}</ol><p class="dash-note">Latest 300 events.</p>` : '<p class="dash-empty">No activity yet.</p>';
  }
  function settingsPage(ctx) {
    const s = ctx.settings || {};
    const num = (k, label, hint, min, max) => `<label>${label}<input name="${k}" type="number" min="${min}" max="${max}" step="1" required value="${esc(s[k])}"><small>${hint}</small></label>`;
    return `<form id="settings-form"><h2>Ordering</h2><label class="dash-check"><input type="checkbox" name="ordering_open" ${s.ordering_open !== false ? 'checked' : ''}> Take new orders. Turn this off for a preview: buyers can still browse, save and follow, and existing orders carry on as normal.</label><h2>Orders</h2><div class="rows">
      ${num('protection_days', 'Buyer protection (days)', 'After delivery, before the order completes on its own.', 1, 30)}
      ${num('presumed_delivery_buffer_days', 'Presumed delivery buffer (days)', 'Added to the delivery estimate for shipped orders.', 0, 30)}
      ${num('preparing_overdue_days', 'Not in transit after (days)', 'Notifies the seller and you once; nothing is cancelled.', 1, 60)}
      ${num('cancel_request_escalate_hours', 'Cancellation request escalation (hours)', 'After this, unanswered requests are flagged for you.', 1, 720)}
      ${num('max_active_orders_per_phone', 'Open orders per phone', 'Limits how many pieces one phone can reserve at once.', 1, 20)}
      </div><h2>Emails</h2><label class="dash-check"><input type="checkbox" name="email_buyers" ${s.email_buyers !== false ? 'checked' : ''}> Email buyers their order confirmation and every update</label><label class="dash-check"><input type="checkbox" name="email_sellers" ${s.email_sellers !== false ? 'checked' : ''}> Email sellers about cancellation requests, reported problems and returns. New orders always appear in their dashboard instead.</label><button>Save settings</button></form>`;
  }
  function bindSettings(root, page) {
    const f = root.querySelector('#settings-form'); if (!f) return;
    f.onsubmit = async e => { e.preventDefault(); const p = {}; ['protection_days','presumed_delivery_buffer_days','preparing_overdue_days','cancel_request_escalate_hours','max_active_orders_per_phone'].forEach(k => { p[k] = Number(f.elements[k].value); }); p.email_buyers = f.elements.email_buyers.checked; p.email_sellers = f.elements.email_sellers.checked; p.ordering_open = f.elements.ordering_open.checked; const {error} = await c.rpc('admin_save_settings', {p}); if (error) fail(error); else { window.FINDS_INVALIDATE?.(); say('Settings saved.'); } render(root, 'dashboard', page); };
  }
  function emailHealth(ctx) {
    const week = (ctx.emails || []).filter(e => Date.now() - Date.parse(e.created_at) < 7 * 86400000);
    const count = k => week.filter(e => e.status === k).length, failed = week.filter(e => e.status === 'failed');
    return `<p>Order emails, last 7 days: ${count('sent')} sent · ${count('pending') + count('sending')} queued · ${failed.length} failed · ${count('skipped')} not sent</p>${failed.length ? `<p class="stage-warning">Latest failure: ${esc(failed[0].last_error)}</p>` : ''}`;
  }
  async function adminsPage(ctx) {
    const [{data: list, error}, {data: me}] = await Promise.all([c.rpc('admin_list_admins'), c.from('profiles').select('is_owner').eq('id', ctx.session.user.id).maybeSingle()]);
    if (error) return `<p class="message is-error">${esc(cleanError(error))}</p>`;
    ctx.isOwner = !!me?.is_owner;
    return `<div class="stage-panel"><h2>Admins</h2><p class="dash-note">The same login works here and in the Finds Importer app. ${ctx.isOwner ? 'You’re the owner: you can invite and remove admins.' : 'Only the Finds owner can invite or remove admins.'}</p>
      <ul class="admin-list">${list.map(a => `<li><strong>${esc(a.full_name || a.email)}</strong> ${esc(a.email)} · ${a.is_owner ? 'Owner' : 'Admin'} · ${a.last_sign_in_at ? 'last sign-in ' + esc(when(a.last_sign_in_at)) : 'invited, not signed in yet'} ${ctx.isOwner && !a.is_owner ? `<button type="button" data-admin-link="${esc(a.id)}" data-email="${esc(a.email)}">New password link</button> <button type="button" class="danger" data-revoke="${esc(a.id)}" data-email="${esc(a.email)}">Remove access</button>` : ''}</li>`).join('')}</ul><div id="admin-link-result" role="status"></div></div>
      ${ctx.isOwner ? `<div class="stage-panel"><h2>Invite an admin</h2><p class="dash-note">They get a link to choose a password. Admins can see all orders, buyers’ details and money. The email must not already have a Finds account.</p><form id="invite-admin"><label>Email<input name="email" type="email" required></label><label>Name (optional)<input name="name" maxlength="120"></label><button>Create admin invite</button></form><div id="admin-invite-result" role="status"></div></div>` : ''}`;
  }
  function bindAdmins(root, ctx, page) {
    root.querySelectorAll('[data-revoke]').forEach(b => b.onclick = async () => {
      if (!await ask('Remove admin access?', `${b.dataset.email} loses admin access straight away, here and in the Finds Importer. Their account becomes an ordinary buyer account.`, 'Remove access', true)) return;
      b.disabled = true;
      const {error} = await c.rpc('owner_revoke_admin', {p_user: b.dataset.revoke});
      if (error) fail(error); else say('Admin access removed.');
      render(root, 'dashboard', page);
    });
    const showLink = (out, text, link, id) => {
      out.innerHTML = `<p class="message">${esc(text)}</p><label>Link<input readonly value="${esc(link)}" id="${id}"></label><button type="button" id="${id}-copy">Copy link</button>`;
      root.querySelector(`#${id}-copy`).onclick = async () => { const i = root.querySelector(`#${id}`); try { await navigator.clipboard.writeText(i.value); } catch { i.select(); document.execCommand('copy'); } root.querySelector(`#${id}-copy`).textContent = 'Copied'; };
    };
    const fnProblem = async (data, error) => { let problem = data?.error; if (error && !problem) { try { problem = (await error.context.json()).error; } catch { problem = cleanError(error); } } return problem; };
    root.querySelectorAll('[data-admin-link]').forEach(b => b.onclick = async () => {
      if (!await ask('Make a new password link?', `Use this when ${b.dataset.email} lost their link or it says it has expired. The new link lets them choose a password.`, 'Make link')) return;
      b.disabled = true;
      const out = root.querySelector('#admin-link-result');
      const {data, error} = await c.functions.invoke('invite-seller', {body: {action: 'admin-link', userId: b.dataset.adminLink}});
      b.disabled = false;
      const problem = await fnProblem(data, error);
      if (problem) { out.innerHTML = `<p class="message is-error">${esc(problem)}</p>`; return; }
      showLink(out, `New password link for ${b.dataset.email}. Send it to them; it opens the Finds website, where they choose a password.`, data.inviteLink, 'admin-new-link');
    });
    const f = root.querySelector('#invite-admin');
    if (f) f.onsubmit = async e => {
      e.preventDefault();
      const email = f.email.value.trim().toLowerCase(), out = root.querySelector('#admin-invite-result');
      if (!await ask('Invite this admin?', `${email} will be able to manage everything on Finds once they set a password.`, 'Create invite')) return;
      const b = f.querySelector('button'); b.disabled = true;
      const {data, error} = await c.functions.invoke('invite-seller', {body: {action: 'invite-admin', email, fullName: f.name.value.trim()}});
      b.disabled = false;
      const problem = await fnProblem(data, error);
      if (problem) { out.innerHTML = `<p class="message is-error">${esc(problem)}</p>`; return; }
      showLink(out, `Admin invite ready for ${email}. Send them this link; it lets them choose a password.`, data.inviteLink, 'admin-invite-link');
      f.reset();
    };
  }
  async function systemPage(ctx) {
    let system = null, sender = 'unknown';
    try { const r = await c.rpc('finds_system_check'); if (r.error) throw r.error; system = r.data; } catch (err) { fail(err); }
    try { const r = await c.functions.invoke('invite-seller', {body: {action: 'sender-status'}}); if (!r.error) sender = r.data?.senderStatus || 'unknown'; } catch {}
    const senderLabels = {custom_smtp_configured: 'Custom SMTP configured (delivery not verified)', hook_configured: 'Email hook configured (delivery not verified)', default_restricted: 'Supabase default sender (team addresses only)', unknown: 'Unknown — check read-only management token and Auth email settings'};
    return `<div class="stage-panel"><p>Last keep-alive: ${esc(system?.keepAlive ? new Date(system.keepAlive).toLocaleString() : 'Not recorded')}</p><p>Last order timer run: ${esc(system?.expiryRun ? new Date(system.expiryRun).toLocaleString() : 'Not recorded')} · ${esc(system?.expiryStatus || 'unknown')}</p><p>Invite and account email sender: ${esc(senderLabels[sender] || senderLabels.unknown)}</p><p>A scheduled workflow can be checked in GitHub Actions; a run may be delayed on the free tier.</p>${emailHealth(ctx)}<button type="button" id="test-alert">Send test Telegram alert</button><p id="alert-result" role="status"></p></div>`;
  }
  function bindSystem(root) {
    const alertButton = root.querySelector('#test-alert');
    if (alertButton) alertButton.onclick = async () => { alertButton.disabled = true; const out = root.querySelector('#alert-result'); try { const {data, error} = await c.functions.invoke('orders', {body: {action: 'test-alert'}}); if (error) throw error; out.textContent = data.sent ? 'Test alert sent.' : (data.reason || 'Alert failed. Check the server configuration.'); } catch { out.textContent = 'Test alert failed. Check the server configuration.'; } finally { alertButton.disabled = false; } };
  }
  // ---------- Notifications ----------
  function notificationsPage(ctx) {
    const list = ctx.notes || [], unread = list.filter(n => !n.read_at).length;
    return `<div class="dash-row dash-split"><p class="dash-lead">${unread ? `${unread} unread` : 'You’re all caught up.'}</p>${unread ? '<button type="button" id="read-all">Mark all as read</button>' : ''}</div>
      ${list.length ? `<ol class="notification-list dash-notes">${list.map(n => `<li class="notification${n.read_at ? '' : ' is-unread'}"><a href="${esc(n.link || '#/dashboard/notifications')}" data-note="${n.id}"><span class="notification-title">${esc(n.title)}</span>${n.body ? `<span class="notification-body">${esc(n.body)}</span>` : ''}<span class="notification-time">${esc(when(n.created_at))}</span></a></li>`).join('')}</ol><p class="dash-note">Showing the latest ${list.length}. Each one opens what it’s about.</p>` : '<p class="dash-empty">No notifications yet. New orders and updates appear here.</p>'}`;
  }
  function bindNotifications(root, page) {
    const sync = () => window.FINDS_NOTIFY?.refresh?.();
    root.querySelector('#read-all')?.addEventListener('click', async e => { e.target.disabled = true; await c.rpc('mark_notifications_read', {p_ids: null}); sync(); render(root, 'dashboard', page); });
    root.querySelectorAll('[data-note]').forEach(a => a.addEventListener('click', () => { if (a.closest('.is-unread')) c.rpc('mark_notifications_read', {p_ids: [Number(a.dataset.note)]}).then(sync); }));
  }
  const unreadLine = ctx => { const n = (ctx.notes || []).filter(x => !x.read_at); return n.length ? `<a class="dash-unread" href="#/dashboard/notifications"><span class="dash-count">${n.length}</span><span><strong>${esc(n[0].title)}</strong>${n.length > 1 ? ` and ${n.length - 1} more unread` : ''}</span><span aria-hidden="true">→</span></a>` : ''; };

  function pipeline(list, title) {
    const keys = ['confirmed', 'preparing', 'shipped', 'delivered', 'disputed', 'completed'];
    const counts = keys.map(k => [k, list.filter(o => o.status === k).length]).filter(([, n]) => n);
    const total = counts.reduce((t, [, n]) => t + n, 0);
    if (!total) return '';
    return `<section class="pipeline" aria-labelledby="pipeline-title"><div class="pipeline-head"><h2 id="pipeline-title">${title}</h2><p>${total} order${total === 1 ? '' : 's'}, not counting cancelled or returned</p></div>
      <div class="pipeline-bar" role="img" aria-label="${counts.map(([k, n]) => `${n} ${orderLabels[k].toLowerCase()}`).join(', ')}">${counts.map(([k, n]) => `<span style="--n:${n};--c:${statusColors[k]}"></span>`).join('')}</div>
      <ul class="pipeline-legend">${counts.map(([k, n]) => `<li><a href="#/dashboard/orders" data-goto-filter="${k === 'completed' ? 'completed' : 'active'}"><i style="--c:${statusColors[k]}"></i>${orderLabels[k]} <b>${n}</b></a></li>`).join('')}</ul></section>`;
  }
  function overviewPage(ctx) {
    const o = ctx.orders, stat = (n, label, href, hot = false) => `<a class="dash-stat${n === 0 ? ' is-zero' : hot ? ' is-hot' : ''}" href="${href}"><strong>${n}</strong><span>${label}</span></a>`;
    const owed = n => n < 0 ? `Credit ${money(-n)}` : money(n);
    if (ctx.admin) {
      const liveNoStart = ctx.allShops.filter(s => s.status === 'live' && !s.commission_live_at);
      const escalated = o.filter(x => x.cancel_request_status === 'open' && hoursSince(x.cancel_requested_at) > (ctx.settings?.cancel_request_escalate_hours || 24));
      const attention = o.filter(x => x.status === 'disputed' || escalated.includes(x));
      const totalOwed = (ctx.balances || []).reduce((t, b) => t + Math.max(0, Number(b.balance)), 0);
      return `${unreadLine(ctx)}<div class="dash-stats">${stat(o.filter(x => x.status === 'disputed').length, 'problems reported', '#/dashboard/orders', true)}${stat(o.filter(x => activeStatuses.includes(x.status)).length, 'orders in progress', '#/dashboard/orders')}${stat(ctx.paymentsToConfirm || 0, 'payments to confirm', '#/dashboard/commissions', true)}<a class="dash-stat${totalOwed ? '' : ' is-zero'}" href="#/dashboard/commissions"><strong class="is-money">${money(totalOwed)}</strong><span>Commission Fees</span></a>${stat(ctx.allShops.filter(s => s.status === 'live').length, 'live shops', '#/dashboard/sellers')}</div>
        ${liveNoStart.length ? `<p class="stage-warning">Live shops without a commission start date: <span dir="auto">${liveNoStart.map(s => esc(s.name)).join(', ')}</span>. Set it on the Commissions page.</p>` : ''}
        ${pipeline(o, 'Orders across Finds')}
        <h2>Orders to watch</h2><p class="dash-note">Reported problems and unanswered cancellation requests. The buyer and the seller settle these; you can follow along.</p>${attention.length ? attention.map(x => orderCard(x, ctx)).join('') : '<p class="dash-empty">Nothing to watch right now.</p>'}`;
    }
    const todo = o.filter(x => x.status === 'confirmed' || x.cancel_request_status === 'open' || x.status === 'disputed');
    const bal = Number((ctx.balances || []).find(b => b.shop_id === ctx.shop?.id)?.balance || 0);
    const askReturns = ctx.shop && ctx.shop.accepts_returns == null ? `<div class="dash-callout returns-ask"><strong>Do you accept returns?</strong><p>Buyers see your answer on your storefront, next to the delivery times. Until you answer, they see that you don’t accept returns. You can change it any time when you edit your storefront.</p><div class="dash-row"><button type="button" data-returns="true">Yes, I accept returns</button><button type="button" class="danger" data-returns="false">No returns</button></div></div>` : '';
    return `${ctx.shop?.status === 'draft' ? '<p class="dash-note">Your shop is a draft and not visible to buyers yet. Add pieces now; Finds will set your shop live.</p>' : ''}${askReturns}${unreadLine(ctx)}
      <div class="dash-stats">${stat(o.filter(x => x.status === 'confirmed').length, 'new orders to send', '#/dashboard/orders', true)}${stat(o.filter(x => ['preparing','shipped','delivered'].includes(x.status)).length, 'orders in progress', '#/dashboard/orders')}${stat(ctx.products.filter(p => p.listing_status === 'published' && p.status === 'available').length, 'pieces for sale', '#/dashboard/products')}${stat(o.filter(x => x.status === 'completed').length, 'completed sales', '#/dashboard/balance')}${ctx.audience ? stat(ctx.audience.followers, ctx.audience.followers === 1 ? 'Follower' : 'Followers', '#/dashboard/stats') : ''}<a class="dash-stat${bal > 0 ? '' : ' is-zero'}" href="#/dashboard/balance"><strong class="is-money">${owed(bal)}</strong><span>${bal < 0 ? 'credit with Finds' : 'Commission Fees'}</span></a></div>
      ${pipeline(o, 'Where your orders are')}
      <h2>To do</h2>${todo.length ? todo.map(x => orderCard(x, ctx)).join('') : '<p class="dash-empty">You’re all caught up.</p>'}`;
  }

  // ---------- Your account ----------
  function accountPage(ctx) {
    const role = ctx.admin ? 'admin' : 'seller';
    const who = `<article class="stage-panel"><h2>Login</h2><p>Signed in as <strong>${esc(ctx.session.user.email)}</strong>, ${ctx.isOwner ? 'the Finds owner' : ctx.admin ? 'a Finds admin' : 'a seller'}.</p></article>
      <article class="stage-panel"><h2>Change password</h2><form id="change-password" class="dash-password"><p class="dash-note">Enter your current password first. Your other signed-in devices, including the Finds Importer, are signed out.</p>${window.FINDS_SECURITY.passwordFields()}<button type="submit">Change password</button><p class="form-feedback" role="status"></p></form></article>`;
    if (ctx.isOwner) return who + '<article class="stage-panel"><h2>Delete account</h2><p>The owner account can’t be deleted. It is the only account that can add and remove admins.</p></article>';
    const open = ctx.admin ? [] : ctx.orders.filter(o => !['completed', 'returned', 'cancelled'].includes(o.status));
    const owed = ctx.admin ? 0 : ctx.balances.filter(b => ctx.shops.some(s => s.id === b.shop_id)).reduce((t, b) => t + Number(b.balance || 0), 0);
    const blockers = [open.length ? `You have ${open.length} open order${open.length === 1 ? '' : 's'}. <a href="#/dashboard/orders">Finish or cancel ${open.length === 1 ? 'it' : 'them'}</a> first.` : '', owed > 0 ? `You have ${money(owed)} in Commission Fees to pay. <a href="#/dashboard/balance">Pay it</a> and wait for Finds to confirm it.` : ''].filter(Boolean);
    return who + `<article class="stage-panel account-delete">${window.FINDS_SECURITY.deleteSection(role, blockers)}</article>`;
  }
  function bindAccount(root) {
    window.FINDS_SECURITY.bindPassword(root.querySelector('#change-password'));
    window.FINDS_SECURITY.bindDelete(root, () => { selectedShop = ''; say('Your account has been deleted.'); location.hash = '#/dashboard'; });
  }

  // ---------- Data and routing ----------
  // The dashboard's data is kept for the session, one copy per signed-in person. Switching pages paints
  // straight from it, then checks for changes made elsewhere (the Importer, another tab, a buyer) in the
  // background. It is fetched again after any change made from the site (FINDS_WRITES counts them). The page
  // is repainted only if something changed and nobody is typing or editing. "Loading your dashboard…" shows
  // only on the very first load.
  const FRESH_MS = 2000;
  let cache = null, seq = 0, typing = false, bodies = new Map();
  async function load(session) {
    const uid = session.user.id;
    const [{data: profile, error: profileError}, allShops] = await Promise.all([
      c.from('profiles').select('role,is_owner').eq('id', uid).maybeSingle(),
      allRows(c.from('shops').select('*').order('sort_order').order('name'))]);
    if (profileError) throw profileError;
    if (!profile || profile.role === 'buyer') return {uid, buyer: true};
    const admin = profile.role === 'admin', writes = window.FINDS_WRITES;
    const shops = admin ? allShops : allShops.filter(s => s.owner_id === uid);
    const none = Promise.resolve({data: null, count: 0});
    const [settingsR, orders, allProducts, events, notesR, balancesR, sentR, unreadR, audiences, adminData] = await Promise.all([
      c.from('finds_order_settings').select('*').maybeSingle(),
      allRows(c.from('orders').select('*').order('created_at', {ascending: false})),
      allRows(c.from('products').select('*').order('updated_at', {ascending: false})),
      allRows(c.from('finds_order_events').select('*').order('occurred_at')),
      c.from('finds_notifications').select('*').order('id', {ascending: false}).limit(100),
      c.rpc('finds_commission_balances'),
      admin ? c.from('finds_commission_payments').select('id', {count: 'exact', head: true}).eq('status', 'Sent') : none,
      c.from('finds_messages').select('id', {count: 'exact', head: true}).is('read_at', null).eq('from_admin', !admin),
      admin ? Promise.resolve([]) : Promise.all(shops.map(s => c.rpc('shop_audience', {p_shop: s.id}).then(r => [s.id, r.data || null]))),
      admin ? Promise.all([allRows(c.rpc('admin_accounts')), allRows(c.from('finds_activity').select('*').order('occurred_at', {ascending: false})), allRows(c.rpc('admin_status_log')), allRows(c.from('finds_emails').select('*').order('id', {ascending: false}))]) : Promise.resolve(null)]);
    const data = {uid, admin, isOwner: !!profile.is_owner, allShops, shops, settings: settingsR.data, orders: admin ? orders : orders.filter(o => shops.some(s => s.id === o.shop_id)), allProducts, events, notes: notesR.data || [], balances: balancesR.data || [], paymentsToConfirm: sentR.count || 0, unreadMessages: unreadR.error ? 0 : unreadR.count || 0, audiences: Object.fromEntries(audiences)};
    if (adminData) { const [accounts, activity, logs, emails] = adminData; Object.assign(data, {accounts, activity, logs, emails}); }
    return {uid, data, writes, at: Date.now(), sig: JSON.stringify(data)};
  }
  function context(session, d, page) {
    if (!d.shops.some(s => s.id === selectedShop)) selectedShop = d.shops[0]?.id || '';
    const shop = d.shops.find(s => s.id === selectedShop);
    const ctx = {...d, session, shop, audience: shop ? d.audiences[shop.id] || null : null};
    ctx.products = shop ? d.allProducts.filter(p => p.shop_id === shop.id) : [];
    const unread = ctx.notes.filter(n => !n.read_at).length;
    ctx.badges = d.admin
      ? {orders: ctx.orders.filter(o => o.status === 'disputed').length, notifications: unread, messages: d.unreadMessages}
      : {orders: ctx.orders.filter(o => o.status === 'confirmed' || o.cancel_request_status === 'open').length, notifications: unread, messages: d.unreadMessages};
    return ctx;
  }
  function headerBadge(ctx) {
    const nav = document.querySelector('[data-nav="dashboard"]');
    if (!nav) return;
    nav.querySelector('.waiting-count')?.remove();
    const n = (ctx.admin ? 0 : ctx.badges.orders) + ctx.badges.messages;
    if (!n) return;
    const b = document.createElement('span'); b.className = 'waiting-count'; b.textContent = String(n); b.setAttribute('aria-label', `${n} need attention`); nav.appendChild(b);
  }
  // Pages whose body needs its own request; the rest are drawn from the cached data alone.
  const asyncPages = ['reviews', 'stats', 'admins', 'system-check', 'messages'];
  async function bodyFor(ctx, page, focus) {
    if (page === 'orders') return ordersPage(ctx);
    if (page === 'products') {
      if (ctx.admin && ctx.shop && !ctx.audience) { const {data} = await c.rpc('shop_audience', {p_shop: ctx.shop.id}); ctx.audience = data || null; }
      ctx.showShopCol = false; return productsPage(ctx);
    }
    if (page === 'shop') return shopPage(ctx) + (ctx.admin && ctx.shop ? await window.FINDS_REVIEWS.verifyPanel(ctx.shop) : '');
    if (page === 'sellers') return sellersPage(ctx);
    if (page === 'activity') return activityPage(ctx);
    if (page === 'admins') return adminsPage(ctx);
    if (page === 'reviews') return window.FINDS_REVIEWS.dashboardPage(ctx);
    if (page === 'stats') return window.FINDS_STATS.dashboardPage(ctx);
    if (page === 'messages') return window.FINDS_MESSAGES.page(ctx, focus);
    if (page === 'settings') return settingsPage(ctx);
    if (page === 'system-check') return systemPage(ctx);
    if (page === 'notifications') return notificationsPage(ctx);
    if (page === 'account') return accountPage(ctx);
    return overviewPage(ctx);
  }
  function bindPage(root, ctx, route, page) {
    const again = (m, e) => { say(m, e); render(root, route, page, currentFocus); };
    bindShell(root, ctx, page);
    bindOrders(root, ctx, page);
    if (page === 'orders') bindOrderFilters(root, page);
    if (page === 'products') bindProducts(root, ctx, page);
    if (page === 'shop') { bindShop(root, ctx, page); if (ctx.admin && ctx.shop) window.FINDS_REVIEWS.bindVerify(root, ctx.shop, again); }
    if (page === 'stats') window.FINDS_STATS.bindDashboard(root, () => render(root, route, page));
    if (page === 'reviews') window.FINDS_REVIEWS.bindDashboard(root, again);
    if (page === 'messages') window.FINDS_MESSAGES.bind(root, again);
    if (page === 'sellers') bindSellers(root, ctx, page);
    if (page === 'settings') bindSettings(root, page);
    if (page === 'admins') bindAdmins(root, ctx, page);
    if (page === 'system-check') bindSystem(root);
    if (page === 'notifications') bindNotifications(root, page);
    if (page === 'account') bindAccount(root);
    if (page === '') root.querySelectorAll('[data-returns]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      const yes = b.dataset.returns === 'true';
      const {error} = await c.rpc('seller_set_returns', {p_shop: ctx.shop.id, p_accepts: yes});
      if (error) fail(error); else say(yes ? 'Saved: you accept returns. Buyers see it on your storefront.' : 'Saved: no returns. Buyers see it on your storefront.');
      render(root, route, page);
    });
  }
  let currentFocus = '';
  // Draws one page from loaded data. Pages that need their own request show the shell at once,
  // with the last version of that page (not clickable) until the new one arrives.
  async function paint(root, session, entry, route, page, focus, my) {
    const ctx = context(session, entry.data, page);
    headerBadge(ctx);
    const tabs = [...navTabs(ctx.admin).map(t => t[0]), 'account', ...(ctx.admin ? ['shop'] : [])];
    if (!tabs.includes(page)) page = '';
    if (page === 'shop' && focus && ctx.shops.some(s => s.id === focus)) { selectedShop = focus; ctx.shop = ctx.shops.find(s => s.id === focus); }
    const target = page === 'orders' && focus ? ctx.orders.find(o => o.order_number === focus) : null;
    if (target) { orderFilter = 'all'; orderShopFilter = ''; }
    if ((ctx.admin && page === 'commissions') || (!ctx.admin && page === 'balance')) {
      root.innerHTML = shell(ctx, page, '<div id="stage4-root"></div>');
      bindShell(root, ctx, page);
      return window.FINDS_STAGE4.render(root.querySelector('#stage4-root'), {client: c, admin: ctx.admin, shops: ctx.allShops, shop: ctx.shop, orders: ctx.orders, notice: '', refresh: (message, isError = false) => { say(message, isError); render(root, route, page); }});
    }
    const key = `${page}|${focus}|${selectedShop}`;
    let body;
    if (asyncPages.includes(page) || (page === 'shop' && ctx.admin) || (page === 'products' && ctx.admin && !ctx.audience)) {
      const waiting = bodies.get(key);
      root.innerHTML = shell(ctx, page, `<div class="dash-pending" inert aria-busy="true">${waiting || window.FINDS_LOADER('Loading…')}</div>`);
      body = await bodyFor(ctx, page, focus);
      if (my !== seq) return;
      bodies.set(key, body);
    } else body = await bodyFor(ctx, page, focus);
    if (my !== seq) return;
    typing = false;
    root.innerHTML = shell(ctx, page, body);
    bindPage(root, ctx, route, page);
    const card = target && root.querySelector(`.dash-order[data-order="${target.id}"]`);
    if (card) { card.classList.add('is-focused'); card.tabIndex = -1; card.scrollIntoView({block: 'center'}); card.focus({preventScroll: true}); }
  }
  const busy = root => typing || editing || document.querySelector('dialog[open]') || root.contains(document.activeElement) && document.activeElement.matches('input, textarea, select');
  async function render(root, route = 'dashboard', page = '', focus = '') {
    if (page === 'status-log') page = 'activity';
    currentFocus = focus;
    const my = ++seq;
    if (!root.dataset.dashWatch) { root.dataset.dashWatch = '1'; root.addEventListener('input', () => { typing = true; }); }
    const {data: {session}, error: sessionError} = await c.auth.getSession();
    if (my !== seq) return;
    if (route === 'set-password') return passwordPage(root, session);
    if (sessionError || !session) { cache = null; bodies.clear(); return loginPage(root); }
    if (cache && cache.uid !== session.user.id) { cache = null; bodies.clear(); }
    const showing = !!root.querySelector('.stage-dashboard:not(.is-solo)');
    const fresh = cache && cache.writes === window.FINDS_WRITES;
    try {
      if (fresh) {
        await paint(root, session, cache, route, page, focus, my);
        if (Date.now() - cache.at > FRESH_MS) {
          const before = cache.sig;
          load(session).then(next => {
            if (next.buyer) return;
            cache = next;
            if (my === seq && next.sig !== before && !busy(root)) paint(root, session, next, route, page, focus, my);
          }, () => {});
        }
        return;
      }
      if (!showing) root.innerHTML = `<section class="stage-dashboard is-solo" aria-busy="true">${window.FINDS_LOADER('Loading your dashboard…')}</section>`;
      else root.querySelector('.stage-dashboard')?.setAttribute('aria-busy', 'true');
      const next = await load(session);
      if (my !== seq) return;
      if (next.buyer) { cache = null; location.hash = '#/account'; return; }
      cache = next;
      await paint(root, session, cache, route, page, focus, my);
    } catch (err) {
      if (my !== seq) return;
      root.innerHTML = `<section class="stage-dashboard"><h1>Dashboard unavailable</h1><p class="message is-error">${esc(cleanError(err))}</p><button type="button" id="retry">Try again</button><button type="button" class="danger" id="signout">Sign out</button></section>`;
      root.querySelector('#retry').onclick = () => render(root, route, page, focus);
      root.querySelector('#signout').onclick = async () => { await c.auth.signOut(); cache = null; render(root); };
    }
  }
  window.addEventListener('finds:messages-read', () => { if (cache) cache.writes = -1; });
  c.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') { cache = null; bodies.clear(); } });
  window.FINDS_DASH = {render, sampleDelivery, delivery: {markup: deliveryMarkup, values: deliveryValues, attach: attachRows}};
})();
