// Arabic for the whole interface, right to left.
// The pages are written in English; when Arabic is chosen, every interface phrase is swapped for its
// Arabic version as it is drawn (exact phrases from AR, phrases with numbers or names from RULES).
// What sellers and buyers write (piece names, descriptions, reviews, shop names) is never translated
// and keeps its own direction. The choice is remembered on this device.
(() => {
  const KEY = 'finds-lang';
  // Pages under ar/ (ar/, ar/p/<id>/, ar/s/<id>/) are the Arabic addresses search engines index; they always show Arabic.
  const SITE_PATH = (() => { const b = document.querySelector('base'); try { return b ? new URL(b.href).pathname : location.pathname.replace(/[^/]*$/, ''); } catch { return '/'; } })();
  const sitePart = () => location.pathname.startsWith(SITE_PATH) ? location.pathname.slice(SITE_PATH.length) : '';
  const onArabicPath = /^ar(\/|$)/.test(sitePart());
  let lang = 'en';
  try { lang = localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en'; } catch {}
  if (onArabicPath) { lang = 'ar'; try { localStorage.setItem(KEY, 'ar'); } catch {} }
  const AR = window.FINDS_AR || {};
  const RULES = [
    [/^(\d+) available, (\d+) sold$/, m => `${m[1]} متاحة، ${m[2]} اتباعت`],
    [/^, (\d+) available$/, m => `، ${m[1]} متاحة`],
    [/^(\d+) pieces? waiting for the right person\.$/, m => `${m[1]} قطعة مستنية الشخص المناسب.`],
    [/^See all (\d+)$/, m => `شوف الكل (${m[1]})`],
    [/^(\d+)[–-](\d+) days$/, m => `\u2066${m[1]}–${m[2]}\u2069 أيام`],
    [/^(\d+) days$/, m => `${m[1]} أيام`],
    [/^We share your name, phone and address with the seller only to deliver your order\. The Finds admin can see order history\. For complaints or questions about your data, contact (.+)\.$/, m => `اسمك ورقم موبايلك وعنوانك بيوصلوا للبياع بس عشان يوصّل طلبك. أدمن Finds يقدر يشوف سجل الطلبات. لو عندك شكوى أو سؤال عن بياناتك كلّم ${m[1]}.`],
    [/^EGP ([\d,.]+)$/, m => `${m[1]} ج.م`],
    [/^EGP ([\d,.]+) owed to Finds$/, m => `${m[1]} ج.م عليك لـ Finds`],
    [/^Credit EGP ([\d,.]+)$/, m => `رصيد ${m[1]} ج.م`],
    [/^Size (.+)$/, m => `مقاس ${m[1]}`],
    [/^(\d+) (pieces|piece)$/, m => `${m[1]} ${m[1] === '1' ? 'قطعة' : 'قطع'}`],
    [/^(\d+) (pieces|piece) for sale$/, m => `${m[1]} ${m[1] === '1' ? 'قطعة' : 'قطع'} للبيع`],
    [/^(\d+) available now$/, m => `${m[1]} متاحة دلوقتي`],
    [/^\((\d+) (reviews|review)\)$/, m => `(${m[1]} ${m[1] === '1' ? 'تقييم' : 'تقييمات'})`],
    [/^Usually ships within (\d+) days$/, m => `بيتشحن عادةً خلال ${m[1]} أيام`],
    [/^Hi, (.+)$/, m => `أهلًا يا ${m[1]}`],
    [/^(\d+) unread\.$/, m => `${m[1]} مش مقرية.`],
    [/^Following (.+)\. New pieces show up in your notifications\.$/, m => `إنت بتتابع ${m[1]}. القطع الجديدة هتظهر في إشعاراتك.`],
    [/^Follow (.+)\?$/, m => `تتابع ${m[1]}؟`],
    [/^Save (.+)$/, m => `احفظ ${m[1]}`, el => el && el.matches?.('[data-save]')],
    [/^(.+) added (\d+) new pieces?$/, m => `${m[1]} نزّل ${m[2]} ${m[2] === '1' ? 'قطعة جديدة' : 'قطع جديدة'}`],
    [/^New (\d)-star review$/, m => `تقييم جديد ${m[1]} نجوم`],
    [/^A buyer reviewed order (\S+) \((.+)\)\.$/, m => `مشتري قيّم الطلب ${m[1]} (${m[2]}).`],
    [/^Pay for order (\S+) by InstaPay$/, m => `ادفع الطلب ${m[1]} بإنستاباي`],
    [/^Send EGP ([\d.,]+) to (\S+) before (.+?) \(Cairo time\), then tap I’ve paid on your order page\. Your order only goes ahead once the seller confirms your payment\. If that doesn’t happen within 24 hours, the order is cancelled\.$/, m => `ابعت ${m[1]} ج.م على ${m[2]} قبل ${m[3]} (بتوقيت القاهرة)، وبعدين دوس «دفعت» في صفحة طلبك. طلبك مش هيمشي غير لما البياع يأكد إن الفلوس وصلت. لو ده ماحصلش خلال 24 ساعة، الطلب بيتلغي.`],
    [/^New order (\S+): (.+)$/, m => `طلب جديد ${m[1]}: ${m[2]}`],
    [/^Order (\S+) placed and confirmed$/, m => `الطلب ${m[1]} اتعمل واتأكد`],
    [/^Order (\S+)$/, m => `الطلب ${m[1]}`],
    [/^Showing the latest (\d+)/, m => `بنعرض آخر ${m[1]}`],
    [/^Verified on (.+): “(.+)”$/, m => `اتوثّق في ${m[1]}: «${m[2]}»`],
    [/^on (.+): $/, m => `في ${m[1]}: `],
    [/^Show photo (\d+) of (\d+)$/, m => `اعرض الصورة ${m[1]} من ${m[2]}`],
    [/^(\d+) out of 5 stars$/, m => `${m[1]} من 5 نجوم`],
    [/^(\d+) stars?$/, m => `${m[1]} ${m[1] === '1' ? 'نجمة' : 'نجوم'}`],
    [/^(.+), photo (\d+)$/, m => `${m[1]}، صورة ${m[2]}`],
    [/^Photos of (.+)$/, m => `صور ${m[1]}`],
    [/^More from (.+)$/, m => `حاجات تانية من ${m[1]}`],
    [/^Remove (.+)$/, m => `شيل ${m[1]}`, el => el && el.closest?.('[data-unsave]')],
    [/^(.+) \| Finds Egypt$/, m => `${tr(m[1]) || m[1]} | Finds Egypt`],
    [/^Going live for the first time starts the commission clock \((\d+) days free\)\. Commission start: not set\.$/, m => `أول نشر بيبدأ عدّاد العمولة (${m[1]} يوم ببلاش). بداية العمولة: مش متحددة.`],
    [/^Going live for the first time starts the commission clock \((\d+) days free\)\. Commission start: (.+)\.$/, m => `أول نشر بيبدأ عدّاد العمولة (${m[1]} يوم ببلاش). بداية العمولة: ${m[2]}.`],
    [/^(\S+@\S+) · last sign-in (.+)$/, m => `${m[1]} · آخر دخول ${m[2]}`],
    [/^(\d+) unread$/, m => `${m[1]} مش مقرية`],
    [/^(\d+) need attention$/, m => `${m[1]} محتاجين متابعة`],
    [/^(\d+) orders need action$/, m => `${m[1]} طلبات محتاجة تتصرف فيها`],
    [/^You’re signed in as (.+)\. Manage your (shop|marketplace) from the dashboard\.$/, m => `إنت داخل باسم ${m[1]}. أدِر ${m[2] === 'shop' ? 'محلك' : 'السوق'} من لوحة التحكم.`],
    [/^We sent a confirmation link to (.+)\. Your email changes once you open it\.$/, m => `بعتنا لينك تأكيد على ${m[1]}. الإيميل هيتغيّر أول ما تفتحه.`],
    [/^Waiting for you to confirm (.+)\. Check that inbox for the link\.$/, m => `مستنيين تأكيد ${m[1]}. افتح الإيميل ده هتلاقي اللينك.`],
    [/^No pieces or shops match “(.+)”$/, m => `مفيش قطع أو محلات تطابق «${m[1]}»`],
    [/^See every result for “(.+)”$/, m => `شوف كل النتايج لـ «${m[1]}»`],
    [/^(\d+) pieces?, (\d+) available$/, m => `${m[1]} قطعة، ${m[2]} متاحة`],
    [/^You told the buyer the payment hasn’t arrived\. If it comes in, tap Payment confirmed\. If it isn’t confirmed by (.+), the order cancels itself\.$/, m => `قلت للمشتري إن الفلوس ماوصلتش. لو وصلت، دوس «الدفع اتأكد». لو ماتأكدش لحد ${m[1]}، الطلب بيتلغي لوحده.`],
    [/^The buyer says they paid\. Check your own InstaPay or banking app, then tap Payment confirmed, or Not received yet\. If it isn’t confirmed by (.+), the order cancels itself\.$/, m => `المشتري بيقول إنه دفع. راجع تطبيق إنستاباي أو البنك بتاعك، وبعدين دوس «الدفع اتأكد» أو «لسه ماوصلش». لو ماتأكدش لحد ${m[1]}، الطلب بيتلغي لوحده.`],
    [/^Wait for the buyer’s InstaPay payment\. When the money is in your InstaPay or banking app, tap Payment confirmed\. If it isn’t confirmed by (.+), the order cancels itself\.$/, m => `استنى دفع المشتري بإنستاباي. لما الفلوس توصل حسابك في إنستاباي أو البنك، دوس «الدفع اتأكد». لو ماتأكدش لحد ${m[1]}، الطلب بيتلغي لوحده.`],
    [/^Waiting for the seller to confirm the buyer’s InstaPay payment\. If it isn’t confirmed by (.+), the order cancels itself\.$/, m => `مستنيين البياع يأكد دفع المشتري بإنستاباي. لو ماتأكدش لحد ${m[1]}، الطلب بيتلغي لوحده.`],
    [/^Delivery estimate: (\S+) days$/, m => `التوصيل المتوقع: ${m[1]} أيام`],
    [/^Delivery estimate: (\S+) days · Courier:$/, m => `التوصيل المتوقع: ${m[1]} أيام · شركة الشحن:`],
    [/^Emails \((\d+) sent\)$/, m => `الإيميلات (${m[1]} اتبعتت)`],
    [/^Emails \((\d+) sent, (\d+) failed\)$/, m => `الإيميلات (${m[1]} اتبعتت، ${m[2]} فشلت)`],
    [/^Owed EGP ([\d,.]+)$/, m => `عليه ${m[1]} ج.م`],
    [/^Commission Fees EGP ([\d,.]+)$/, m => `رسوم العمولة ${m[1]} ج.م`],
    [/^EGP ([\d,.]+) \+ delivery$/, m => `${m[1]} ج.م + التوصيل`],
    [/^Copied (.+)$/, m => `اتنسخ ${m[1]}`],
    [/^You have EGP ([\d,.]+) in Commission Fees to pay\.$/, m => `عليك رسوم عمولة ${m[1]} ج.م لازم تدفعها.`],
    [/^(\d+) buyer accounts · (\d+) sellers · (\d+) admins$/, m => `${m[1]} حساب مشتري · ${m[2]} بياع · ${m[3]} أدمن`],
    [/^You have (\d+) open orders?\.$/, m => `عندك ${m[1]} ${m[1] === '1' ? 'طلب مفتوح' : 'طلبات مفتوحة'}.`],
    [/^(\d+) orders, not counting cancelled or returned$/, m => `${m[1]} طلب، من غير اللي اتلغى أو رجع`],
    [/^You owe Finds EGP ([\d,.]+) in commission\.$/, m => `عليك لـ Finds عمولة ${m[1]} ج.م.`],
    [/^Signed in as$/, () => 'داخل باسم'],
    [/^, an? (seller|admin|buyer)\.$/, m => `، ${({seller: 'بياع', admin: 'أدمن', buyer: 'مشتري'})[m[1]]}.`],
    [/^due in (.+)$/, m => `مستحق خلال ${m[1]}`],
    [/^due now$/, () => 'مستحق دلوقتي'],
    [/^Last (\d+) days$/, m => `آخر ${m[1]} يوم`],
    [/^Commission start: (.+) · first (\d+) days free$/, m => `بداية العمولة: ${m[1]} · أول ${m[2]} يوم ببلاش`],
    [/^(?:· )?EGP ([\d,.]+) · ordered (.+)$/, m => `${m[0].startsWith('·') ? '· ' : ''}${m[1]} ج.م · اتطلب ${m[2]}`],
    [/^(.+) You can’t undo this\.$/, m => AR[m[1]] ? `${AR[m[1]]} مش هينفع ترجع في ده.` : null],
    [/^The same login works here and in the Finds Importer app\. (.+)$/, m => AR[m[1]] ? `${AR['The same login works here and in the Finds Importer app.']} ${AR[m[1]]}` : null],
    [/^Your commission period starts when your shop goes live, beginning with (\d+) free days\.$/, m => `فترة العمولة بتبدأ لما محلك يتنشر، وبتبدأ بـ ${m[1]} يوم ببلاش.`],
    [/^(\d+) pieces? ready to order( from (\d+) shops)?\. (.+)$/, m => `${m[1] === '1' ? 'قطعة واحدة' : `${m[1]} قطع`} جاهزة للطلب${m[2] ? ` من ${m[3]} محلات` : ''}. ${AR[m[4]] || m[4]}`],
    [/^Order these (\d+) pieces$/, m => `اطلب الـ ${m[1]} قطع دول`],
    [/^Place (\d+) orders$/, m => `أكّد ${m[1]} طلبات`],
    [/^(\d+) orders placed$/, m => `${m[1]} طلبات اتعملت`],
    [/^(\d+) pieces weren’t ordered$/, m => `${m[1]} قطع ماتطلبتش`],
    [/^Bag, (\d+) (pieces|piece)$/, m => `الشنطة، ${m[1]} ${m[1] === '1' ? 'قطعة' : 'قطع'}`],
    [/^Remove (.+) from your bag$/, m => `شيل ${m[1]} من شنطتك`],
    [/^(.+) ·$/, m => AR[m[1]] ? `${AR[m[1]]} ·` : null],
    [/^· (.+)$/, m => AR[m[1]] ? `· ${AR[m[1]]}` : null],
  ];
  const norm = s => s.replace(/\s+/g, ' ').trim();
  function tr(text, el) {
    const key = norm(text);
    if (!key) return null;
    if (Object.prototype.hasOwnProperty.call(AR, key)) return AR[key];
    for (const [re, fn, only] of RULES) {
      if (only && !only(el)) continue;
      const m = key.match(re);
      if (m) return fn(m);
    }
    return null;
  }
  // Text the person wrote stays as written.
  const KEEP = '[translate="no"],[dir="auto"],script,style,textarea,code,.product-name,.product-shop,.shop-name,.store-identity h1,.detail-copy h1,.detail-description,.store-description,.review-body,.review-who,.saved-name,.saved-shop,.rail-label,.detail-shop,.sticky-order-copy span,.search-hit-name,.dash-piece-name,.account-order-name,.summary-name,.order-detail-meta,.dash-review p,.search-hit strong';
  const done = new WeakMap();
  function textNode(node) {
    const el = node.parentElement;
    if (!el || el.closest(KEEP)) return;
    const value = node.nodeValue;
    if (done.get(node) === value) return;
    const out = tr(value, el);
    if (out != null) {
      if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', norm(value));
      const lead = value.match(/^\s*/)[0], trail = value.match(/\s*$/)[0];
      node.nodeValue = lead + out + trail;
    }
    done.set(node, node.nodeValue);
  }
  const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
  function attrs(el) {
    if (el.closest(KEEP) && !el.matches('[data-save],[data-unsave]')) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const out = tr(v, el);
      if (out != null && out !== v) el.setAttribute(a, out);
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { textNode(root); return; }
    if (root.nodeType !== 1) return;
    attrs(root);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = it.nextNode())) n.nodeType === 3 ? textNode(n) : attrs(n);
  }

  function switcher() {
    document.querySelectorAll('[data-lang-toggle]').forEach(b => {
      b.textContent = lang === 'ar' ? 'English' : 'العربية';
      b.lang = lang === 'ar' ? 'en' : 'ar';
      b.setAttribute('aria-label', lang === 'ar' ? 'View Finds in English' : 'عرض Finds بالعربية');
      b.onclick = () => set(lang === 'ar' ? 'en' : 'ar');
    });
  }
  function set(next) {
    try { localStorage.setItem(KEY, next); } catch {}
    const rest = sitePart().replace(/^ar(\/|$)/, '');
    const path = /^([ps]\/[^/]+\/?)?$/.test(rest) ? SITE_PATH + (next === 'ar' ? 'ar/' : '') + rest : location.pathname;
    if (path === location.pathname) location.reload();
    else location.assign(path + location.search + location.hash);
  }
  function start() {
    switcher();
    if (lang !== 'ar') return;
    walk(document.body);
    if (document.title) document.title = tr(document.title) || document.title;
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') textNode(m.target);
        else if (m.type === 'attributes') attrs(m.target);
        else m.addedNodes.forEach(walk);
      }
    }).observe(document.body, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS});
    const title = document.querySelector('title');
    if (title) new MutationObserver(() => { const t = tr(document.title); if (t && t !== document.title) document.title = t; }).observe(title, {childList: true, characterData: true, subtree: true});
  }
  if (lang === 'ar') { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }
  window.FINDS_I18N = {lang, locale: lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', t: s => (lang === 'ar' && tr(s)) || s, set};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
