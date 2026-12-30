import type { AgreementBody, AgreementClause, Vertical } from "./agreement-engine"

// Starting points that ship with the code. The console copies one into each new contract, where fields and clauses can be
// changed, or saves a changed copy as a new template in the database. Changing these never touches an existing contract.
export type AgreementTemplate = { id: string; name: string; vertical: Vertical; description: string; body: AgreementBody; built_in?: boolean }

/** Clauses that read the same in every agreement. */
const confidentiality: AgreementClause[] = [
  { text: "Each Party will keep the other’s non-public business terms, pricing, technical information and operational data confidential and use them only for this agreement. This does not cover information that is already public or that the law requires a Party to disclose." },
  { text: "Confidentiality continues for two years after this agreement ends, subject to applicable law." },
]
const general: AgreementClause[] = [
  { text: "The Parties are independent contractors. Neither may bind the other, and nothing here creates a partnership, joint venture or employment." },
  { text: "Changes to this agreement need the written approval of both Parties, including by accepted electronic signature." },
  { text: "Neither Party may transfer this agreement without the other’s written consent." },
  { text: "The Parties will first try to settle a dispute in good faith through their named contacts within 30 days. Indian law governs this agreement, and the courts of competent jurisdiction in Mumbai, Maharashtra have jurisdiction." },
  { text: "This agreement and its schedules are the whole agreement between the Parties on its subject and replace earlier proposals and messages about it." },
]
const ending = (label: string): AgreementClause[] => [
  { text: "Either Party may end this agreement by giving {{notice_days}} days’ written notice." },
  { text: "A Party may suspend or end this agreement immediately for fraud, unlawful conduct or a serious security risk. For any other material breach, the affected Party will give written notice and seven days to put it right." },
  { text: `Ending this agreement does not remove amounts already earned. Hash will settle undisputed amounts owed to the ${label} up to the last day.` },
]
const notice = { key: "notice_days", label: "Notice to end the agreement (days)", type: "number" as const, required: true }

