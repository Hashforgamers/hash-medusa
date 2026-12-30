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
  description: "White-label cloud gaming at an all-in price per hour played, hosted at a cafe. Starts from the terms agreed with AnyGame on 30 December 2026.",
  body: {
    title: "Cloud Gaming Services Agreement", party_label: "Technology Partner",
    groups: [
      { title: "Term", fields: [
        { key: "start_date", label: "Start date", type: "date", required: true },
        { key: "term_days", label: "Length (days)", type: "number", required: true, default: "731", help: "731 days is two years that include the leap day in February 2028" },
        { key: "exit_days", label: "Hash may leave after (days)", type: "number", required: true, default: "90" },
      ] },
      { title: "Service", fields: [
        { key: "instances", label: "Gaming instances from day one", type: "number", required: true, default: "16" },
        { key: "host_cafe", label: "Cafe that hosts the machines", type: "text", required: true, default: "GamerzHideout", help: "Use the legal name if you have it" },
        { key: "scale_days", label: "Days to add instances Hash asks for", type: "number", required: true, default: "30" },
        { key: "uptime", label: "Uptime (%)", type: "percent", required: true, default: "98" },
        { key: "service_hours", label: "Hours the service must be up", type: "text", required: true, default: "24 hours a day, every day" },
        { key: "stream_quality", label: "Lowest acceptable stream", type: "text", required: true, default: "1080p at 60 frames per second", help: "On a gamer connection that meets the speed Hash publishes" },
        { key: "credit_percent", label: "Fee credit for each 1% below the uptime (%)", type: "percent", required: true, default: "5" },
        { key: "response_hours", label: "Fix a fault that stops sessions within (hours)", type: "number", required: true, default: "4" },
      ] },
      { title: "Money", fields: [
        { key: "total_rate", label: "All-in price per hour played (₹)", type: "money", required: true, default: "30", help: "The two shares below must add up to this" },
        { key: "partner_rate", label: "Technology Partner’s share per hour (₹)", type: "money", required: true, default: "8" },
        { key: "host_rate", label: "Host cafe’s share per hour (₹)", type: "money", required: true, default: "22" },
        { key: "gst_included", label: "Does the Technology Partner’s share include GST?", type: "yes_no", required: true, default: "Yes", help: "The host cafe’s share always includes any GST" },
        { key: "payout_day", label: "Payout day of the next month", type: "number", required: true, default: "7" },
      ] },
      { title: "Brand", fields: [
        { key: "credit_line", label: "Credit line", type: "text", required: true, default: "Powered by AnyGame" },
        { key: "credit_place", label: "Where it appears", type: "text", required: true, default: "once, at the bottom of the cloud gaming page in Hash’s app and website, in plain text no larger than 10 pixels" },
      ] },
      { title: "Protection", fields: [
        { key: "no_solicit_months", label: "No approaching Hash’s cafes and gamers, months after the end", type: "number", required: true, default: "12" },
        { key: "liability_cap", label: "Limit on each side’s liability", type: "text", required: true, default: "the higher of ₹10,00,000 and the total paid by Hash for the service in the 12 months before the claim" },
        { key: "dispute_route", label: "How disputes are decided", type: "select", options: ["Arbitration in Mumbai", "Courts in Mumbai"], required: true, default: "Arbitration in Mumbai" },
        { key: "hash_contact", label: "Hash contact for this deal", type: "text", help: "Name, phone, email" },
      ] },
    ],
    sections: [
      { title: "What this agreement covers", clauses: [
        { text: "The Technology Partner supplies a cloud gaming service that Hash offers to its gamers under Hash’s own brand. An “instance” is one gaming PC, real or virtual, that streams games to one gamer at a time." },
        { text: "The machines are hosted at {{host_cafe}} (the “Host Cafe”). An “hour played” is an hour in which a gamer who booked through Hash is connected to a working instance and can play." },
        { text: "This agreement covers cloud gaming only. Nothing is owed on Hash’s walk-in, booking, tournament, marketplace, food, subscription or other revenue." },
        { text: "Hash may use other cloud gaming suppliers. It does not promise any number of gamers or hours." },
      ] },
      { title: "Term and Hash’s right to leave", clauses: [
        { text: "This agreement runs from {{start_date}} to {{end_date}}. It does not renew automatically." },
        { text: "After the first {{exit_days}} days, Hash may end this agreement at any time and for any reason by written notice. It ends on the date Hash states in the notice." },
        { text: "Hash may end this agreement immediately by written notice, including in the first {{exit_days}} days, if quality is poor. Quality is poor if in any calendar month uptime is below {{uptime}}, or more than 5% of hours played fall below the stream quality in this agreement, or if a fault that stops sessions is not fixed within 48 hours." },
        { text: "Hash pays no exit fee, penalty or charge for unused time when it leaves. It pays only for hours already played." },
        { text: "The Technology Partner commits for the full term. It may end this agreement only under the section on ending for breach." },
      ] },
      { title: "The service", clauses: [
        { text: "The Technology Partner provides {{instances}} instances for Hash from the start date, with the machines, software, operating system, streaming, game library, game saves, storage, servers, internet data transfer, metering, monitoring, maintenance and technical support they need." },
        { text: "When Hash asks in writing for more instances, the Technology Partner will add them within {{scale_days}} days on the same prices and terms. If it cannot, it will say so within 7 days and Hash may get them elsewhere." },
        { text: "The Technology Partner alone is responsible to Hash for uptime and the quality of the whole service, including the machines, power, internet and staff at the Host Cafe. A failure at the Host Cafe counts as a failure by the Technology Partner." },
        { text: "If the Host Cafe closes or stops hosting, the Technology Partner will move the instances to another site that Hash accepts, at no cost to Hash." },
        { text: "Hash provides the gamers, the app, bookings, payments from gamers, marketing and first-line gamer support." },
        { text: "Neither Party has to share source code. The Parties will agree the connection between their systems in writing before launch." },
      ] },
      { title: "Session reports", clauses: [
        { text: "The Technology Partner will record every session played through Hash and report each one to Hash. The report shows the session code, the gamer’s random code, the instance, the game, the start and end time, the minutes played, the stream quality, and why the session ended, including any fault." },
        { text: "Hash gets this data live through an API, together with the status of each instance. A session appears within 5 minutes of ending." },
        { text: "Within 2 days after each calendar month ends, the Technology Partner also sends a full report of that month’s sessions and uptime in a spreadsheet format. Hash checks it against its own session records before paying." },
        { text: "Reports carry no name, phone number, email or other detail that shows who a gamer is. They must be complete and correct, and the Technology Partner keeps them for the whole term and one year after it. Hash owns them and may audit the records behind them on 7 days’ notice." },
        { text: "If a report is missing, late or wrong, Hash’s records are used and payment for the sessions in doubt waits until the report is put right." },
      ] },
      { title: "Service level", clauses: [
        { text: "The service will be up for at least {{uptime}} of each calendar month, measured across all instances. It must be up {{service_hours}}. An instance is up when a gamer can start and play a session on it." },
        { text: "Planned maintenance does not count as downtime if Hash agreed to it at least 48 hours ahead and it is no more than 4 hours in a month. Power and internet failures at the Host Cafe do count." },
        { text: "Streams will run at {{stream_quality}} or better when the gamer’s connection meets the speed Hash publishes." },
        { text: "The Technology Partner will fix a fault that stops sessions within {{response_hours}} hours of a report or alert, at any time of day." },
        { text: "For each full or part 1% that uptime is below {{uptime}} in a month, the Technology Partner’s fee for that month is reduced by {{credit_percent}}, up to 50%. The Parties accept this as a fair estimate of Hash’s loss from downtime. It does not limit Hash’s right to end this agreement." },
      ] },
      { title: "Price", clauses: [
        { text: "The all-in price is {{total_rate}} for each hour played. It covers the instance, the game, internet data transfer, hosting, electricity, licences, maintenance and support. Hash owes nothing else to the Technology Partner or the Host Cafe for the service." },
        { text: "The all-in price is made up of {{partner_rate}} an hour for the Technology Partner and {{host_rate}} an hour for the Host Cafe." },
        { text: "There is no minimum. Hash pays only for hours actually played. Part hours are charged by the minute." },
        { text: "Nothing is charged for idle instances, waiting or loading time, tests, sessions that fail, or time refunded to a gamer because of a fault in the service." },
        { text: "These prices are fixed for the whole term, including for added instances." },
        { text: "Hash alone sets the prices, offers and refunds for gamers. The Technology Partner has no say in them, no share in them and no right to be told Hash’s margin." },
      ] },
      { title: "Billing, payment and tax", clauses: [
        { text: "Accounts are settled at the end of each month. Hash’s session records decide the hours played. Hash sends a statement for each calendar month. The Technology Partner may question it within 15 days with its own records, and the Parties will correct any proven mistake in the next payment." },
        { text: "Hash pays the Technology Partner {{partner_rate}} an hour, and pays the Host Cafe {{host_rate}} an hour, each into its own bank account. The Host Cafe is paid under a separate agreement and invoice. The Technology Partner has no claim to the Host Cafe’s share. Paying them separately does not reduce the Technology Partner’s responsibility for the whole service." },
        { text: "Hash pays by day {{payout_day}} of the next month, or 7 days after it receives a correct invoice if that is later. Undisputed amounts are paid on time while a difference is checked. Hash may take fee credits and other undisputed amounts owed to it off a payment." },
        { text: "A change of bank account counts only after the Technology Partner’s signatory confirms it by email and by phone." },
        { text: "The Technology Partner’s share includes GST, which its invoice will show separately within the price. The Host Cafe’s share includes any GST.", when: { field: "gst_included", is: "Yes" } },
        { text: "The Technology Partner’s share does not include GST, which is added on a valid tax invoice. The Host Cafe’s share includes any GST.", when: { field: "gst_included", is: "No" } },
        { text: "The Technology Partner is registered for GST. It will issue valid tax invoices and file its returns on time. If Hash loses input tax credit because it did not, it will make good that amount with any interest and penalty." },
        { text: "Hash deducts income tax at source where the law requires it, and gives the certificate for it. An amount deducted counts as paid." },
      ] },
      { title: "Brand", clauses: [
        { text: "The service is white label. Gamers reach it only through Hash, and it carries only Hash’s brand. The Technology Partner’s name and marks will not appear in the stream, desktop, launcher, messages, support, invoices to gamers or anywhere else a gamer can see, except as stated in this section." },
        { text: "Hash will show one credit line, “{{credit_line}}”. It appears {{credit_place}}. It has no logo and no link." },
        { text: "The Technology Partner will not name Hash, or say that it works with Hash, in marketing or public statements without Hash’s written approval." },
      ] },
      { title: "Games and licences", clauses: [
        { text: "The Technology Partner alone is responsible for game licences. It warrants that throughout the term it holds every right, licence and permission needed to host, run and stream each game commercially to Hash’s gamers in India. This includes the terms of publishers and game stores, and licences for the operating system, graphics drivers and other software. It applies also where a gamer signs in with their own game account." },
        { text: "It will give Hash a list of the games offered and proof of its rights when asked. It will not offer pirated games or shared accounts, or a game whose publisher or anti-cheat system does not allow cloud streaming. It will remove a game within 24 hours if its rights are questioned or Hash asks." },
        { text: "It will not offer online money games, betting or gambling, or advertise them. It will follow the law on online gaming and give Hash the age rating of each game." },
        { text: "The Technology Partner will indemnify Hash, its directors and its staff against every claim, notice, loss, damages, fine and reasonable legal cost that arises from a game, licence or other intellectual property used in the service. Hash will tell it promptly about a claim, and it will not settle a claim in a way that admits fault by Hash or costs Hash money without Hash’s written consent." },
      ] },
      { title: "Gamer data", clauses: [
        { text: "Hash’s gamers and their data belong with Hash. Hash will identify a gamer to the Technology Partner only by a random code. It will not share a name, phone number, email or payment detail." },
        { text: "The Technology Partner will not ask gamers for personal data, try to work out who a gamer is, or combine session data with other data. It may use a gamer’s network address only to carry the stream and to keep the security logs the law requires." },
        { text: "Where the Technology Partner or the Host Cafe handles any personal data, it does so only as Hash’s data processor under the Digital Personal Data Protection Act, 2023, on Hash’s written instructions and only to run the service. It will not sell it, use it for advertising or for training software, or track the behaviour of children." },
        { text: "It will protect data with encryption, access controls, monitoring and backups, keep it in India, and keep the logs the law requires. It may use another company to handle the data only with Hash’s written approval and on the same terms." },
        { text: "Each instance returns to a clean state after every session, with game sign-ins, files and browsing data erased. Game saves stay private to the gamer’s code." },
        { text: "The Technology Partner will tell Hash about any suspected data breach or security incident within 24 hours, with the details Hash needs to inform the authorities and gamers, and will help fix it at its own cost." },
        { text: "When this agreement ends, it will hand over game saves in a usable form and then delete all gamer data within 30 days and confirm this in writing. It may keep only the session reports described in this agreement and what the law requires, for as long as each requires." },
        { text: "Hash may check that this section is being followed, on 7 days’ notice, or at once after an incident." },
      ] },
      { title: "Hash’s cafes and gamers", clauses: [
        { text: "During this agreement, the Technology Partner will not approach Hash’s gamers, or cafes that Hash introduced, to sell them cloud gaming, booking or cafe management services, or to move them away from Hash." },
        { text: "It will not solicit those gamers and cafes for {{no_solicit_months}} months after this agreement ends. Cafes that were its customers before Hash introduced them, and general advertising not aimed at them, are not covered." },
      ] },
      { title: "Ownership", clauses: [
        { text: "Each Party keeps its own software, trademarks and other intellectual property. Each gives the other a limited right to use them only for this agreement and only while it runs. Session records and gamer feedback belong to Hash." },
      ] },
      { title: "Confidentiality", clauses: confidentiality },
      { title: "Responsibility", clauses: [
        { text: "Each Party confirms that it has the power to sign this agreement and will follow the laws that apply to it." },
        { text: "Each Party is responsible for loss caused by its own breach. The Technology Partner will indemnify Hash against claims by gamers, the Host Cafe or authorities that arise from its breach of the section on gamer data." },
        { text: "Each Party’s total liability under this agreement is limited to {{liability_cap}}." },
        { text: "That limit does not apply to the indemnities, the sections on games and licences, gamer data, confidentiality and Hash’s cafes and gamers, unpaid fees, fraud, wilful misconduct, or anything the law does not allow a Party to limit." },
        { text: "A Party is not in breach while an event beyond its reasonable control, such as a natural disaster or government order, stops it from performing and it does what it can to recover. A power, internet, equipment or supplier failure that ordinary backup would have covered is not such an event. If it lasts more than 15 days, Hash may end this agreement." },
      ] },
      { title: "Ending for breach and handover", clauses: [
        { text: "Either Party may end this agreement by written notice if the other commits a serious breach and does not put it right within 15 days of being told. The Technology Partner may end it for non-payment only if an undisputed amount is still unpaid 30 days after a written reminder." },
        { text: "Hash may end this agreement immediately for fraud, unlawful conduct, a claim over game licences, a data breach caused by the Technology Partner, or if the Technology Partner becomes insolvent or stops business." },
        { text: "The Technology Partner may not suspend the service while this agreement runs, except where the law requires it or to stop an active security threat." },
        { text: "When this agreement ends, the Technology Partner will honour sessions already booked for up to 30 days if Hash asks, at the same prices, and help move gamers’ saves to another service. Hash will settle undisputed amounts owed up to the last hour played." },
        { text: "Sections that by their nature should continue, including payment, licences and indemnity, data, confidentiality and disputes, continue after the end." },
      ] },
      { title: "General terms", clauses: [
        { text: "The Parties are independent contractors. Neither may bind the other, and nothing here creates a partnership, joint venture or employment." },
        { text: "Changes to this agreement need the written approval of both Parties, including by accepted electronic signature. Notices are sent by email to the contacts in this agreement." },
        { text: "The Technology Partner may not transfer or subcontract this agreement, apart from hosting at the Host Cafe, without Hash’s written consent. Hash may transfer it to a group company or to a buyer of its business by written notice." },
        { text: "Indian law governs this agreement. The Parties will first try to settle a dispute in good faith between their signatories within 30 days." },
        { text: "A dispute that is not settled will be decided by one arbitrator appointed by both Parties, under the Arbitration and Conciliation Act, 1996. The seat is Mumbai and the language is English. Either Party may ask the courts in Mumbai for urgent orders.", when: { field: "dispute_route", is: "Arbitration in Mumbai" } },
        { text: "The courts in Mumbai alone decide a dispute that is not settled.", when: { field: "dispute_route", is: "Courts in Mumbai" } },
        { text: "The Parties share stamp duty on this agreement equally and accept electronic signatures. If a court finds part of this agreement invalid, the rest stays in force. Not using a right is not giving it up." },
        { text: "This agreement and its schedules are the whole agreement between the Parties on its subject and replace earlier proposals and messages about it." },
      ] },
    ],
    schedules: [
      { title: "COMMERCIAL TERMS", rows: [
        { label: "All-in price", text: "{{total_rate}} for each hour played" },
        { label: "Technology Partner’s share", text: "{{partner_rate}} an hour" },
        { label: "Host Cafe’s share", text: "{{host_rate}} an hour" },
        { label: "Monthly minimum", text: "None. Hash pays only for hours played" },
        { label: "GST", text: "Included in both shares", when: { field: "gst_included", is: "Yes" } },
        { label: "GST", text: "Added to the Technology Partner’s share. Included in the Host Cafe’s share", when: { field: "gst_included", is: "No" } },
        { label: "Who Hash pays", text: "The Technology Partner and the Host Cafe separately, into their own bank accounts" },
        { label: "Payout", text: "Monthly, by day {{payout_day}} of the next month, on Hash’s session records" },
        { label: "Price to gamers", text: "Set by Hash alone" },
      ] },
      { title: "SERVICE AND CONTACTS", rows: [
        { label: "Term", text: "{{start_date}} to {{end_date}}. Hash may leave after {{exit_days}} days, or at once if quality is poor" },
        { label: "Instances", text: "{{instances}}, hosted at {{host_cafe}}" },
        { label: "Uptime", text: "{{uptime}} of each month" },
        { label: "Stream quality", text: "{{stream_quality}} or better" },
        { label: "Session reports", text: "Every session, live through an API and in a full monthly report" },
        { label: "Credit line", text: "{{credit_line}}" },
        { label: "Hash contact", text: "{{hash_contact}}", when: { field: "hash_contact" } },
        { label: "Technology Partner contact", text: "{{signatory_name}}, {{contact_email}}" },
      ] },
    ],
    summary: [
      { label: "Price", text: "{{total_rate}} per hour played" },
      { label: "Monthly minimum", text: "none" },
      { label: "Uptime", text: "{{uptime}}" },
      { label: "Term", text: "{{start_date}} to {{end_date}}" },
    ],
  },
}

