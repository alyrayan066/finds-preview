(() => {
  const c = window.findsClient;
  const esc = x => String(x ?? '').replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
  const field = (label, input, extra = '') => `<label class="field${extra}"><span class="field-label">${label}</span>${input}</label>`;
  const setFeedback = (el, text, state = '') => { el.textContent = text; el.className = `form-feedback${state ? ` is-${state}` : ''}`; };
  const cleanError = err => String(err?.message || err || 'Something went wrong. Please try again.').replace(/^FINDS:/, '');
  const cities = ['Alexandria','Cairo','Giza','Dakahlia','Red Sea','Beheira','Fayoum','Gharbia','Ismailia','Menofia','Minya','Qalyubia','New Valley','Suez','Aswan','Assiut','Beni Suef','Port Said','Damietta','Sharkia','South Sinai','Kafr El Sheikh','Matrouh','Luxor','Qena','North Sinai','Sohag'];
  const siteUrl = () => window.FINDS_SITE.href;
  let notice = '', noticeError = false, renderSeq = 0, prefillEmail = '';
  const noticeHtml = () => notice ? `<p class="form-feedback ${noticeError ? 'is-error' : 'is-success'}" role="${noticeError ? 'alert' : 'status'}">${esc(notice)}</p>` : '';

  function signedOut(root, page) {
    const signup = page === 'signup';
    const head = signup
      ? '<h1>Create your account</h1><p>Save your details and addresses, and see every order in one place. You can still order as a guest without an account.</p>'
      : '<h1>Sign in</h1><p>Welcome back. Sign in to see your orders and saved details.</p>';
    const form = signup
      ? `<form id="register" class="finds-form">${field('Name', '<input name="name" required minlength="2" maxlength="120" autocomplete="name">')}${field('Email', '<input name="email" type="email" required autocomplete="email">')}${field('Password', '<input name="password" type="password" required minlength="8" autocomplete="new-password">')}<p class="field-hint">At least 8 characters.</p><button class="order-button">Create account</button><p class="form-feedback" role="status"></p></form>`
      : `<form id="signin" class="finds-form">${field('Email', `<input name="email" type="email" required autocomplete="email" value="${esc(prefillEmail)}">`)}${field('Password', '<input name="password" type="password" required autocomplete="current-password">')}<button class="order-button">Sign in</button><button type="button" class="text-button" id="forgot">Forgot your password?</button><p class="form-feedback" role="status"></p></form>`;
    const foot = signup
      ? '<p class="account-switch">Already signed up? <a href="#/account">Sign in</a></p>'
      : '<p class="account-switch">New to Finds? <a href="#/account/signup">Create an account</a></p><p class="field-hint account-seller-note">Selling on Finds? Sellers are <a href="#/for-sellers">invited by the Finds team</a> and sign in from the <a href="#/dashboard">seller dashboard</a>.</p>';
    root.innerHTML = `<section class="checkout account-page account-auth-page"><div class="checkout-head">${head}</div>
      ${noticeHtml()}
      ${form}${foot}</section>`;
    notice = ''; noticeError = false;
    const signin = root.querySelector('#signin'), register = root.querySelector('#register');
    if (signin && prefillEmail) signin.elements.password.focus();
    prefillEmail = '';
    if (signin) signin.onsubmit = async e => {
      e.preventDefault();
      const out = signin.querySelector('.form-feedback'), b = signin.querySelector('.order-button');
      b.disabled = true; setFeedback(out, 'Signing in…', 'pending');
      const {error} = await c.auth.signInWithPassword({email: signin.elements.email.value.trim(), password: signin.elements.password.value});
      if (error) { setFeedback(out, error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message, 'error'); b.disabled = false; return; }
      go('');
    };
    if (signin) root.querySelector('#forgot').onclick = async () => {
      const out = signin.querySelector('.form-feedback'), email = signin.elements.email;
      if (!email.value || !email.validity.valid) { setFeedback(out, 'Enter your email above first.', 'error'); email.focus(); return; }
      setFeedback(out, 'Sending…', 'pending');
      const {error} = await c.auth.resetPasswordForEmail(email.value.trim(), {redirectTo: siteUrl() + '?finds_buyer=reset'});
      setFeedback(out, error ? cleanError(error) : 'If an account exists for this email, a reset link is on its way.', error ? 'error' : 'success');
    };
    if (register) register.onsubmit = async e => {
      e.preventDefault();
      const out = register.querySelector('.form-feedback'), b = register.querySelector('.order-button');
      b.disabled = true; setFeedback(out, 'Creating your account…', 'pending');
      const {data, error} = await c.auth.signUp({email: register.elements.email.value.trim(), password: register.elements.password.value,
        options: {data: {finds_signup: 'buyer', full_name: register.elements.name.value.trim()}, emailRedirectTo: siteUrl() + '?finds_buyer=confirm'}});
      const taken = error ? /already (been )?registered|already exists/i.test(error.message || '') : !!data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0;
      if (error && !taken) { setFeedback(out, cleanError(error), 'error'); b.disabled = false; return; }
      if (!taken && data.session) { notice = 'Welcome to Finds! Your account is ready.'; go(''); return; }
      if (taken) {
        prefillEmail = register.elements.email.value.trim();
        notice = 'This email already has a Finds account. Sign in with your password, or use Forgot your password.';
        go('');
        return;
      }
      setFeedback(out, 'Check your email to confirm your account, then sign in here.', 'success');
      b.disabled = false;
    };
  }

  const tabs = [['', 'Your details'], ['orders', 'Orders'], ['reviews', 'Reviews'], ['addresses', 'Addresses']];
  let currentRoot = null;
  const go = page => {
    const hash = '#/account' + (page ? '/' + page : '');
    if (location.hash === hash) render(currentRoot, page); else location.hash = hash;
  };

  async function render(root, page = '') {
    currentRoot = root;
    const seq = ++renderSeq;
    const returning = window.FINDS_BUYER_RETURN, linkError = window.FINDS_AUTH_ERROR;
    root.innerHTML = '<section class="checkout account-page"><p class="loading-line">Loading your account…</p></section>';
    const {data: {session}} = await c.auth.getSession();
    if (seq !== renderSeq) return;
    if (returning) {
      window.FINDS_BUYER_RETURN = ''; window.FINDS_AUTH_ERROR = '';
      history.replaceState(null, '', window.FINDS_SITE.pathname + '#/account');
      page = '';
      if (linkError) { notice = 'That link has expired or was already used. Sign in, or ask for a new link.'; noticeError = true; }
      else if (returning === 'reset' && session) { newPassword(root); return; }
      else if (returning === 'confirm') notice = session ? 'Your email is confirmed. Welcome to Finds!' : 'Your email is confirmed. Sign in to continue.';
    }
    if (!session) { signedOut(root, page); return; }
    const {data: role, error: roleError} = await c.rpc('ensure_buyer_profile');
    if (seq !== renderSeq) return;
    if (roleError) { root.innerHTML = `<section class="checkout account-page"><div class="state-panel" role="alert"><h1>Account unavailable</h1><p>${esc(cleanError(roleError))}</p><button type="button" class="order-button inline-button" data-retry>Try again</button></div></section>`; root.querySelector('[data-retry]').onclick = () => render(root, page); return; }
    if (role === 'admin') { location.replace('#/dashboard'); return; }
    if (role !== 'buyer') {
      root.innerHTML = `<section class="checkout account-page"><div class="state-panel"><h1>${role === 'admin' ? 'Admin' : 'Seller'} account</h1><p>You’re signed in as ${esc(session.user.email)}. Manage your ${role === 'admin' ? 'marketplace' : 'shop'} from the dashboard.</p><a class="order-button inline-button" href="#/dashboard">Open dashboard</a></div></section>`;
      return;
    }
    const {data: profile} = await c.from('profiles').select('full_name,phone').eq('id', session.user.id).maybeSingle();
    if (seq !== renderSeq) return;
    const current = tabs.some(t => t[0] === page) ? page : '';
    if (page === 'signup' || page === 'details') { history.replaceState(null, '', '#/account'); }
    root.innerHTML = `<section class="checkout account-page"><div class="checkout-head account-head"><div><h1>Hi${profile?.full_name ? `, ${esc(profile.full_name.split(' ')[0])}` : ' there'}</h1><p>${esc(session.user.email)}</p></div><button type="button" class="button-secondary" id="signout">Sign out</button></div>
      <nav class="account-tabs" aria-label="Account sections">${tabs.map(([k, v]) => `<a href="#/account${k ? '/' + k : ''}"${k === current ? ' aria-current="page"' : ''}>${v}</a>`).join('')}</nav>
      ${noticeHtml()}
      <div id="account-body"><p class="loading-line">Loading…</p></div></section>`;
    notice = ''; noticeError = false;
    root.querySelector('#signout').onclick = async () => { await c.auth.signOut(); notice = 'Signed out.'; go(''); };
    const body = root.querySelector('#account-body');
    if (current === 'orders') await orders(body);
    else if (current === 'addresses') await addresses(body);
    else if (current === 'reviews') await window.FINDS_REVIEWS.accountReviews(body);
    else details(body, profile, session);
  }

  function newPassword(root) {
    root.innerHTML = `<section class="checkout account-page account-auth-page"><div class="checkout-head"><h1>Choose a new password</h1><p>You’re signed in from the link in your email. Pick a new password to finish.</p></div>
      <form id="new-password" class="finds-form">${field('New password', '<input name="password" type="password" minlength="8" required autocomplete="new-password">')}<p class="field-hint">At least 8 characters.</p><button class="order-button">Save password</button><p class="form-feedback" role="status"></p></form></section>`;
    const f = root.querySelector('#new-password');
    f.onsubmit = async e => {
      e.preventDefault(); const out = f.querySelector('.form-feedback'), b = f.querySelector('.order-button');
      b.disabled = true; setFeedback(out, 'Saving…', 'pending');
      const {error} = await c.auth.updateUser({password: f.elements.password.value});
      if (error) { setFeedback(out, cleanError(error), 'error'); b.disabled = false; return; }
      notice = 'Password changed. You’re signed in.'; go('');
    };
  }

  async function orders(body) {
    const {data, error} = await c.rpc('buyer_orders');
    if (error) { body.innerHTML = `<p class="form-feedback is-error">${esc(cleanError(error))}</p>`; return; }
    if (!data.length) { body.innerHTML = '<div class="empty-state"><h2>No orders yet</h2><p>Orders you place while signed in show up here.</p><a class="order-button inline-button" href="#/items">Browse pieces</a></div>'; return; }
    const labels = window.FINDS_ORDERS.labels;
    const active = data.filter(o => !['completed','returned','cancelled'].includes(o.status)), past = data.filter(o => !active.includes(o));
    const row = o => `<a class="account-order" href="#/track/${encodeURIComponent(o.orderNumber)}">${o.image ? `<img src="${esc(window.FINDS_PREVIEW(o.image))}" data-full="${esc(o.image)}" onerror="this.onerror=null;this.src=this.dataset.full" alt="" loading="lazy">` : '<span class="account-order-ph"></span>'}<span class="account-order-main"><span class="account-order-name">${esc(o.productName)}</span><span class="account-order-meta">${esc(o.orderNumber)} · ${esc(o.shopName)} · EGP ${Number(o.price).toLocaleString('en-US')}</span></span><span class="order-badge status-${esc(o.status)}">${esc(labels[o.status] || o.status)}</span>${o.actions?.length ? '<span class="account-order-flag">Action available</span>' : ''}</a>`;
    body.innerHTML = `${active.length ? `<h2 class="account-section-title">In progress</h2><div class="account-orders">${active.map(row).join('')}</div>` : ''}${past.length ? `<h2 class="account-section-title">Past orders</h2><div class="account-orders">${past.map(row).join('')}</div>` : ''}`;
  }

  function details(body, profile, session) {
    const pendingEmail = session.user.new_email;
    body.innerHTML = `<form id="details" class="finds-form form-narrow"><h2>Your details</h2>${field('Name', `<input name="name" maxlength="120" autocomplete="name" value="${esc(profile?.full_name || '')}">`)}${field('Phone', `<input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="01X XXXX XXXX" value="${esc((profile?.phone || '').replace(/^\+2/, ''))}">`)}<p class="field-hint">Used to fill in your orders. Your phone is only shared with the seller of an order you place.</p><button class="order-button">Save details</button><p class="form-feedback" role="status"></p></form>
      <form id="email" class="finds-form form-narrow"><h2>Email</h2>${field('Email address', `<input name="email" type="email" required autocomplete="email" value="${esc(session.user.email)}">`)}<p class="field-hint">${pendingEmail ? `Waiting for you to confirm ${esc(pendingEmail)}. Check that inbox for the link.` : 'We send order updates and sign-in links here.'}</p><button class="order-button">Change email</button><p class="form-feedback" role="status"></p></form>
      <form id="password" class="finds-form form-narrow"><h2>Password</h2>${field('New password', '<input name="password" type="password" minlength="8" required autocomplete="new-password">')}<p class="field-hint">At least 8 characters.</p><button class="order-button">Change password</button><p class="form-feedback" role="status"></p></form>
      <form id="delete-account" class="finds-form form-narrow account-delete"><h2>Delete account</h2><p class="field-hint">This deletes your login, saved details and addresses. Orders you’ve placed stay with their sellers so they can deliver them and handle returns, and you can still track them with the order number and your phone.</p>${field('Your password', '<input name="password" type="password" required autocomplete="current-password">')}<button class="finds-btn is-danger">Delete my account</button><p class="form-feedback" role="status"></p></form>`;
    const f = body.querySelector('#details'), em = body.querySelector('#email'), pw = body.querySelector('#password'), del = body.querySelector('#delete-account');
    del.onsubmit = async e => {
      e.preventDefault(); const out = del.querySelector('.form-feedback'), b = del.querySelector('button');
      const sure = window.FINDS_UI ? await window.FINDS_UI.confirm({title: 'Delete your account?', body: 'You can’t undo this. Your saved details and addresses are deleted straight away.', confirm: 'Delete account', cancel: 'Keep my account', danger: true}) : window.confirm('Delete your account? You can’t undo this.');
      if (!sure) return;
      b.disabled = true; setFeedback(out, 'Deleting…', 'pending');
      const {data, error} = await c.rpc('delete_my_account', {p_password: del.elements.password.value});
      if (error || data?.error) { setFeedback(out, error ? cleanError(error) : data.error, 'error'); b.disabled = false; return; }
      await c.auth.signOut({scope: 'local'}); notice = 'Your account has been deleted.'; go('');
    };
    f.onsubmit = async e => {
      e.preventDefault(); const out = f.querySelector('.form-feedback');
      setFeedback(out, 'Saving…', 'pending');
      const {error} = await c.rpc('buyer_save_profile', {p_name: f.elements.name.value, p_phone: f.elements.phone.value});
      setFeedback(out, error ? cleanError(error) : 'Details saved.', error ? 'error' : 'success');
      if (!error) { const h = document.querySelector('.account-head h1'), first = f.elements.name.value.trim().split(' ')[0]; if (h) h.textContent = first ? `Hi, ${first}` : 'Hi there'; }
    };
    em.onsubmit = async e => {
      e.preventDefault(); const out = em.querySelector('.form-feedback'), value = em.elements.email.value.trim();
      if (value.toLowerCase() === session.user.email.toLowerCase()) { setFeedback(out, 'That’s already your email.', 'error'); return; }
      setFeedback(out, 'Saving…', 'pending');
      const {data, error} = await c.auth.updateUser({email: value}, {emailRedirectTo: siteUrl() + '?finds_buyer=confirm'});
      if (error) { setFeedback(out, cleanError(error), 'error'); return; }
      if (data?.user?.email?.toLowerCase() === value.toLowerCase()) { setFeedback(out, 'Email changed.', 'success'); const p = document.querySelector('.account-head p'); if (p) p.textContent = value; return; }
      setFeedback(out, `We sent a confirmation link to ${value}. Your email changes once you open it.`, 'success');
    };
    pw.onsubmit = async e => {
      e.preventDefault(); const out = pw.querySelector('.form-feedback');
      setFeedback(out, 'Saving…', 'pending');
      const {error} = await c.auth.updateUser({password: pw.elements.password.value});
      setFeedback(out, error ? cleanError(error) : 'Password changed.', error ? 'error' : 'success');
      if (!error) pw.reset();
    };
  }

  const addressText = a => [a.area, a.street, a.building && `Building ${a.building}`, a.floor && `Floor ${a.floor}`, a.apartment && `Apt ${a.apartment}`, a.landmark && `Near ${a.landmark}`].filter(Boolean).map(esc).join(', ');

  async function addresses(body) {
    const {data, error} = await c.from('buyer_addresses').select('*').order('is_default', {ascending: false}).order('created_at');
    if (error) { body.innerHTML = `<p class="form-feedback is-error">${esc(cleanError(error))}</p>`; return; }
    const form = (a = {}) => `<form class="finds-form address-form" data-id="${a.id || ''}"><div class="form-grid">${field('Label <small>Optional</small>', `<input name="label" maxlength="40" placeholder="Home, work…" value="${esc(a.label || '')}">`)}${field('City / governorate', `<select name="city" required><option value="">Choose city</option>${cities.map(x => `<option${x === a.city ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`)}${[['area','Area'],['street','Street'],['building','Building'],['floor','Floor'],['apartment','Apartment'],['landmark','Landmark']].map(([k, l]) => field(`${l}${['area','street','building'].includes(k) ? '' : ' <small>Optional</small>'}`, `<input name="${k}" maxlength="150"${['area','street','building'].includes(k) ? ' required' : ''} value="${esc(a[k] || '')}">`)).join('')}</div><label class="check-row"><input type="checkbox" name="is_default"${a.is_default ? ' checked' : ''}><span>Use this address by default</span></label><div class="confirm-actions"><button class="order-button">${a.id ? 'Save address' : 'Add address'}</button>${a.id ? '<button type="button" class="button-secondary" data-cancel>Cancel</button>' : ''}</div><p class="form-feedback" role="status"></p></form>`;
    body.innerHTML = `${data.length ? `<div class="address-list">${data.map(a => `<article class="address-card" data-address="${a.id}"><div><p class="address-label">${esc(a.label || 'Address')}${a.is_default ? ' <span class="order-badge">Default</span>' : ''}</p><p>${addressText(a)}</p><p class="address-city">${esc(a.city)}</p></div><div class="address-actions"><button type="button" class="text-button" data-edit="${a.id}">Edit</button><button type="button" class="text-button" data-delete="${a.id}">Delete</button></div></article>`).join('')}</div>` : '<p class="field-hint">No saved addresses yet. Addresses you save here are offered at checkout.</p>'}
      ${data.length < 10 ? `<h2 class="account-section-title">Add an address</h2>${form()}` : '<p class="field-hint">You can save up to 10 addresses.</p>'}`;
    const bindForm = f => {
      f.onsubmit = async e => {
        e.preventDefault(); const out = f.querySelector('.form-feedback');
        const row = {}; ['label','city','area','street','building','floor','apartment','landmark'].forEach(k => { row[k] = f.elements[k].value.trim(); });
        row.is_default = f.elements.is_default.checked;
        setFeedback(out, 'Saving…', 'pending');
        if (row.is_default) await c.from('buyer_addresses').update({is_default: false}).eq('is_default', true);
        const {error} = f.dataset.id ? await c.from('buyer_addresses').update(row).eq('id', f.dataset.id) : await c.from('buyer_addresses').insert(row);
        if (error) { setFeedback(out, cleanError(error), 'error'); return; }
        notice = 'Address saved.'; addresses(body);
      };
      f.querySelector('[data-cancel]')?.addEventListener('click', () => addresses(body));
    };
    body.querySelectorAll('.address-form').forEach(bindForm);
    body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
      const card = b.closest('.address-card'); const a = data.find(x => String(x.id) === b.dataset.edit);
      card.outerHTML = form(a); bindForm(body.querySelector(`.address-form[data-id="${a.id}"]`));
    });
    body.querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => {
      const ok = window.FINDS_UI ? await window.FINDS_UI.confirm({title: 'Delete this address?', body: 'It won’t be offered at checkout any more. Past orders keep their address.', confirm: 'Delete address', cancel: 'Keep it', danger: true}) : window.confirm('Delete this address?');
      if (!ok) return;
      await c.from('buyer_addresses').delete().eq('id', b.dataset.delete);
      addresses(body);
    });
    if (notice) { body.insertAdjacentHTML('afterbegin', `<p class="form-feedback is-success" role="status">${esc(notice)}</p>`); notice = ''; }
  }

  window.FINDS_ACCOUNT = {render};
})();
