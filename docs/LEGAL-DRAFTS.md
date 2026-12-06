# Legal pages: drafts for the owner's review

The site shows four drafts at `#/legal`: Privacy policy, Terms of use, Buyer policies and Seller agreement (source: `legal.js`). Each carries a "Draft, under review. Not yet in force." label and the version "Draft 1, December 2026". Nothing asks buyers or sellers to accept them yet.

They describe what the site does today, checked against the code and database:

- Buyers pay sellers directly; Finds takes no buyer payments.
- Orders are confirmed on placement and can be cancelled until they're in transit.
- Shipped orders are presumed delivered after their delivery window plus a buffer. Buyers then have 3 days to confirm or report a problem, after which the order completes automatically.
- Disputes are settled between buyer and seller. Admins can see orders but can't change them.
- Pieces publish straight away. The review queue was removed in the seller-independence stage, so the old `SELLER-AGREEMENT-DRAFT.md` section 2 and section 6 are out of date. The site draft replaces them.
- Commission is 10% on completed orders. Orders placed in the shop's first 14 days from its commission start date are free. Nothing is charged on cancelled or returned orders, and returns already charged are credited back.
- Data is stored by Supabase (servers in Ireland, eu-west-1). The site is hosted on GitHub Pages. Order emails go through Gmail, which keeps a copy in the Sent folder. Map tiles come from OpenStreetMap, and saved pins open in Google Maps.
- The order and tracking endpoints keep a SHA-256 hash of the visitor's IP address for up to a day, as an abuse limit.
- Visit counts are cookie-free and store no IP address (Phase 6).
- Fonts are self-hosted. There are no advertising cookies or trackers.

The drafts make no guarantees and no claims of compliance with any law.

## Decisions needed before they go live

Each point is marked "To be confirmed" on the page where it applies.

1. **Who runs Finds:** a person's name or a registered business, and an address. This is needed for Privacy and Terms.
2. **Retention:** how long orders and commission records are kept before deletion or anonymisation. Egyptian tax and commercial record rules may set a minimum, so check with whoever handles Finds' accounts.
3. **Liability and governing law:** the limits of Finds' responsibility, and which courts and law apply. This needs a lawyer.
4. **Disputes:** whether Finds steps in when a buyer and seller can't agree. Today it can't: admins can't change orders.
5. **Commission payment terms:** when sellers must pay, and the Finds payment details. `config.js` lists a public InstaPay address; confirm it.
6. **New versions:** whether sellers must accept each new agreement version before using their dashboard. This would need a small database change to store acceptances.
7. **Arabic text:** the page titles and labels are translated. The legal text itself is shown in English with a note, because a legal translation should be reviewed by a person, not machine-translated.
8. **Legal review:** have the Privacy policy reviewed against Egypt's Personal Data Protection Law (No. 151 of 2020) before removing the draft label.
9. **Piece review:** CLAUDE.md lists "product review and approval before publication for newly onboarded sellers", but an earlier stage removed it on request. The drafts describe the current behaviour (direct publishing). Say if you want review back.

To publish a final version, edit `legal.js`: remove the `banner`, update `VERSION`, and replace each "To be confirmed" item.
