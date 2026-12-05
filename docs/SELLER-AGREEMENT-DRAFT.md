# Finds seller agreement: DRAFT v1 for review

> **Superseded (December 2026):** the current draft is on the site at `#/legal/sellers` (source `legal.js`), and the open decisions are in `docs/LEGAL-DRAFTS.md`. This version still describes the piece review queue and Finds deciding disputes, both of which the site no longer does.

> **Status: draft for Aly's review. Not shown to sellers yet.** It's built into the seller onboarding in Stage 8.1 only after you approve the wording. When it's live, each seller's acceptance is stored with the version number and date.
>
> The text below follows the rules the site already enforces. Points marked **[TO CONFIRM]** need your decision; they're also listed at the end.

---

## Selling on Finds

**Version 1, [date of approval]**

Welcome to Finds. These are the terms for selling on Finds. Please read them before you start. Ticking "I have read and accept the seller agreement" means you agree to them.

### 1. What Finds is

Finds is a curated marketplace for independent Egyptian fashion sellers, starting in Alexandria. Sellers join by invitation only. Finds provides your shop page, product listings, order handling, notifications and order tracking for your buyers.

### 2. Your shop and your pieces

- List only pieces you own and have in hand, ready to deliver.
- Use real photos of the actual piece, and describe it honestly: size, condition and any flaws.
- Don't list counterfeit, stolen or unsafe items, or anything illegal to sell in Egypt.
- Finds reviews new pieces before they appear on the site. Finds may approve, edit or decline a piece, or ask you to change it. While your shop is new, every piece is reviewed. Finds may later let trusted shops publish directly.
- When you first join, Finds may set up your shop and import your existing pieces for you. After that, you manage your shop yourself.

### 3. Orders

- When a buyer orders a piece, it is reserved for them straight away, and no one else can buy it. Keep the piece for that buyer.
- Contact the buyer to arrange delivery and payment. Then update the order in your dashboard as it moves: **In transit**, then **Delivered**.
- Ship within the delivery times shown on your shop. If an order isn't in transit within **[4] days**, Finds is notified and may contact you. **[TO CONFIRM]**
- Only cancel an order for a real reason: the buyer can't be reached, the buyer refused delivery, or the piece is no longer available. Choose the reason in your dashboard.
- Buyers may ask to cancel before the order is in transit. Answer their request in your dashboard.

### 4. Payments from buyers

- Buyers pay **you directly**, by cash on delivery or by InstaPay to your InstaPay details. Finds does not collect or hold buyers' money.
- Keep your InstaPay details in your dashboard correct. They're shown to buyers who choose InstaPay.
- Mark an order **Paid** in your dashboard only after you've checked the money actually arrived.
- If Finds adds card or other online payments later, they will come with their own terms, and you'll be asked to accept them first. Bank details are not required unless you choose online payouts.

### 5. Finds' commission

- **No monthly fees and no subscription.**
- **Your first 14 days are commission-free.** They start the day your shop first goes live on Finds. **[TO CONFIRM: see question 1]** Orders placed during those 14 days are never charged commission, even if they complete later.
- After that, Finds earns **10% of the piece's price** on each **completed** order.
- An order is completed when the buyer confirms they received it, or **3 days** after you mark it delivered if the buyer hasn't reported a problem.
- **No commission** is charged on cancelled or returned orders, or on pieces you mark as sold outside Finds.
- If an order is returned after you have already paid its commission, the amount is credited to you.
- Your dashboard's **Balance** page shows what you owe. Pay Finds by InstaPay to **[Finds InstaPay details]**, then report the payment in your dashboard. Payment is due **[within X days / by the Xth of each month]**. **[TO CONFIRM]**

### 6. Delivery problems and disputes

- Buyers can report a problem within 3 days of delivery, for example not received, not as described, damaged or wrong item.
- If that happens, work with Finds to resolve it. Finds may decide the outcome of a dispute on a Finds order, including marking it returned.

### 7. Buyers' information

- Your dashboard shows a buyer's name, phone and address for an order. Use them **only** to deliver that order.
- Don't share buyers' information, add them to marketing lists, or contact them for anything unrelated to their order.

### 8. Suspension and removal

- Finds may hide a piece, or suspend or remove your shop, if you break this agreement, if buyers repeatedly report serious problems, or if you're inactive for a long time.
- When a shop is suspended or removed, its order and commission records are kept. Any commission you owe is still due.

### 9. Leaving Finds

You can ask Finds to close your shop at any time. Open orders must still be completed or cancelled properly, and outstanding commission is still due.

### 10. Changes to this agreement

If these terms change, the new version gets a new version number, and you'll be asked to accept it before you continue using your dashboard.

### 11. Contact

Questions? Message Finds from your dashboard, or contact us on Instagram at @finds.egypt.

---

## Questions for Aly before this goes live

1. **When do the 14 free days start?** You wrote "after a seller joins". The site starts the clock when the shop **first goes live**, and you can adjust that date in Admin → Commissions. I recommend keeping "first goes live". A seller you invite in January but launch in March otherwise loses their free days while their shop is still hidden. Confirm, or tell me to count from the invite date.
2. **Commission payment schedule:** when must sellers pay what they owe? For example, within 7 days of the order completing, or once a month.
3. **Your InstaPay details for commission payments.** `config.js` already has `alyrayan06@instapay` as the public Finds payment address. Is that the one?
4. **Shipping deadline:** the site flags orders not in transit after **4 days** (Admin → Settings). Keep 4 in the agreement?
5. **Sold elsewhere:** no commission is charged today when a seller marks a piece sold outside Finds. Keep it that way?
6. **Business name:** should the agreement name a person or a registered business as "Finds"?
7. **Arabic:** do you want an Arabic version shown alongside it?
