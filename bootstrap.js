(() => {
  const config = window.FINDS_CONFIG;
  // The site's root address. Product and shop pages live below it (p/<id>/, s/<id>/) and carry a <base> pointing here.
  window.FINDS_SITE = new URL(document.querySelector('base')?.href || location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, ''));
  // Auth may remove the URL fragment before the router runs; remember why the visitor came back.
  // Buyer links carry ?finds_buyer=confirm or ?finds_buyer=reset; seller invites and seller resets don't.
  const authHash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const buyerReturn = new URLSearchParams(location.search).get('finds_buyer');
  const authType = authHash.get('type') || '';
  window.FINDS_AUTH_ERROR = authHash.get('error_description') || (authHash.get('error') ? 'That link is no longer valid.' : '');
  window.FINDS_BUYER_RETURN = buyerReturn === 'reset' ? 'reset' : buyerReturn === 'confirm' || ['signup','email_change'].includes(authType) ? 'confirm' : '';
  window.FINDS_INVITE_RETURN = !window.FINDS_BUYER_RETURN && (['invite','recovery'].includes(authType) || !!window.FINDS_AUTH_ERROR);
  // Invite and password links made by Finds carry the token here. It is redeemed only when the
  // person saves a password, so link previews in chat apps can't use it up.
  const query = new URLSearchParams(location.search), linkToken = query.get('finds_link') || '', linkType = query.get('finds_type');
  window.FINDS_LINK = /^[a-f0-9]{20,200}$/i.test(linkToken) && ['invite','recovery'].includes(linkType) ? {token: linkToken, type: linkType} : null;
  if (window.FINDS_LINK) { window.FINDS_BUYER_RETURN = ''; window.FINDS_INVITE_RETURN = true; window.FINDS_AUTH_ERROR = ''; }
  // Remembered so the dashboard can welcome a new seller once their password is saved.
  window.FINDS_INVITE_TYPE = window.FINDS_LINK?.type || authType;
  // Photos uploaded as name_m.webp have a small preview at name_t.webp for grids and lists.
  window.FINDS_PREVIEW = src => /\/product-photos\/[^?#]+_m\.webp$/.test(String(src || '')) ? String(src).replace(/_m\.webp$/, '_t.webp') : src;
  window.FINDS_DATA = {brand:'Finds',logoImage:'images/finds-logo-blue.svg',tagline:'Your style. All in one place.',policyEmail:config.contactDetails,styles:[],productTypes:[],shops:[],products:[],stats:{}};
  window.findsClient = window.supabase.createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  async function allRows(table,order) {
    const result=[]; let offset=0;
    for (;;) {
      const {data,error}=await window.findsClient.from(table).select('*').order(order).range(offset,offset+999);
      if(error)throw error; result.push(...data); if(data.length<1000)break; offset+=1000;
    }
    return result;
  }
  // The catalogue is kept for the whole visit. A page renders from it straight away; once it is
  // over 30 seconds old it is refreshed in the background and 'finds:catalogue' fires if anything changed.
  // Any write (an RPC that isn't a read, or an Edge Function call) makes the next load wait for fresh data.
  const FRESH_MS=30000; let pending=null, stale=false;
  const READS=new Set(['finds_commission_balances','buyer_orders','site_stats','shop_stats','shop_audience','record_view','my_saved_pieces','my_reviewable_orders','my_followed_shops','finds_system_check','finds_ordering_open','ensure_buyer_profile','admin_status_log','admin_list_admins','admin_accounts']);
  window.FINDS_WRITES=0;
  const wrote=()=>{ stale=true; window.FINDS_WRITES+=1; };
  const client=window.findsClient, rpc=client.rpc.bind(client);
  client.rpc=(fn,...rest)=>{ if(!READS.has(fn)) wrote(); return rpc(fn,...rest); };
  const fnProto=Object.getPrototypeOf(client.functions), invoke=fnProto.invoke;
  fnProto.invoke=function(...args){ wrote(); return invoke.apply(this,args); };
  window.FINDS_INVALIDATE = () => { stale=true; };
  const signature=()=>{ const d=window.FINDS_DATA; return JSON.stringify([d.shops,d.products,d.stats,d.orderingOpen]); };
  const load=()=>{ if(pending) return pending; stale=false; pending=fetchCatalogue().finally(()=>{pending=null}); return pending; };
  window.FINDS_LOAD = async ({force=false}={}) => {
    const d=window.FINDS_DATA;
    if(force || !d.loadedAt || stale) return load();
    if(Date.now()-d.loadedAt>FRESH_MS && !pending){
      const before=signature();
      load().then(()=>{ if(signature()!==before) window.dispatchEvent(new CustomEvent('finds:catalogue')); },()=>{});
    }
  };
  async function fetchCatalogue() {
    const [shops,products,stats,open] = await Promise.all([allRows('buyer_shops','id'),allRows('buyer_products','id'),allRows('buyer_shop_stats','shop_id').catch(()=>[]),window.findsClient.rpc('finds_ordering_open').then(r=>r.error?true:r.data!==false,()=>true)]);
    shops.sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
    const d=window.FINDS_DATA;
    d.shops=shops.map(s=>({id:s.id,name:s.name,description:s.description,logo:s.logo,cover:s.cover,instagram:s.instagram,deliveryTimes:s.delivery_times,otherCitiesDays:s.other_cities_days,paymentNote:s.payment_note||'',acceptsReturns:s.accepts_returns??null,acceptsCod:s.accepts_cod!==false,acceptsInstapay:s.accepts_instapay===true}));
    d.products=products.map(p=>({id:p.id,shop:p.shop_id,name:p.name,price:p.price,size:p.size==='Not specified'?'':p.size,condition:p.condition,style:p.style,itemType:p.item_type,thrifted:p.is_thrifted===true,status:p.status,image:p.image,alternateImage:p.alternate_image,description:p.description||'',photos:Array.isArray(p.photos)&&p.photos.length?p.photos:[p.image,p.alternate_image].filter(Boolean)}));
    // Both public browsing and seller forms use these same editable lists.
    d.styles=[...config.styles]; d.productTypes=[...config.itemTypes];
    d.stats=Object.fromEntries(stats.map(x=>[x.shop_id,{reviews:x.review_count,rating:x.rating==null?null:Number(x.rating),dispatchHours:x.dispatch_hours,verifiedAt:x.verified_at,verifiedNote:x.verified_note||''}]));
    d.orderingOpen=open;
    document.documentElement.toggleAttribute('data-ordering-paused',!open);
    d.loadedAt=Date.now();
  }
})();
// Shared interface helpers: toasts, a styled confirmation dialog and page transitions.
(() => {
  const esc = x => String(x ?? '').replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function toast(text, type = 'success') {
    const region = document.getElementById('toast-region');
    if (!region || !text) return;
    const el = document.createElement('div');
    el.className = `toast${type === 'error' ? ' is-error' : ''}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = `<p>${esc(text)}</p><button type="button" aria-label="Dismiss">×</button>`;
    const close = () => { if (el.classList.contains('is-leaving')) return; el.classList.add('is-leaving'); setTimeout(() => el.remove(), reduced() ? 0 : 280); };
    el.querySelector('button').onclick = close;
    region.appendChild(el);
    while (region.children.length > 3) region.firstElementChild.remove();
    if (type !== 'error') setTimeout(close, 5200);
  }
  // Resolves true when the person confirms. Falls back to window.confirm without <dialog> support.
  function confirmAction({title = 'Are you sure?', body = '', confirm = 'Confirm', cancel = 'Keep it', danger = false} = {}) {
    const d = document.createElement('dialog');
    if (typeof d.showModal !== 'function') return Promise.resolve(window.confirm([title, body].filter(Boolean).join('\n\n')));
    d.className = 'confirm-dialog';
    d.setAttribute('aria-labelledby', 'confirm-title');
    d.innerHTML = `<h2 id="confirm-title">${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ''}<form method="dialog" class="confirm-actions"><button class="finds-btn is-quiet" value="no">${esc(cancel)}</button><button class="finds-btn${danger ? ' is-danger' : ''}" value="yes" data-confirm-yes>${esc(confirm)}</button></form>`;
    document.body.appendChild(d);
    return new Promise(resolve => {
      d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); }, {once: true});
      d.addEventListener('click', e => { if (e.target === d) d.close('no'); });
      d.showModal();
      d.querySelector(danger ? 'button[value=no]' : '[data-confirm-yes]').focus();
    });
  }
  // A one-button message, e.g. the welcome shown after a seller finishes registering.
  function notice({title, button = 'Thank you'} = {}) {
    const d = document.createElement('dialog');
    if (typeof d.showModal !== 'function') { window.alert(title); return Promise.resolve(); }
    d.className = 'confirm-dialog welcome-dialog';
    d.setAttribute('aria-labelledby', 'welcome-title');
    d.innerHTML = `<span class="welcome-mark" aria-hidden="true">✦</span><h2 id="welcome-title">${esc(title)}</h2><form method="dialog" class="confirm-actions"><button class="finds-btn" value="ok">${esc(button)}</button></form>`;
    document.body.appendChild(d);
    return new Promise(resolve => {
      d.addEventListener('close', () => { resolve(); d.remove(); }, {once: true});
      d.addEventListener('click', e => { if (e.target === d) d.close(); });
      d.showModal();
      d.querySelector('button').focus();
    });
  }
  // Runs a DOM update inside a view transition where the browser supports it.
  function transition(update, onFinish) {
    if (!document.startViewTransition || reduced() || document.hidden) { update(); if (onFinish) onFinish(); return Promise.resolve(); }
    const t = document.startViewTransition(update);
    t.ready.catch(() => {});
    t.finished.catch(() => {}).finally(() => { if (onFinish) onFinish(); });
    return t.updateCallbackDone.catch(() => {});
  }
  window.FINDS_UI = {toast, confirm: confirmAction, notice, transition, esc};
  // Sensitive account changes. Both run on the server (change_my_password, delete_my_account), which
  // checks the current password (5 tries per 15 minutes) and every rule below again; the page only guides.
  const field = (label, input) => `<label class="field"><span class="field-label">${label}</span>${input}</label>`;
  const feedback = (el, text, state = '') => { el.textContent = text; el.className = `form-feedback${state ? ` is-${state}` : ''}`; };
  const plain = e => String(e?.message || e || 'Something went wrong. Please try again.').replace(/^FINDS:/, '');
  const consequences = {
    buyer: ['Your login, name, phone and saved addresses are deleted straight away.', 'Saved pieces and followed shops are removed.', 'Orders you placed stay with their sellers so they can deliver them and handle returns. You can still track them with the order number and your phone.'],
    seller: ['Your login is deleted straight away and you’re signed out everywhere.', 'Your shop is suspended and hidden from buyers. Finds admins are told.', 'Orders, Commission Fees and payment records are kept, as Finds must keep financial records.', 'You can’t delete your account while an order is open or Commission Fees are unpaid.'],
    admin: ['Your admin login is deleted straight away and you’re signed out everywhere.', 'Records you made, like payments you confirmed, are kept and show as made by a deleted account.']
  };
  window.FINDS_SECURITY = {
    passwordFields: () => `${field('Current password', '<input name="current" type="password" required autocomplete="current-password">')}${field('New password', '<input name="password" type="password" minlength="8" maxlength="72" required autocomplete="new-password">')}${field('Confirm new password', '<input name="confirm" type="password" minlength="8" maxlength="72" required autocomplete="new-password">')}`,
    bindPassword(form, done) {
      if (!form) return;
      form.onsubmit = async e => {
        e.preventDefault();
        const out = form.querySelector('.form-feedback'), b = form.querySelector('button'), el = form.elements;
        if (el.password.value !== el.confirm.value) { feedback(out, 'The two new passwords don’t match.', 'error'); el.confirm.focus(); return; }
        if (el.password.value === el.current.value) { feedback(out, 'Choose a new password that’s different from your current one.', 'error'); el.password.focus(); return; }
        b.disabled = true; feedback(out, 'Changing your password…', 'pending');
        const {data, error} = await window.findsClient.rpc('change_my_password', {p_current: el.current.value, p_new: el.password.value});
        b.disabled = false;
        if (error || data?.error) { feedback(out, error ? plain(error) : data.error, 'error'); if (!error) el.current.focus(); return; }
        form.reset();
        feedback(out, data.signedOutSessions ? 'Password changed. Your other devices were signed out.' : 'Password changed.', 'success');
        window.FINDS_UI?.toast('Password changed');
        done?.();
      };
    },
    // role: buyer, seller or admin. blockers: things to finish first (already HTML).
    deleteSection(role, blockers = []) {
      const list = consequences[role] || consequences.buyer;
      return `<section class="danger-zone" aria-labelledby="delete-title"><h2 id="delete-title">Delete account</h2>
        <p class="field-hint">Permanently deletes your Finds account. This can’t be undone.</p>
        <ul class="danger-list">${list.map(x => `<li>${x}</li>`).join('')}</ul>
        ${blockers.length ? `<ul class="dash-callout is-danger danger-blockers">${blockers.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}
        ${blockers.length ? '' : `<details class="danger-details"><summary>Continue to delete my account</summary>
          <form id="delete-account" class="finds-form" autocomplete="off">
            ${field('Your password', '<input name="password" type="password" required autocomplete="current-password">')}
            ${field('Type DELETE to confirm', '<input name="confirm" required autocomplete="off" autocapitalize="characters" spellcheck="false" pattern="[Dd][Ee][Ll][Ee][Tt][Ee]" placeholder="DELETE">')}
            <label class="check-row"><input name="understand" type="checkbox" required><span>I understand my account is deleted permanently.</span></label>
            <button type="submit" class="finds-btn is-danger" disabled>Delete my account</button><p class="form-feedback" role="status"></p>
          </form></details>`}</section>`;
    },
    bindDelete(root, done) {
      const form = root.querySelector('#delete-account');
      if (!form) return;
      const b = form.querySelector('button'), el = form.elements;
      const ready = () => { b.disabled = !(el.password.value && el.confirm.value.trim().toUpperCase() === 'DELETE' && el.understand.checked); };
      form.addEventListener('input', ready); form.addEventListener('change', ready);
      form.onsubmit = async e => {
        e.preventDefault(); ready(); if (b.disabled) return;
        const out = form.querySelector('.form-feedback');
        const sure = window.FINDS_UI ? await window.FINDS_UI.confirm({title: 'Delete your account for good?', body: 'This is the last step. Your login stops working straight away and you’re signed out on every device.', confirm: 'Delete account', cancel: 'Keep my account', danger: true}) : window.confirm('Delete your account for good?');
        if (!sure) return;
        b.disabled = true; feedback(out, 'Deleting your account…', 'pending');
        const {data, error} = await window.findsClient.rpc('delete_my_account', {p_password: el.password.value, p_confirm: el.confirm.value.trim()});
        if (error || data?.error) { feedback(out, error ? plain(error) : data.error, 'error'); ready(); return; }
        await window.findsClient.auth.signOut({scope: 'local'});
        done?.();
      };
    }
  };
  // Egyptian mobile numbers. The +20 is shown in front of the box, so people type only their number,
  // with or without the leading 0 (010…, 10…, or a pasted +20…). The server checks the number again.
  const egDigits = v => { let d = String(v || '').replace(/[^0-9]/g, ''); if (d.startsWith('0020')) d = d.slice(4); else if (d.startsWith('20') && d.length === 12) d = d.slice(2); return d.replace(/^0/, ''); };
  const egFlag = '<svg class="phone-flag" viewBox="0 0 18 12" aria-hidden="true" focusable="false"><rect width="18" height="4" fill="#CE1126"/><rect y="4" width="18" height="4" fill="#fff"/><rect y="8" width="18" height="4" fill="#000"/><circle cx="9" cy="6" r="1.2" fill="#C09300"/></svg>';
  window.FINDS_PHONE = {
    // The national part, grouped for reading: 10 1234 5678.
    local: v => { const d = egDigits(v); return d.length === 10 ? `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}` : d; },
    // What the server receives: +201012345678, or '' when the box is empty.
    value: v => { const d = egDigits(v); return d ? `+20${d}` : ''; },
    valid: v => /^1[0125][0-9]{8}$/.test(egDigits(v)),
    input: ({name = 'phone', value = '', required = false, id = ''} = {}) => `<span class="phone-field"><span class="phone-prefix" aria-hidden="true">${egFlag}<b>+20</b></span><input${id ? ` id="${esc(id)}"` : ''} name="${esc(name)}" type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="10 1234 5678" maxlength="16" data-eg-phone${required ? ' required' : ''} value="${esc(window.FINDS_PHONE.local(value))}" aria-describedby="${esc(name)}-cc"></span><span class="visually-hidden" id="${esc(name)}-cc">Egypt, country code +20</span>`,
    // Checks each phone box as people leave it, and tidies the spacing.
    bind: root => root.querySelectorAll('input[data-eg-phone]').forEach(input => {
      const check = () => { const empty = !input.value.trim(); input.setCustomValidity(empty || window.FINDS_PHONE.valid(input.value) ? '' : 'Enter an Egyptian mobile number, like 10 1234 5678.'); };
      input.addEventListener('input', check);
      input.addEventListener('blur', () => { if (window.FINDS_PHONE.valid(input.value)) input.value = window.FINDS_PHONE.local(input.value); check(); });
      check();
    })
  };
  // One loading treatment for the whole site: the Finds logo, centred on the screen, fading in and out.
  // inline: true keeps it inside its own section (for a part of a page that loads on its own).
  window.FINDS_LOADER = (label = 'Loading…', inline = false) => `<div class="finds-loader${inline ? ' is-inline' : ''}" role="status" aria-live="polite"><img class="finds-loader-logo" src="images/finds-logo-blue.svg" alt="" width="766" height="461" decoding="async"><span class="visually-hidden">${esc(label)}</span></div>`;
})();