const cloudHost: AgreementTemplate = {
  id: "builtin_cloud_host", name: "Cloud gaming host cafe", vertical: "cafes", built_in: true,
  description: "For the cafe that hosts cloud gaming machines and is paid its own share per hour played. Goes with the cloud gaming technology partner contract.",
  body: {
    title: "Cloud Gaming Host Agreement", party_label: "Host Cafe",
    groups: [
      { title: "Hosting", fields: [
        { key: "start_date", label: "Start date", type: "date", required: true },
        { key: "term_days", label: "Length (days)", type: "number", required: true, default: "731", help: "Keep the same as the technology partner’s contract" },
        { key: "exit_days", label: "Hash may leave after (days)", type: "number", required: true, default: "90" },
        { key: "tech_partner", label: "Technology partner whose machines are hosted", type: "text", required: true, default: "AnyGame" },
        { key: "instances", label: "Gaming instances hosted", type: "number", required: true, default: "16" },
        { key: "uptime", label: "Uptime (%)", type: "percent", required: true, default: "98" },
      ] },
      { title: "Money", fields: [
        { key: "host_rate", label: "Host Cafe’s share per hour played (₹)", type: "money", required: true, default: "22" },
        { key: "gst_registered", label: "Is the Host Cafe registered for GST?", type: "yes_no", required: true, default: "No", help: "The price includes any GST either way" },
        { key: "payout_day", label: "Payout day of the next month", type: "number", required: true, default: "7" },
      ] },
      { title: "Protection", fields: [
        { key: "no_solicit_months", label: "No approaching Hash’s online gamers, months after the end", type: "number", required: true, default: "12" },
        { key: "liability_cap", label: "Limit on each side’s liability", type: "text", required: true, default: "the higher of ₹10,00,000 and the total paid by Hash to the Host Cafe in the 12 months before the claim" },
      ] },
    ],
    sections: [
      { title: "What this agreement covers", clauses: [
        { text: "The Host Cafe hosts {{instances}} cloud gaming instances supplied by {{tech_partner}}, which Hash offers to its gamers under Hash’s own brand. An “hour played” is an hour in which a gamer who booked through Hash is connected to a working instance and can play." },
        { text: "This agreement covers cloud gaming only. It does not change any other agreement between Hash and the Host Cafe." },
      ] },
      { title: "Term", clauses: [
        { text: "This agreement runs from {{start_date}} to {{end_date}}. It does not renew automatically." },
        { text: "Hash may end it by written notice at any time after the first {{exit_days}} days, or immediately if uptime in a calendar month is below {{uptime}} or if Hash’s agreement with {{tech_partner}} ends. Hash pays no exit fee, only for hours already played." },
        { text: "The Host Cafe may end it by 60 days’ written notice after the first {{exit_days}} days. Either Party may end it if the other commits a serious breach and does not put it right within 15 days of being told." },
      ] },
      { title: "What the Host Cafe provides", clauses: [
        { text: "The Host Cafe provides safe space, electricity with backup, cooling, internet and on-site help for the instances, at its own cost, and lets {{tech_partner}} reach them for repairs." },
        { text: "It keeps the instances powered, connected and open to {{tech_partner}} at all times, so that the service can reach {{uptime}} uptime in each calendar month. It will tell Hash and {{tech_partner}} about any outage at once." },
        { text: "{{tech_partner}} alone answers to Hash for uptime and the quality of the service. The Host Cafe pays no uptime credits to Hash, but stays responsible for its own breach of this agreement." },
        { text: "It will not use the instances for anything else while they are kept for Hash, open or copy what is on them, or watch a gamer’s session." },
        { text: "It has the permissions, licences and landlord consent it needs to host the instances, and follows the law on safety and cafes." },
      ] },
      { title: "Price and payment", clauses: [
        { text: "Hash pays the Host Cafe {{host_rate}} for each hour played. This covers everything the Host Cafe provides. Part hours are charged by the minute." },
        { text: "There is no minimum. Nothing is paid for idle instances, tests, failed sessions or time refunded to a gamer because of a fault in the service. The price is fixed for the whole term." },
        { text: "Accounts are settled at the end of each month. Hash’s session records decide the hours played. Hash sends a statement and pays by day {{payout_day}} of the next month, or 7 days after it receives a correct invoice if that is later, to the Host Cafe’s own bank account. The Host Cafe may question a statement within 15 days." },
        { text: "A change of bank account counts only after the Host Cafe’s signatory confirms it by email and by phone." },
        { text: "The price includes any GST. It does not go up if the Host Cafe registers for GST, or has to pay it, during this agreement." },
        { text: "The Host Cafe declares that it is not registered for GST and that the law does not require it to be. Each month it gives Hash a signed bill that shows its name, address, PAN, the hours played and the amount, says that it is not registered for GST, and charges no GST.", when: { field: "gst_registered", is: "No" } },
        { text: "The Host Cafe will watch its total yearly turnover from all its business, register when the law requires it, and tell Hash in writing within 7 days if it applies for registration, becomes registered or passes the limit. From then on it gives Hash valid tax invoices within the same price. It will make good any tax, interest or penalty that Hash has to pay because this declaration was wrong or late.", when: { field: "gst_registered", is: "No" } },
        { text: "The Host Cafe is registered for GST. It gives Hash valid tax invoices and files its returns on time. If Hash loses input tax credit because it did not, the Host Cafe will make good that amount with any interest and penalty.", when: { field: "gst_registered", is: "Yes" } },
        { text: "The Host Cafe gives Hash a copy of its PAN before the first payment. Hash deducts income tax at source where the law requires it, at the higher rate if there is no valid PAN, and gives the certificate for it. An amount deducted counts as paid." },
        { text: "The price is for a hosting service, counted by hours played. Hash does not rent or occupy any part of the cafe, and no part of the price is rent. Hash buys this service for its own business and is itself the supplier to gamers." },
        { text: "Hash alone sets the prices, offers and refunds for gamers. The Host Cafe has no claim on them, or on Hash for amounts owed by {{tech_partner}}." },
      ] },
      { title: "Brand, gamers and data", clauses: [
        { text: "The service carries Hash’s brand. The Host Cafe may not name Hash in marketing beyond what Hash approves in writing." },
        { text: "The Host Cafe will not collect data about cloud gamers or try to work out who they are. If it comes across personal data, it will keep it confidential, use it only on Hash’s instructions and tell Hash within 24 hours about any loss or leak. Both Parties will follow the Digital Personal Data Protection Act, 2023." },
        { text: "During this agreement and for {{no_solicit_months}} months after it, the Host Cafe will not solicit gamers it met only through Hash’s cloud gaming to move them away from Hash. Its own walk-in customers are not covered." },
      ] },
      { title: "Confidentiality", clauses: confidentiality },
      { title: "Responsibility", clauses: [
        { text: "Each Party is responsible for loss caused by its own breach, and for its own taxes, staff and legal duties. The Host Cafe is responsible for theft of or damage to the instances caused by its carelessness." },
        { text: "Each Party’s total liability under this agreement is limited to {{liability_cap}}. The limit does not apply to fraud, wilful misconduct, unpaid fees, breach of the terms on data and confidentiality, or anything the law does not allow a Party to limit." },
        { text: "A Party is not in breach while an event beyond its reasonable control stops it from performing. A power or internet failure that ordinary backup would have covered is not such an event." },
      ] },
      { title: "General terms", clauses: [
        ...general.slice(0, 2),
        { text: "The Host Cafe may not transfer this agreement without Hash’s written consent. Hash may transfer it to a group company or to a buyer of its business by written notice." },
        { text: "Indian law governs this agreement. The Parties will first try to settle a dispute in good faith within 30 days. After that, one arbitrator appointed by both Parties decides it under the Arbitration and Conciliation Act, 1996, with its seat in Mumbai. Either Party may ask the courts in Mumbai for urgent orders." },
        { text: "The Parties share stamp duty equally and accept electronic signatures. If a court finds part of this agreement invalid, the rest stays in force." },
        { text: "This agreement and its schedule are the whole agreement between the Parties on cloud gaming hosting." },
      ] },
    ],
    schedules: [{ title: "COMMERCIAL TERMS", rows: [
      { label: "Host Cafe earns", text: "{{host_rate}} for each hour played" },
      { label: "Monthly minimum", text: "None" },
      { label: "GST", text: "Price includes any GST. The Host Cafe is not registered", when: { field: "gst_registered", is: "No" } },
      { label: "GST", text: "Price includes GST", when: { field: "gst_registered", is: "Yes" } },
      { label: "Payout", text: "Settled at month end, paid by day {{payout_day}} of the next month" },
      { label: "Instances", text: "{{instances}}, supplied by {{tech_partner}}" },
      { label: "Term", text: "{{start_date}} to {{end_date}}" },
      { label: "Host Cafe contact", text: "{{signatory_name}}, {{contact_email}}" },
    ] }],
    summary: [
      { label: "Price", text: "{{host_rate}} per hour played" },
      { label: "Monthly minimum", text: "none" },
      { label: "Term", text: "{{start_date}} to {{end_date}}" },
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

export const BUILT_IN: AgreementTemplate[] = [cloudGaming, cloudHost, partnership]