const cloudGaming: AgreementTemplate = {
  id: "builtin_cloud_gaming", name: "Cloud gaming technology partner", vertical: "cloud_gaming", built_in: true,
  description: "White-label streaming platform, flat rate per streamed hour, pilot at named cafes. Starts from the 30 December offer to AnyGame.",
  body: {
    title: "Cloud Gaming Partnership Agreement", party_label: "Technology Partner",
    groups: [
      { title: "Pilot", fields: [
        { key: "start_date", label: "Start date", type: "date", required: true },
        { key: "term_days", label: "Pilot length (days)", type: "number", required: true, default: "90" },
        { key: "pilot_cafes", label: "Pilot cafes and PCs", type: "textarea", required: true, default: "GamerzHideout (16 PCs)\nV1 Esports (10 PCs)", help: "One cafe per line" },
        notice,
      ] },
      { title: "Money", fields: [
        { key: "hourly_rate", label: "Technology Partner’s rate per streamed hour (₹)", type: "money", required: true, default: "6", help: "Paid by Hash, before GST" },
        { key: "minimum_guarantee", label: "Fixed monthly minimum?", type: "yes_no", required: true, default: "No" },
        { key: "minimum_amount", label: "Monthly minimum (₹)", type: "money", required: true, when: { field: "minimum_guarantee", is: "Yes" } },
        { key: "volume_step", label: "Lower rate at higher volume?", type: "yes_no", required: true, default: "No" },
        { key: "volume_hours", label: "Hours a month before the lower rate starts", type: "number", required: true, when: { field: "volume_step", is: "Yes" } },
        { key: "volume_rate", label: "Rate for hours above that (₹)", type: "money", required: true, when: { field: "volume_step", is: "Yes" } },
        { key: "cafe_fee", label: "Cafe upgrade and support, per PC per month (₹)", type: "money", default: "100", help: "Paid by cafes that opt in, never by Hash. Leave empty if there is none." },
        { key: "payout_day", label: "Payout day of the next month", type: "number", required: true, default: "7" },
      ] },
      { title: "Service", fields: [
        { key: "uptime", label: "Uptime target in cloud hours (%)", type: "percent", help: "Leave empty for no target" },
        { key: "response_hours", label: "Reply to urgent faults within (hours)", type: "number", help: "Leave empty for no target" },
        { key: "hash_contact", label: "Hash contact for this deal", type: "text", help: "Name, phone, email" },
      ] },
      { title: "Protection", fields: [
        { key: "no_direct_sale", label: "Partner may not sell directly to cafes Hash brings?", type: "yes_no", required: true, default: "Yes" },
        { key: "no_direct_months", label: "For how many months after the end", type: "number", when: { field: "no_direct_sale", is: "Yes" }, help: "Leave empty for the term only" },
        { key: "liability_cap", label: "Limit on each side’s liability", type: "text", help: "For example: fees paid in the last 3 months. Leave empty for no clause." },
      ] },
    ],
    sections: [
      { title: "Purpose and scope", clauses: [
        { text: "Hash offers cloud gaming to gamers on idle PCs at partner cafes. The Technology Partner supplies the platform that runs those PCs and streams the games." },
        { text: "This agreement covers cloud gaming only. Hash’s walk-in, booking, tournament, marketplace, food and subscription revenue is separate, and nothing is owed on it." },
        { text: "Walk-in customers come first. Each cafe decides which PCs and hours are released for cloud gaming. A session that has started or been booked is not cut short to free a PC." },
      ] },
      { title: "Pilot", clauses: [
        { text: "The pilot runs for {{term_days}} days, from {{start_date}} to {{end_date}}, at:\n{{pilot_cafes}}" },
        { text: "Before the pilot ends, the Parties will review streamed hours, quality, gamer demand and server cost. Continuing after the pilot, adding cafes on other terms or changing a rate needs written agreement. Nothing renews automatically." },
      ] },
      { title: "What each Party provides", clauses: [
        { text: "The Technology Partner provides diskless boot, operating system and driver updates, the game library, game saves, streaming, servers, metering, monitoring and technical support, and pays its own hosting and data transfer costs." },
        { text: "Hash provides the gamers, the app, bookings, payments, invoicing, marketing, cafe sales and first-line gamer support." },
        { text: "The Technology Partner will keep the platform available for at least {{uptime}} of released cloud hours in each month, not counting power or internet failures at a cafe.", when: { field: "uptime" } },
        { text: "The Technology Partner will reply to a fault that stops sessions within {{response_hours}} hours of Hash reporting it.", when: { field: "response_hours" } },
        { text: "Neither Party has to share source code or repositories. The Parties will agree the connection between their systems in writing before launch." },
      ] },
      { title: "Fees and payment", clauses: [
        { text: "Hash pays the Technology Partner {{hourly_rate}} for each completed and paid streaming hour. Part hours are paid in proportion. Payment fees are not deducted from this rate." },
        { text: "For streamed hours above {{volume_hours}} in a calendar month, the rate is {{volume_rate}} an hour.", when: { field: "volume_step", is: "Yes" } },
        { text: "There is no fixed monthly minimum. The rate applies from the first streamed hour.", when: { field: "minimum_guarantee", is: "No" } },
        { text: "If the fees for a full calendar month are below {{minimum_amount}}, Hash pays {{minimum_amount}} for that month.", when: { field: "minimum_guarantee", is: "Yes" } },
        { text: "A cafe that opts in to the upgrade and support service pays {{cafe_fee}} per PC per month. The cafe owes this fee, not Hash.", when: { field: "cafe_fee" } },
        { text: "Hash pays no setup, licence or other fee unless both Parties agree it in writing first. Hash sets the price gamers pay." },
        { text: "Refunded, failed and test sessions are not paid. If a gamer is refunded for part of a session, only the paid part counts." },
        { text: "Rates exclude GST. GST is added on a valid tax invoice where it applies, and tax is deducted at source where the law requires it." },
        { text: "Hash pays by day {{payout_day}} of the next month, with a statement of every session. The Technology Partner’s metering and Hash’s booking records are compared each month. Undisputed amounts are paid on time while a difference is checked." },
      ] },
      { title: "Brand and customers", clauses: [
        { text: "The service is fully white label. Hash For Gamers is the only brand shown in software, dashboards, interfaces, marketing and any place a gamer or cafe can see." },
        { text: "Hash owns the relationship with its gamers and cafes, and their data. The Technology Partner may use that data only to run the service, and will return or delete it when this agreement ends, except records the law requires it to keep." },
        { text: "During this agreement, the Technology Partner will not sell cloud gaming or cafe management services directly to cafes Hash brings.", when: { field: "no_direct_sale", is: "Yes" } },
        { text: "This continues for {{no_direct_months}} months after this agreement ends. Cafes that were already the Technology Partner’s customers before Hash introduced them are not covered.", when: { field: "no_direct_months" } },
      ] },
      { title: "Technology and games", clauses: [
        { text: "Each Party keeps its own software, trademarks and other intellectual property. Each gives the other a limited right to use them only for this agreement and only while it runs." },
        { text: "Gamers use their own game accounts or free-to-play titles. The Technology Partner will not supply pirated games or shared accounts, and will not offer a game online where its publisher or anti-cheat system does not allow it." },
        { text: "The Technology Partner confirms that it has the rights needed to provide its platform." },
      ] },
      { title: "Security and privacy", clauses: [
        { text: "The Technology Partner will return each PC to a clean state after every session, keep game saves private to each gamer and protect data with reasonable security measures." },
        { text: "A Party that finds a security incident affecting shared systems or personal data will tell the other without delay and within 24 hours. Both Parties will follow Indian data protection law." },
      ] },
      { title: "Confidentiality", clauses: confidentiality },
      { title: "Responsibility", clauses: [
        { text: "Each Party is responsible for its own legal and tax duties, and for loss caused by its own breach of this agreement." },
        { text: "Each Party’s total liability under this agreement is limited to {{liability_cap}}. The limit does not apply to fraud, unpaid fees, breach of confidentiality or anything the law does not allow a Party to limit.", when: { field: "liability_cap" } },
      ] },
      { title: "Ending the agreement", clauses: [...ending("Technology Partner"), { text: "The Technology Partner will help move cafes and gamers’ game saves to another setup in an orderly way during the notice period." }] },
      { title: "General terms", clauses: general },
    ],
    schedules: [
      { title: "COMMERCIAL TERMS", rows: [
        { label: "Technology Partner earns", text: "{{hourly_rate}} for every completed and paid streaming hour" },
        { label: "Higher volume", text: "{{volume_rate}} an hour above {{volume_hours}} hours a month", when: { field: "volume_step", is: "Yes" } },
        { label: "Monthly minimum", text: "None", when: { field: "minimum_guarantee", is: "No" } },
        { label: "Monthly minimum", text: "{{minimum_amount}}", when: { field: "minimum_guarantee", is: "Yes" } },
        { label: "Cafe upgrade and support", text: "{{cafe_fee}} per PC per month, paid by cafes that opt in", when: { field: "cafe_fee" } },
        { label: "Taxes", text: "Rates exclude GST" },
        { label: "Payout", text: "Monthly, by day {{payout_day}} of the next month, with a session statement" },
      ] },
      { title: "PILOT AND CONTACTS", rows: [
        { label: "Pilot period", text: "{{start_date}} to {{end_date}} ({{term_days}} days)" },
        { label: "Pilot cafes", text: "{{pilot_cafes}}" },
        { label: "Uptime target", text: "{{uptime}} of released cloud hours", when: { field: "uptime" } },
        { label: "Hash contact", text: "{{hash_contact}}", when: { field: "hash_contact" } },
        { label: "Technology Partner contact", text: "{{signatory_name}}, {{contact_email}}" },
      ] },
    ],
    summary: [
      { label: "Rate", text: "{{hourly_rate}} per streamed hour" },
      { label: "Monthly minimum", text: "{{minimum_amount}}", when: { field: "minimum_guarantee", is: "Yes" } },
      { label: "Monthly minimum", text: "none", when: { field: "minimum_guarantee", is: "No" } },
      { label: "Pilot", text: "{{term_days}} days from {{start_date}}" },
    ],
  },
}

