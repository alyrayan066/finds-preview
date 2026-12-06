// Legal pages: Privacy, Terms, Buyer policies and the Seller agreement.
// DRAFTS: shown with a "Draft, under review" label until the Finds owner approves them.
// Every statement describes what the site actually does today; open points read "To be confirmed".
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const VERSION = 'Draft 1, December 2026';
  const tbc = text => `<mark class="legal-tbc">To be confirmed: ${text}</mark>`;
  const contact = () => esc(window.FINDS_DATA?.policyEmail || 'Instagram @finds.egypt');

  const PAGES = {
    privacy: {
      title: 'Privacy policy',
      intro: 'What Finds collects, why, who sees it and how long it is kept.',
      body: () => `
<h2>Who runs Finds</h2>
<p>Finds is a marketplace for independent sellers, starting in Alexandria, Egypt. ${tbc('the name of the person or registered business that runs Finds, and its address')} You can reach Finds at ${contact()}.</p>

<h2>What we collect</h2>
<h3>When you order</h3>
<p>Your name, phone number, email address, city and delivery address (area, street, building, and optionally floor, apartment and a landmark), the piece you ordered, and the order's progress. A map pin is optional: your device's location is read only if you tap “Use my location”, and only the pin you confirm is saved.</p>
<h3>When you make an account</h3>
<p>Your email address and a password (stored by our sign-in provider in scrambled form, never readable by Finds), your name and phone number if you add them, saved addresses, the pieces you save, the shops you follow, your notification settings and the reviews you write.</p>
<h3>When you sell</h3>
<p>Your shop's details, payment instructions you write for buyers, your pieces and photos, your orders, and your commission and payment records with Finds.</p>
<h3>To stop abuse</h3>
<p>When you place or track an order, a one-way scrambled form of your internet (IP) address is kept for up to a day to limit repeated attempts. It can't be turned back into your address.</p>
<h3>Visit counts</h3>
<p>Finds counts page views per day, and the website a visitor came from (only its domain, such as instagram.com). These counts don't use cookies and don't store your IP address or anything that identifies you. If your browser sends a Do Not Track or Global Privacy Control signal, nothing is counted.</p>
<h3>On your device</h3>
<p>Your browser keeps your language choice, the pieces you saved before signing in, and your sign-in session. Finds uses no advertising cookies or third-party trackers.</p>

<h2>Why we use it</h2>
<ul>
<li>To pass your order to the seller so they can arrange payment and deliver it.</li>
<li>To email you about your order: confirmation and changes to its status.</li>
<li>To show your account, saved pieces, followed shops and notifications.</li>
<li>To work out the commission sellers owe Finds.</li>
<li>To keep the site safe and to sort out problems with orders.</li>
</ul>

<h2>Who sees it</h2>
<ul>
<li><strong>The seller of your order</strong> sees your name, phone, email, address and map pin, to deliver that order only.</li>
<li><strong>Finds admins</strong> can see orders, accounts and activity records to run the marketplace. They can't change your orders.</li>
<li><strong>Other buyers</strong> see your review with your first name only. Sellers see how many people follow or saved their shop and pieces, never who.</li>
<li><strong>Services Finds uses:</strong> Supabase stores the database, sign-in and photos (servers in Ireland, EU); GitHub Pages hosts the website; Google's Gmail sends order emails and keeps a copy of each in Finds' sent mail; OpenStreetMap shows the map when you pick a location; a saved map pin opens in Google Maps. Each handles data under its own privacy terms.</li>
</ul>
<p>Finds doesn't sell your data or use it for advertising.</p>

<h2>How long we keep it</h2>
<ul>
<li>Orders and commission records are kept for Finds' records. ${tbc('how many years orders are kept before they are deleted or anonymised')}</li>
<li>Scrambled IP records for abuse limits: up to a day.</li>
<li>Your account: until you delete it.</li>
</ul>

<h2>Your choices</h2>
<ul>
<li>Change your details, addresses and notification settings in your account.</li>
<li>Delete your account from the Account page. This deletes your login, saved details, addresses, saved pieces, follows and reviews. Orders you placed stay with their sellers so they can be delivered and recorded.</li>
<li>To see, correct or ask about your data, contact ${contact()}.</li>
</ul>

<h2>Changes</h2>
<p>When this policy changes, the new version and its date appear on this page.</p>`
    },

    terms: {
      title: 'Terms of use',
      intro: 'The rules for using the Finds website.',
      body: () => `
<h2>What Finds is</h2>
<p>Finds is a website where independent sellers in Egypt list one-of-a-kind pieces and buyers order them. Sellers are invited and approved by Finds. ${tbc('the name of the person or registered business that runs Finds')}</p>

<h2>Who you buy from</h2>
<p>When you order, you buy from the seller, not from Finds. The seller owns the piece, sets its price, describes it, arranges payment and delivers it. Finds doesn't take payments from buyers, hold money, or ship pieces.</p>

<h2>Using Finds</h2>
<ul>
<li>Give true details when you order or sign up, and keep your password private.</li>
<li>Order only pieces you intend to buy. Placing orders you don't mean to complete blocks the piece for other buyers.</li>
<li>Don't misuse the site: no attempts to break in, overload it, copy it in bulk, or harass sellers or buyers.</li>
<li>Reviews must be honest and about your own order. Finds may hide reviews that share personal details, insult people or aren't about the order, and records why.</li>
</ul>

<h2>Listings</h2>
<p>Sellers write their own listings and are responsible for them. Finds may hide pieces or suspend shops that break these terms or the seller agreement. Photos and descriptions belong to the sellers who made them.</p>

<h2>Accounts</h2>
<p>You can delete your account at any time from the Account page. Finds may suspend accounts that break these terms.</p>

<h2>Limits</h2>
<p>Finds works to keep the site running and accurate, but can't promise it will always be available or free of mistakes. ${tbc('the limits of Finds’ responsibility, and the law and courts that apply to these terms')}</p>

<h2>Changes and contact</h2>
<p>When these terms change, the new version and its date appear on this page. Questions: ${contact()}.</p>`
    },

    buyers: {
      title: 'Buyer policies',
      intro: 'Ordering, paying, cancelling, delivery and problems.',
      body: () => `
<h2>Ordering</h2>
<p>You can order with or without an account. Your order is confirmed as soon as you place it, and the piece is reserved for you so no one else can buy it. You get a confirmation email with your order number. Track it any time from “Track an order”.</p>

<h2>Paying</h2>
<p>Nothing is charged on Finds. The seller contacts you to arrange payment, for example cash on delivery or InstaPay, as described on their shop. Pay only the seller of your order, using the details they give you.</p>

<h2>Delivery</h2>
<p>The seller ships your order. Each shop shows its delivery times per city. They are the seller's estimates and start after payment. Confirm the delivery area and any delivery fee with the seller.</p>

<h2>Cancelling</h2>
<ul>
<li>You can cancel from the tracking page until the seller marks the order in transit.</li>
<li>Once it's in transit, you can ask the seller to cancel; they decide.</li>
<li>A seller can cancel if you can't be reached, refuse delivery, or the piece is no longer available. You're told by email.</li>
</ul>

<h2>After delivery</h2>
<ul>
<li>When the seller marks your order delivered, you have <strong>3 days</strong> to confirm you received it or report a problem (not received, not as described, damaged or wrong item).</li>
<li>If the seller doesn't mark an order delivered, it's treated as delivered once its delivery window, plus a few extra days, has passed. The same 3 days then apply.</li>
<li>If you do nothing, the order completes automatically.</li>
</ul>

<h2>Problems</h2>
<p>When you report a problem, the seller is told straight away. You sort it out together: the seller can take the piece back and mark the order returned, or you can withdraw your report once it's resolved. Finds admins can see reported problems, but Finds doesn't decide disputes or issue refunds, because payment goes to the seller directly. ${tbc('whether Finds steps in when a buyer and seller can’t agree, and how')}</p>

<h2>Reviews</h2>
<p>If you ordered from your account, you can review the shop once per completed order and edit it for 30 days. Your first name is shown with it. The seller can reply once.</p>

<h2>Contact</h2>
<p>Questions or complaints: ${contact()}.</p>`
    },

    sellers: {
      title: 'Seller agreement',
      intro: 'The terms for selling on Finds.',
      body: () => `
<h2>Joining</h2>
<p>Selling on Finds is by invitation. Finds approves each seller and decides when a shop goes live. There's no monthly fee or subscription.</p>

<h2>Your shop and pieces</h2>
<ul>
<li>List only pieces you own and can deliver, with real photos and honest descriptions of size, condition and any flaws.</li>
<li>Don't list counterfeit, stolen or unsafe items, or anything illegal to sell in Egypt.</li>
<li>Pieces you save are published straight away; you're responsible for what you list. Finds may hide a piece that breaks this agreement.</li>
<li>Finds may set up your shop and import your first pieces for you. After that, you manage your shop yourself.</li>
</ul>

<h2>Orders</h2>
<ul>
<li>An order reserves the piece for that buyer straight away. Keep it for them.</li>
<li>Contact the buyer to arrange payment and delivery, and update the order in your dashboard: in transit, then delivered.</li>
<li>If an order isn't in transit after a set number of days (currently 4), you and Finds are notified. Nothing is cancelled automatically.</li>
<li>Cancel only for a real reason: the buyer can't be reached, refused delivery, or the piece is no longer available.</li>
<li>Answer buyers' cancellation requests in your dashboard.</li>
</ul>

<h2>Payments from buyers</h2>
<p>Buyers pay you directly, in the ways your shop describes. Finds doesn't collect or hold buyers' money. Keep your payment instructions accurate.</p>

<h2>Commission</h2>
<ul>
<li>Finds charges <strong>10% of the piece's price</strong> on each <strong>completed</strong> order.</li>
<li>Orders placed in your shop's <strong>first 14 days</strong> are commission-free, counted from your commission start date (normally the day your shop first goes live), by the date each order was placed.</li>
<li>An order completes when the buyer confirms it, or automatically 3 days after delivery if no problem is reported.</li>
<li>No commission on cancelled or returned orders. If a returned order was already charged, it's credited back to you.</li>
<li>Your dashboard's Balance page shows what you owe. Pay Finds and report the payment there; Finds confirms it once received. ${tbc('when commission must be paid, and the Finds payment details')}</li>
</ul>

<h2>Problems with orders</h2>
<p>Buyers can report a problem within 3 days of delivery. You're notified straight away. Work it out with the buyer: take the piece back and mark the order returned, or the buyer withdraws the report. Finds can see reported problems but doesn't change your orders.</p>

<h2>Buyers' information</h2>
<p>Use a buyer's name, phone and address only to deliver their order. Don't share it, add it to marketing lists, or contact buyers about anything else.</p>

<h2>Reviews and the Verified mark</h2>
<p>Buyers who ordered from an account can review your shop after a completed order. You can reply once to each review. Finds may hide reviews that break the rules, and records why. Finds may add a “Verified by Finds” mark with a public note saying what it checked.</p>

<h2>Suspension and leaving</h2>
<p>Finds may hide pieces or suspend a shop that breaks this agreement or gets repeated serious complaints. You can delete your seller account once your open orders are finished and your commission is paid. Order and commission records are kept either way.</p>

<h2>Changes</h2>
<p>When this agreement changes, the new version and its date appear on this page. ${tbc('whether sellers must accept each new version before using their dashboard')} Questions: ${contact()}.</p>`
    }
  };
  const ORDER = ['privacy', 'terms', 'buyers', 'sellers'];

  function nav(current) {
    return `<nav class="legal-nav" aria-label="Legal pages">${ORDER.map(k => `<a href="#/legal/${k}"${k === current ? ' aria-current="page"' : ''}>${esc(PAGES[k].title)}</a>`).join('')}</nav>`;
  }
  const banner = '<p class="legal-draft" role="note"><strong>Draft, under review.</strong> Not yet in force. The wording may change before Finds adopts it.</p>';
  const arabicNote = () => window.FINDS_I18N?.lang === 'ar' ? '<p class="legal-lang-note">The Arabic version of this page is being prepared. The English text is shown below.</p>' : '';

  function page(key) {
    const p = PAGES[key];
    if (!p) {
      return `<div class="legal-layout"><section class="page-intro"><h1>Legal</h1><p>How Finds handles your data, and the rules for buyers and sellers.</p></section>${banner}
        <div class="legal-index">${ORDER.map(k => `<a class="policy-card" href="#/legal/${k}"><h2>${esc(PAGES[k].title)}</h2><p>${esc(PAGES[k].intro)}</p></a>`).join('')}</div></div>`;
    }
    return `<div class="legal-layout">${nav(key)}<section class="page-intro"><h1>${esc(p.title)}</h1><p>${esc(p.intro)}</p></section>${banner}${arabicNote()}
      <article class="legal-body" lang="en" dir="ltr" translate="no"><p class="legal-version">${esc(VERSION)}</p>${p.body()}</article></div>`;
  }
  const title = key => PAGES[key]?.title || 'Legal';
  window.FINDS_LEGAL = {page, title, keys: ORDER};
})();
