// Draft "Marketplace Vendor & Brand Pilot Partnership Agreement" from the Hash 30-day pilot template.
// Produces a self-contained printable HTML document (Save as PDF from the print dialog).
// Pure function: the final contract body is hashed (SHA-256), so output must be deterministic for the same input.

export type ContractInput = {
  trading_name: string;
  legal_name: string;
  constitution: string;
  gstin: string;
  pan: string;
  address: string;
  pickup_address: string;
  signatory_name: string;
  signatory_title: string;
  contact_email: string;
  contact_phone: string;
  commission_pct: string;
  pilot_days: string;
  start_date: string; // yyyy-mm-dd
  featured_days: string;
  social_post_week: string;
  settlement: string;
  hash_signatory_name: string;
  hash_signatory_title: string;
};

export const blankContract = (): ContractInput => ({
  trading_name: '', legal_name: '', constitution: '', gstin: '', pan: '', address: '', pickup_address: '',
  signatory_name: '', signatory_title: '', contact_email: '', contact_phone: '',
  commission_pct: '5', pilot_days: '30', start_date: '', featured_days: '', social_post_week: '', settlement: '',
  hash_signatory_name: '', hash_signatory_title: '',
});

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const v = (value: string, placeholder: string) => (value.trim() ? esc(value.trim()) : `<span class="ph">[${esc(placeholder)}]</span>`);

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
function inWords(n: number) {
  if (n <= 20) return NUMBER_WORDS[n];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? `-${NUMBER_WORDS[n % 10]}` : ''}`;
  return String(n);
}

function formatDate(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}
function endDate(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime()) || !days) return '';
  d.setDate(d.getDate() + days - 1);
  return formatDate(d.toISOString().slice(0, 10));
}

export function contractReference(input: ContractInput, now = new Date()) {
  // Callers store the reference on the contract so it does not change between renders.
  const slug = (input.trading_name || input.legal_name || 'VENDOR').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 12) || 'VENDOR';
  return `HFG/VENDOR/${now.getFullYear()}/${slug}/DRAFT`;
}

export function contractFileName(input: ContractInput) {
  const slug = (input.trading_name || input.legal_name || 'vendor').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vendor';
  return `hash-pilot-agreement-${slug}-draft`;
}

export type ContractMode = 'draft' | 'final';
export function buildContractHtml(input: ContractInput, opts: { mode?: ContractMode; reference?: string; toolbar?: boolean; appendix?: string } = {}) {
  const mode = opts.mode || 'draft';
  const days = Math.max(1, Math.min(365, Math.round(Number(input.pilot_days) || 30)));
  const pct = (() => { const n = Number(input.commission_pct); return Number.isFinite(n) ? `${Number(n.toFixed(2))}` : '[X]'; })();
  const pctWords = (() => { const n = Number(input.commission_pct); return Number.isInteger(n) && n >= 0 && n <= 100 ? `${inWords(n)} percent` : `${pct} percent`; })();
  const vendor = v(input.trading_name, 'VENDOR TRADING NAME');
  const vendorPlain = input.trading_name.trim() ? esc(input.trading_name.trim()) : 'Vendor';
  const start = input.start_date ? formatDate(input.start_date) : '';
  const end = input.start_date ? endDate(input.start_date, days) : '';
  const ref = esc(opts.reference || contractReference(input));
  const signatory = input.signatory_name.trim() ? `${esc(input.signatory_name.trim())}${input.signatory_title.trim() ? `, ${esc(input.signatory_title.trim())}` : ''}` : '<span class="ph">[AUTHORISED SIGNATORY NAME, DESIGNATION]</span>';
  const contact = [input.signatory_name.trim(), input.contact_email.trim(), input.contact_phone.trim()].filter(Boolean).map(esc).join(' | ') || '<span class="ph">[NAME | EMAIL | PHONE]</span>';
  const row = (label: string, value: string) => `<tr><th>${label}</th><td>${value}</td></tr>`;
  const clause = (n: string, text: string) => `<div class="cl"><span class="n">${n}</span><p>${text}</p></div>`;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(contractFileName(input))}</title>
<style>
@page{size:A4;margin:18mm 16mm}
body{font-family:Georgia,'Times New Roman',serif;color:#111;font-size:11pt;line-height:1.45;margin:0 auto;max-width:820px;padding:24px}
h1{font-size:17pt;text-align:center;margin:0;letter-spacing:.5px}
h1+h1{margin-bottom:6px}
.draft.final{color:#05603a}
.draft{text-align:center;color:#b42318;font-weight:bold;font-size:10pt;margin:4px 0 12px;letter-spacing:.6px}
.meta{border-top:1px solid #111;border-bottom:1px solid #111;padding:6px 0;font-size:9.5pt;text-align:center;margin-bottom:14px}
h2{font-size:12pt;margin:18px 0 6px;page-break-after:avoid}
.cl{display:flex;gap:10px;margin:0 0 6px}.cl .n{min-width:34px;font-weight:bold}.cl p{margin:0;text-align:justify}
p{margin:0 0 8px;text-align:justify}
table{width:100%;border-collapse:collapse;margin:6px 0 10px;font-size:10pt;page-break-inside:avoid}
th,td{border:1px solid #999;padding:6px 8px;vertical-align:top;text-align:left}th{width:42%;background:#f3f3f3;font-weight:600}
.ph{background:#fff3c4;color:#7a4b00;padding:0 2px}
.sig td,.sig th{height:28px}
.note{font-size:9pt;color:#444;border-top:1px solid #ccc;padding-top:8px;margin-top:16px}
.toolbar{position:sticky;top:0;background:#fff;padding:8px 0 12px;display:flex;gap:8px;justify-content:flex-end}
.toolbar button{font:600 13px system-ui,sans-serif;padding:8px 14px;border-radius:6px;border:1px solid #888;background:#fff;cursor:pointer}
.toolbar button.primary{background:#0b0b6b;color:#fff;border-color:#0b0b6b}
@media print{.toolbar{display:none}body{padding:0}.ph{background:none;color:#000}}
</style></head><body>
${opts.toolbar === false ? '' : '<div class="toolbar"><button class="primary" onclick="window.print()">Print / Save as PDF</button></div>'}
<h1>MARKETPLACE VENDOR &amp; BRAND</h1><h1>PILOT PARTNERSHIP AGREEMENT</h1>
${mode === 'final' ? '<div class="draft final">EXECUTION COPY — SIGNED ELECTRONICALLY (SEE SIGNATURE CERTIFICATE)</div>' : '<div class="draft">DRAFT FOR REVIEW — NOT EFFECTIVE UNTIL SIGNED</div>'}
<div class="meta">Agreement reference: ${ref} &nbsp;|&nbsp; Pilot: ${days} days &nbsp;|&nbsp; Commission: ${pct}% &nbsp;|&nbsp; Hash checkout + Delhivery fulfilment</div>

<h2>Parties</h2>
<p>HASHFORGAMERS PRIVATE LIMITED (“Hash”), CIN U72900MH2021PTC359189, GSTIN 27AAFCH7912J1ZC, registered office at Mira Road, Mumbai, Maharashtra, India, represented by an authorised signatory; and</p>
<p>${vendor}, operated by ${v(input.legal_name, 'EXACT LEGAL ENTITY / PROPRIETOR NAME')}${input.constitution.trim() ? ` (${esc(input.constitution.trim())})` : ''}, GSTIN ${v(input.gstin, 'IF APPLICABLE')}, PAN ${v(input.pan, 'TO BE PROVIDED')}, principal address ${v(input.address, 'TO BE PROVIDED')}, represented by ${signatory} (subject to confirmation of signing authority) (“Vendor”). Together, the “Parties”.</p>

<h2>1. Purpose, scope and pilot period</h2>
${clause('1.1', `Hash appoints Vendor on a non-exclusive basis to offer approved genuine gaming accessories and related products on Hash Marketplace. No minimum sales volume, guaranteed revenue, or exclusivity is promised.`)}
${clause('1.2', `Pilot duration is ${inWords(days)} (${days}) consecutive days beginning on the mutually agreed go-live date: ${v(start, 'START DATE')}, ending ${v(end, 'END DATE')}. An extension or revised fee requires written agreement; no automatic renewal applies.`)}
${clause('1.3', `Hash supplies marketplace discovery, checkout, order-management interface and integrated logistics coordination. Vendor remains responsible for its products, prices, inventory, packing, dispatch preparation, tax invoices and warranties.`)}

<h2>2. Catalogue and onboarding</h2>
${clause('2.1', `Vendor will provide accurate names, photographs, specifications, variants, MRP/selling price, GST/HSN, stock, packaged weight/dimensions, product origin/labels, warranty and return information, and pickup contact details for each approved SKU.`)}
${clause('2.2', `Vendor will maintain accurate listing and stock details through the Hash Partner Portal (https://partners.hashforgamers.com/hash-portal) or a mutually agreed onboarding process. Hash may suspend misleading, unsafe, counterfeit, unlawful, or materially inaccurate listings.`)}
${clause('2.3', `Listing and onboarding are free during the ${days}-day pilot. Initial SKU shortlist and any subsequent additions require mutual approval.`)}

<h2>3. Orders, checkout, invoicing and attribution</h2>
${clause('3.1', `Customers discover Vendor products on Hash Marketplace and pay directly through Hash checkout. Hash creates a corresponding order for Vendor in the Partner Portal. The Parties do not require third-party referral links, codes, or an external checkout integration for this pilot.`)}
${clause('3.2', `Each eligible sale is attributable using the Hash order ID, Vendor SKU/order allocation, payment confirmation, delivery status and refund/return status in the platform records. An order is counted once only.`)}
${clause('3.3', `Proposed seller-of-record model: Vendor is the seller of record and issues the compliant customer tax invoice; Hash acts as marketplace payment collection/settlement facilitator. The Parties must verify payment-flow, GST/TCS/TDS and invoicing treatment with their advisers before first live order.`)}

<h2>4. Commission, fees and payout reconciliation</h2>
${clause('4.1', `Hash earns ${/^(eight|eleven|8|11(\D|$)|18)/.test(pctWords) ? 'an' : 'a'} ${pctWords} (${pct}%) commission solely on eligible orders that are paid, accepted and delivered, and not cancelled or fully refunded. Commission base is actual product selling value after seller-funded discounts, excluding GST and separately charged shipping. Partial refunds reduce the commission base proportionately. GST on commission is additional where applicable.`)}
${clause('4.2', `Vendor onboarding and product listing fees are ₹0 during the pilot. No fee or deduction other than the agreed commission, applicable tax/statutory deductions, or other items expressly approved in Schedule B may be charged to Vendor.`)}
${clause('4.3', `Hash will provide an itemised order-wise reconciliation at pilot close and, if applicable, at each calendar-month close, including payment status, eligible value, commission, GST, shipping, refunds and net payable. Disputed items must identify order IDs; undisputed balances remain payable according to the agreed settlement timetable.`)}
${clause('4.4', `The settlement frequency, payout due date, payment gateway fee allocation, shipping fees, platform/customer fees (if any), statutory deductions, and chargeback/return treatment are OPEN ITEMS for Schedule B. No deduction from Vendor proceeds will be assumed from any separate vendor agreement.`)}

<h2>5. Delhivery logistics and fulfilment</h2>
${clause('5.1', `After Hash confirms a paid order, Vendor accepts/rejects it in the Partner Portal, picks and securely packs the correct goods, marks ready to ship, books the shipment via Hash-integrated Delhivery, prints and attaches the shipping label, and hands the parcel to Delhivery at collection.`)}
${clause('5.2', `Hash coordinates integrated shipment booking/status visibility and assists with tracking exceptions. Vendor is responsible for accurate dimensions, packaging, supporting documentation, stock availability, correct items and timely handover.`)}
${clause('5.3', `Pickup address, order-response targets, booking/dispatch SLA, forward and reverse delivery charges, return-to-origin rules, and responsibility for loss or damage will be recorded in Schedule C before launch. Delhivery service availability remains subject to its operating network and terms.`)}

<h2>6. Returns, refunds, customer care and warranty</h2>
${clause('6.1', `Hash will provide the initial customer-facing marketplace support channel and route product/fulfilment queries to Vendor. Vendor will address product authenticity, defects, replacement, warranty, product description and Vendor-controlled packing issues.`)}
${clause('6.2', `Customer cancellation, replacement, refund, RTO, reverse-logistics and warranty rights will follow the approved published policy and applicable Indian law. Parties will reconcile their respective costs on a documented, cause-based basis, without duplicate recovery.`)}

<h2>7. Promotional commitments and brand use</h2>
${clause('7.1', `During the pilot Hash proposes (a) a curated ${vendorPlain} collection/listing presence for the pilot period, (b) a featured discovery placement for ${v(input.featured_days ? `${input.featured_days} days` : '', 'AGREED NUMBER OF DAYS')}, and (c) one introductory community or social media post during ${v(input.social_post_week, 'AGREED DATE/WEEK')}. Exact location, creative and duration must be confirmed by both Parties before publication.`)}
${clause('7.2', `Basic agreed promotional placement above is included at no additional Vendor charge. Paid advertisements, influencer campaigns, sponsored placements, discounts and giveaways require a separate written scope and funding approval.`)}
${clause('7.3', `Each Party retains its marks and intellectual property. Vendor gives Hash a limited, revocable-on-termination permission to use approved product imagery, catalogue text and ${vendorPlain} marks for platform listings and agreed pilot promotions only. Neither Party may publish a press release using the other’s name without prior approval.`)}

<h2>8. Data, confidentiality and compliance</h2>
${clause('8.1', `Parties will use customer and transaction information only for legitimate ordering, payment, dispatch, customer support, reconciliation and legal compliance. They will maintain reasonable security safeguards and promptly notify one another of material incidents affecting shared data.`)}
${clause('8.2', `Both Parties will comply with applicable consumer protection, e-commerce, advertising, taxation, product safety and privacy requirements. Vendor warrants it is authorised to sell the goods and their images/descriptions. Each Party retains liability for its own statutory duties and its own breaches.`)}
${clause('8.3', `Non-public business terms, pricing and operational data will be held confidential, excluding information already public or legally required to be disclosed. Confidentiality continues for two years after termination, subject to applicable law.`)}

<h2>9. Suspension, termination and close-out</h2>
${clause('9.1', `Either Party may end the pilot for convenience on three (3) calendar days’ written notice. Immediate suspension/termination may be used for fraud, counterfeit goods, material safety/security risk or unlawful conduct. For other material remediable breaches, the affected Party will provide written notice and three (3) calendar days to remedy.`)}
${clause('9.2', `Termination stops new orders but does not remove obligations to complete/resolve accepted orders, process legitimate returns and refunds, provide customer remedies, remit undisputed settlements, or fulfil tax/reporting obligations.`)}
${clause('9.3', `The Parties will review pilot performance (orders, delivery success, customer issues, commissions and promotional activity) and may negotiate a separate extension. No new commission or paid subscription starts automatically.`)}

<h2>10. General terms and dispute resolution</h2>
${clause('10.1', `Parties are independent contractors; neither may bind the other. Amendments, material fee changes and commercial add-ons require mutual written approval (including accepted e-signatures).`)}
${clause('10.2', `Parties will first attempt to resolve written disputes through designated contacts within 30 days. Indian law will govern; subject to mandatory statutory forums, courts of competent jurisdiction in Mumbai, Maharashtra will have jurisdiction <span class="ph">[SUBJECT TO VENDOR REVIEW]</span>.`)}
${clause('10.3', `Neither Party limits statutory consumer rights. Liability caps, detailed indemnities and insurance requirements, if necessary, must be mutually agreed in a signed addendum before launch; nothing in this draft assumes terms from a separate vendor agreement.`)}

<h2>SCHEDULE A — PARTY AND PILOT DETAILS</h2>
<table>
${row('Vendor legal name / constitution', `${v(input.legal_name, 'TO BE CONFIRMED — trading name alone is insufficient')}${input.constitution.trim() ? ` / ${esc(input.constitution.trim())}` : ''}`)}
${row('Founder / contact', contact)}
${row('Vendor registered &amp; pickup addresses', `${v(input.address, 'REGISTERED ADDRESS — TO BE PROVIDED')}<br>Pickup: ${input.pickup_address.trim() ? esc(input.pickup_address.trim()) : input.address.trim() ? 'Same as registered address' : '<span class="ph">[TO BE PROVIDED]</span>'}`)}
${row('Vendor GSTIN / PAN / bank beneficiary', `${v(input.gstin, 'GSTIN')} / ${v(input.pan, 'PAN')} / <span class="ph">[BANK DETAILS — PROVIDED AND VERIFIED SECURELY IN PARTNER PORTAL]</span>`)}
${row('Pilot start and end', `${v(start, 'GO-LIVE DATE')} to ${v(end, `${days}-DAY END DATE`)}`)}
${row('Approved initial SKUs', '<span class="ph">[TO BE ATTACHED AFTER REVIEW]</span>')}
${row('Operational portal', 'https://partners.hashforgamers.com/hash-portal')}
</table>

<h2>SCHEDULE B — COMMERCIAL ELECTIONS</h2>
<table>
${row('Pilot commission', `${pct}% of eligible net product value, excluding GST and shipping`)}
${row('Listing / onboarding', 'Free for the pilot')}
${row('Basic promotion', 'Curated collection + featured discovery + 1 social/community post, as jointly approved')}
${row('Settlement frequency &amp; payout deadline', v(input.settlement, 'AGREE BEFORE LAUNCH'))}
${row('Payment gateway fee and allocation', '<span class="ph">[AGREE BEFORE LAUNCH — DO NOT ASSUME A RATE OR PASS-THROUGH]</span>')}
${row('Customer platform fee (if any)', '<span class="ph">[CONFIRM AND DISCLOSE AT CHECKOUT]</span>')}
${row('Forward / reverse shipping allocation', '<span class="ph">[AGREE DELHIVERY RATE CARD AND RESPONSIBILITIES]</span>')}
${row('Refunds, reserves and chargebacks', '<span class="ph">[AGREE METHOD, TIME LIMITS AND EVIDENCE]</span>')}
${row('Tax deductions and invoices', 'As legally applicable, subject to finance/tax verification')}
</table>

<h2>SCHEDULE C — OPERATIONS AND PROMOTION APPROVAL</h2>
<table>
${row('Order workflow', 'Hash payment → Vendor accepts → pick/pack → Delhivery booking → label → pickup → tracking')}
${row('Order response / dispatch targets', '<span class="ph">[AGREE BEFORE LAUNCH]</span>')}
${row('Pickup details / days / contact', input.pickup_address.trim() || input.contact_phone.trim() ? `${esc(input.pickup_address.trim() || input.address.trim())}${input.contact_phone.trim() ? ` | ${esc(input.contact_phone.trim())}` : ''} | <span class="ph">[PICKUP DAYS]</span>` : '<span class="ph">[AGREE BEFORE LAUNCH]</span>')}
${row('Returns / RTO address and policy', '<span class="ph">[AGREE BEFORE LAUNCH]</span>')}
${row('Featured placement location and duration', input.featured_days ? `${esc(input.featured_days)} days — <span class="ph">[LOCATION]</span>` : '<span class="ph">[AGREE BEFORE LAUNCH]</span>')}
${row('Introductory social post and approval', input.social_post_week.trim() ? `${esc(input.social_post_week.trim())} — <span class="ph">[CHANNEL AND CREATIVE APPROVAL]</span>` : '<span class="ph">[CHANNEL, DATE AND CREATIVE APPROVAL]</span>')}
${row('Support/escalation contacts', `Hash: <span class="ph">[CONTACT]</span> | ${vendorPlain}: ${input.contact_email.trim() || input.contact_phone.trim() ? esc([input.contact_email.trim(), input.contact_phone.trim()].filter(Boolean).join(', ')) : '<span class="ph">[CONTACT]</span>'}`)}
</table>

<h2>${mode === 'final' ? 'EXECUTION' : 'EXECUTION — SIGN ONLY AFTER OPEN ITEMS ARE AGREED'}</h2>
<table class="sig">
<tr><th style="width:50%">For Hashforgamers Private Limited</th><th>For ${vendorPlain}${input.legal_name.trim() ? ` / ${esc(input.legal_name.trim())}` : ' / <span class="ph">[LEGAL ENTITY]</span>'}</th></tr>
<tr><td>Authorised signatory: ${v(input.hash_signatory_name, 'NAME')}</td><td>Authorised signatory: ${v(input.signatory_name, 'NAME')}${input.signatory_name.trim() && mode !== 'final' ? ' <span class="ph">[VERIFY]</span>' : ''}</td></tr>
<tr><td>Designation: ${v(input.hash_signatory_title, 'TITLE')}</td><td>Designation: ${v(input.signatory_title, 'TITLE')}</td></tr>
${mode === 'final' ? '<tr><td>Signature: signed electronically, see certificate</td><td>Signature: signed electronically, see certificate</td></tr>' : '<tr><td>Signature:</td><td>Signature:</td></tr>\n<tr><td>Date:</td><td>Date:</td></tr>'}
</table>
${mode === 'final' ? '' : `<p class="note">Drafting note: This is a proposed commercial agreement for negotiation, not legal or tax advice. Confirm legal entity, financial flows, fee allocation, settlement terms, fulfilment SLAs and consumer-policy compliance before signature or live transactions. Highlighted items are open and must be completed before signature.</p>`}
${opts.appendix || ''}
</body></html>`;
}