const partnership: AgreementTemplate = {
  id: "builtin_partnership", name: "General partnership", vertical: "other", built_in: true,
  description: "A short agreement for any vertical: what each side does, how it is paid, and when it ends.",
  body: {
    title: "Partnership Agreement", party_label: "Partner",
    groups: [
      { title: "The work", fields: [
        { key: "purpose", label: "What this partnership is for", type: "textarea", required: true },
        { key: "partner_provides", label: "What the partner provides", type: "textarea", required: true },
        { key: "hash_provides", label: "What Hash provides", type: "textarea", required: true },
      ] },
      { title: "Dates", fields: [
        { key: "start_date", label: "Start date", type: "date", required: true },
        { key: "term_days", label: "Length (days)", type: "number", required: true, default: "90" },
        notice,
      ] },
      { title: "Money", fields: [
        { key: "payment_model", label: "How it is paid", type: "select", options: ["Fixed fee", "Revenue share", "No payment"], required: true, default: "Fixed fee" },
        { key: "payer", label: "Who pays", type: "select", options: ["Hash pays the partner", "The partner pays Hash"], required: true, default: "Hash pays the partner", when: { field: "payment_model", is: "Fixed fee" } },
        { key: "fee", label: "Fee (₹)", type: "money", required: true, when: { field: "payment_model", is: "Fixed fee" } },
        { key: "fee_for", label: "Fee covers", type: "text", required: true, help: "For example: each month, each event, the whole project", when: { field: "payment_model", is: "Fixed fee" } },
        { key: "share", label: "Partner’s share of net revenue (%)", type: "percent", required: true, when: { field: "payment_model", is: "Revenue share" } },
        { key: "share_of", label: "Revenue that is shared", type: "text", required: true, when: { field: "payment_model", is: "Revenue share" } },
        { key: "payout_terms", label: "When it is paid", type: "text", required: true, default: "Within 15 days of a valid invoice", when: { field: "payment_model", not: "No payment" } },
      ] },
    ],
    sections: [
      { title: "Purpose", clauses: [{ text: "{{purpose}}" }] },
      { title: "Term", clauses: [{ text: "This agreement runs for {{term_days}} days, from {{start_date}} to {{end_date}}. It does not renew automatically." }] },
      { title: "What each Party provides", clauses: [{ text: "The Partner provides:\n{{partner_provides}}" }, { text: "Hash provides:\n{{hash_provides}}" }] },
      { title: "Fees and payment", clauses: [
        { text: "{{payer}} {{fee}} for: {{fee_for}}.", when: { field: "payment_model", is: "Fixed fee" } },
        { text: "The Partner earns {{share}} of net revenue from: {{share_of}}. Net revenue is the money received, less GST, payment fees and refunds. Hash sends a statement with each payment.", when: { field: "payment_model", is: "Revenue share" } },
        { text: "No money is owed by either Party under this agreement.", when: { field: "payment_model", is: "No payment" } },
        { text: "Payment is made: {{payout_terms}}.", when: { field: "payout_terms" } },
        { text: "Amounts exclude GST. GST is added on a valid tax invoice where it applies, and tax is deducted at source where the law requires it.", when: { field: "payout_terms" } },
      ] },
      { title: "Brand, content and data", clauses: [
        { text: "Each Party keeps its own trademarks, content, software and data, and gives the other a limited right to use them only for this agreement and only while it runs." },
        { text: "Neither Party may issue a press release or announcement about the other without written approval. Each Party will protect personal data it receives and use it only for this agreement." },
      ] },
      { title: "Confidentiality", clauses: confidentiality },
      { title: "Ending the agreement", clauses: ending("Partner") },
      { title: "General terms", clauses: general },
    ],
    schedules: [{ title: "SUMMARY", rows: [
      { label: "Period", text: "{{start_date}} to {{end_date}}" },
      { label: "Fee", text: "{{fee}} ({{fee_for}}). {{payer}}.", when: { field: "payment_model", is: "Fixed fee" } },
      { label: "Revenue share", text: "{{share}} of {{share_of}}", when: { field: "payment_model", is: "Revenue share" } },
      { label: "Partner contact", text: "{{signatory_name}}, {{contact_email}}" },
    ] }],
    summary: [
      { label: "Fee", text: "{{fee}} ({{fee_for}})", when: { field: "payment_model", is: "Fixed fee" } },
      { label: "Partner’s share", text: "{{share}}", when: { field: "payment_model", is: "Revenue share" } },
      { label: "Term", text: "{{term_days}} days from {{start_date}}" },
    ],
  },
}

export const BUILT_IN: AgreementTemplate[] = [cloudGaming, partnership]
