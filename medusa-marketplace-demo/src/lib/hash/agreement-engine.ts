// Agreements built from data: a body lists the form fields, clauses and schedules, and {{field}} markers in the text
// are filled from the form. Used for every contract that isn't the fixed marketplace pilot in contract-template.ts.
// Pure functions: a signed agreement is hashed (SHA-256), so the same input must always give the same HTML.
// contract-pdf.ts reads this HTML, so keep to the blocks it knows (h1, h2, .cl, .draft, .meta, table, p, p.note).

export const VERTICALS = ["cloud_gaming", "cafes", "tournaments", "marketplace", "streaming", "other"] as const
export type Vertical = typeof VERTICALS[number]
export const FIELD_TYPES = ["text", "textarea", "number", "money", "percent", "date", "select", "yes_no"] as const
export type FieldType = typeof FIELD_TYPES[number]

/** Shown only when the field has an answer: any answer, exactly `is`, or anything but `not`. */
export type Condition = { field: string; is?: string; not?: string }
export type AgreementField = { key: string; label: string; type: FieldType; required?: boolean; options?: string[]; default?: string; help?: string; when?: Condition }
export type AgreementClause = { text: string; when?: Condition }
export type AgreementRow = { label: string; text: string; when?: Condition }
export type AgreementBody = {
  title: string
  /** What the other side is called in the text, for example "Technology Partner". */
  party_label: string
  groups: { title: string; fields: AgreementField[] }[]
  sections: { title: string; clauses: AgreementClause[] }[]
  schedules: { title: string; rows: AgreementRow[] }[]
  /** Key terms: the line under the title and the list in the draft email. */
  summary: AgreementRow[]
}

export type AgreementValues = Record<string, string>

/** Always on the form: the signing steps need them. */
export const PARTY_FIELDS: AgreementField[] = [
  { key: "trading_name", label: "Trading / brand name", type: "text", required: true },
  { key: "legal_name", label: "Legal entity or proprietor name", type: "text", required: true },
  { key: "constitution", label: "Type of entity", type: "select", options: ["Private Limited Company", "LLP", "Partnership firm", "Sole proprietorship", "Individual", "Public Limited Company", "Other"] },
  { key: "gstin", label: "GSTIN", type: "text", help: "If registered" },
  { key: "pan", label: "PAN", type: "text", required: true },
  { key: "address", label: "Registered / principal address", type: "textarea", required: true },
  { key: "signatory_name", label: "Signatory full name", type: "text", required: true },
  { key: "signatory_title", label: "Designation", type: "text", required: true },
  { key: "contact_email", label: "Signatory email (contract and code go here)", type: "text", required: true },
  { key: "contact_phone", label: "Phone", type: "text" },
]
const HASH_KEYS = ["hash_signatory_name", "hash_signatory_title"]
const RESERVED = new Set([...PARTY_FIELDS.map(f => f.key), ...HASH_KEYS, "partner", "end_date", "constructor", "prototype"])
/** Markers that are worked out rather than typed. */
const COMPUTED: Record<string, string> = { partner: "Partner name", end_date: "End date" }
const KEY = /^[a-z][a-z0-9_]{0,39}$/
const MARKER = /\{\{\s*([^{}]*?)\s*\}\}/g

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string))
const lines = (s: string) => esc(s).replace(/\r?\n/g, "<br>")
const get = (values: AgreementValues, key: string) => Object.prototype.hasOwnProperty.call(values, key) ? String(values[key] ?? "").trim() : ""
export const customFields = (body: AgreementBody) => body.groups.flatMap(g => g.fields)
const allFields = (body: AgreementBody) => [...PARTY_FIELDS, ...customFields(body)]

/* ---------- checking a body before it is saved ---------- */

/** Everything wrong with a body, in words the person editing it can act on. */
export function bodyProblems(body: AgreementBody): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const f of customFields(body)) {
    if (!KEY.test(f.key)) out.push(`"${f.label}" needs a short code of small letters, numbers and _, starting with a letter.`)
    else if (RESERVED.has(f.key)) out.push(`The code ${f.key} is already used by a built-in field. Choose another for "${f.label}".`)
    else if (seen.has(f.key)) out.push(`Two fields use the code ${f.key}.`)
    if (f.type === "select" && !f.options?.length) out.push(`Add choices for "${f.label}".`)
    seen.add(f.key)
  }
  const known = new Set([...PARTY_FIELDS.map(f => f.key), ...seen])
  const condition = (c: Condition | undefined, where: string) => { if (c && !known.has(c.field)) out.push(`${where} depends on {{${c.field}}}, which is not on the form.`) }
  const text = (s: string, where: string) => {
    for (const [, key] of s.matchAll(MARKER)) if (!known.has(key) && !(key in COMPUTED)) out.push(`${where} uses {{${key}}}, which is not on the form.`)
    if (/\{\{\s*end_date\s*\}\}/.test(s) && !(known.has("start_date") && known.has("term_days"))) out.push(`${where} uses {{end_date}}, which needs the fields start_date and term_days.`)
  }
  for (const f of customFields(body)) condition(f.when, `"${f.label}"`)
  for (const s of body.sections) s.clauses.forEach((c, i) => { text(c.text, `"${s.title}" clause ${i + 1}`); condition(c.when, `"${s.title}" clause ${i + 1}`) })
  for (const s of [...body.schedules, { title: "Key terms", rows: body.summary }]) for (const r of s.rows) { text(r.text, `"${s.title}: ${r.label}"`); condition(r.when, `"${s.title}: ${r.label}"`) }
  if (!body.sections.some(s => s.clauses.length)) out.push("Add at least one clause.")
  return [...new Set(out)]
}

/* ---------- answers ---------- */

export function normalizeValues(body: AgreementBody, raw: any): AgreementValues {
  const out: AgreementValues = {}
  for (const f of [...allFields(body), ...HASH_KEYS.map(key => ({ key, type: "text" as FieldType, default: "" }))]) {
    const value = raw && Object.prototype.hasOwnProperty.call(raw, f.key) ? raw[f.key] : undefined
    out[f.key] = typeof value === "string" || typeof value === "number" ? String(value).slice(0, f.type === "textarea" ? 4000 : 300) : f.default || ""
  }
  return out
}

/** Hidden fields count as empty, so a clause can't show an answer to a question that is no longer asked. */
export function applies(body: AgreementBody, values: AgreementValues, when?: Condition, depth = 0): boolean {
  if (!when) return true
  const parent = customFields(body).find(f => f.key === when.field)
  if (depth > 10 || (parent?.when && !applies(body, values, parent.when, depth + 1))) return false
  const value = get(values, when.field)
  return when.is ? value === when.is : Boolean(value) && value !== when.not
}

const plainNumber = (s: string) => /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
const longDate = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

/** What still has to be filled or corrected before Hash can sign. */
export function valueProblems(body: AgreementBody, values: AgreementValues): string[] {
  const out: string[] = []
  for (const f of allFields(body)) {
    if (!applies(body, values, f.when)) continue
    const value = get(values, f.key)
    if (!value) { if (f.required) out.push(f.label); continue }
    if (["number", "money", "percent"].includes(f.type) && Number.isNaN(plainNumber(value))) out.push(`${f.label} (enter a number)`)
    else if (f.type === "percent" && Number(value) > 100) out.push(`${f.label} (100 or less)`)
    else if (f.type === "date" && !validDate(value)) out.push(`${f.label} (enter a date)`)
    else if (f.type === "select" && !f.options?.includes(value)) out.push(`${f.label} (pick one of the choices)`)
    else if (f.type === "yes_no" && !["Yes", "No"].includes(value)) out.push(`${f.label} (Yes or No)`)
    else if (f.key === "contact_email" && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value)) out.push(`${f.label} (enter one valid email)`)
  }
  return out
}

function display(body: AgreementBody, values: AgreementValues, key: string): string {
  if (key === "partner") return get(values, "trading_name")
  if (key === "end_date") {
    const start = get(values, "start_date"), days = plainNumber(get(values, "term_days"))
    if (!validDate(start) || !(days >= 1 && days <= 36500)) return ""
    const d = new Date(`${start}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + Math.round(days) - 1)
    return longDate(d)
  }
  const field = allFields(body).find(f => f.key === key)
  const value = get(values, key)
  if (!value || !field || !applies(body, values, field.when)) return ""
  const n = plainNumber(value)
  if (field.type === "date") return validDate(value) ? longDate(new Date(`${value}T00:00:00Z`)) : value
  if (Number.isNaN(n)) return value
  if (field.type === "money") return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`
  if (field.type === "percent") return `${n}%`
  if (field.type === "number") return n.toLocaleString("en-IN")
  return value
}
const labelOf = (body: AgreementBody, key: string) => COMPUTED[key] || allFields(body).find(f => f.key === key)?.label.replace(/\s*\(.*\)$/, "") || key

type Mode = "draft" | "final"
/** Text with its markers filled. Open markers are highlighted in a draft and read "not applicable" in the final copy. */
function fill(body: AgreementBody, values: AgreementValues, text: string, mode: Mode): string {
  let out = "", at = 0
  for (const m of text.matchAll(MARKER)) {
    const value = display(body, values, m[1])
    out += lines(text.slice(at, m.index)) + (value ? lines(value) : mode === "final" ? "not applicable" : `<span class="ph">[${esc(labelOf(body, m[1]).toUpperCase())}]</span>`)
    at = m.index! + m[0].length
  }
  return out + lines(text.slice(at))
}

/** Key terms as plain text, for emails. Terms with an open marker are left out. */
export function keyTerms(body: AgreementBody, values: AgreementValues): string[] {
  return body.summary.filter(r => applies(body, values, r.when) && [...r.text.matchAll(MARKER)].every(m => display(body, values, m[1])))
    .map(r => `${r.label}: ${r.text.replace(MARKER, (_m, key) => display(body, values, key)).replace(/\s*\n\s*/g, ", ")}`)
}

/** Details only the partner can give, still missing. */
export const missingFromPartner = (values: AgreementValues) => PARTY_FIELDS.filter(f => (f.required || f.key === "gstin") && !get(values, f.key))
  .map(f => f.key === "gstin" ? "GSTIN, if you have one" : f.label.replace(/\s*\(.*\)$/, ""))

/* ---------- the document ---------- */

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
export const agreementFileBase = (body: AgreementBody, values: AgreementValues) => [slug(body.title).slice(0, 60) || "agreement", slug(get(values, "trading_name")).slice(0, 40)].filter(Boolean).join("-")

const CODES: Record<Vertical, string> = { cloud_gaming: "CLOUD", cafes: "CAFE", tournaments: "TOURNEY", marketplace: "MARKET", streaming: "STREAM", other: "GEN" }
export function agreementReference(vertical: Vertical, values: AgreementValues, id: string, now = new Date()) {
  const name = (get(values, "trading_name") || get(values, "legal_name")).toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 12) || "PARTNER"
  return `HFG/${CODES[vertical]}/${now.getFullYear()}/${name}/${id.slice(4, 10).toUpperCase()}`
}

export function buildAgreementHtml(body: AgreementBody, values: AgreementValues, opts: { mode: Mode; reference: string }) {
  const { mode } = opts
  const f = (text: string) => fill(body, values, text, mode)
  const show = (when?: Condition) => applies(body, values, when)
  const row = (label: string, value: string) => `<tr><th>${label}</th><td>${value}</td></tr>`
  const name = get(values, "trading_name") ? esc(get(values, "trading_name")) : "Partner"
  const summary = body.summary.filter(r => show(r.when)).map(r => ` &nbsp;|&nbsp; ${esc(r.label)}: ${f(r.text)}`).join("")
  let n = 0
  const sections = body.sections.map(s => {
    const clauses = s.clauses.filter(c => show(c.when) && c.text.trim())
    if (!clauses.length) return ""
    n += 1
    return `<h2>${n}. ${esc(s.title)}</h2>\n${clauses.map((c, i) => `<div class="cl"><span class="n">${n}.${i + 1}</span><p>${f(c.text)}</p></div>`).join("\n")}`
  }).filter(Boolean).join("\n\n")
  const schedules = body.schedules.map(s => ({ ...s, rows: s.rows.filter(r => show(r.when)) })).filter(s => s.rows.length)
    .map((s, i) => `<h2>SCHEDULE ${String.fromCharCode(65 + i)}: ${esc(s.title)}</h2>\n<table>\n${s.rows.map(r => row(esc(r.label), f(r.text))).join("\n")}\n</table>`).join("\n\n")
  const gstin = get(values, "gstin"), constitution = get(values, "constitution")
  const hash = (key: string, open: string) => get(values, key) ? esc(get(values, key)) : `<span class="ph">[${open}]</span>`

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(body.title)}</title>
<style>
@page{size:A4;margin:18mm 16mm}
body{font-family:Georgia,'Times New Roman',serif;color:#111;font-size:11pt;line-height:1.45;margin:0 auto;max-width:820px;padding:24px}
h1{font-size:17pt;text-align:center;margin:0 0 6px;letter-spacing:.5px}
.draft{text-align:center;color:#b42318;font-weight:bold;font-size:10pt;margin:4px 0 12px;letter-spacing:.6px}
.draft.final{color:#05603a}
.meta{border-top:1px solid #111;border-bottom:1px solid #111;padding:6px 0;font-size:9.5pt;text-align:center;margin-bottom:14px}
h2{font-size:12pt;margin:18px 0 6px;page-break-after:avoid}
.cl{display:flex;gap:10px;margin:0 0 6px}.cl .n{min-width:34px;font-weight:bold}.cl p{margin:0}
p{margin:0 0 8px}
table{width:100%;border-collapse:collapse;margin:6px 0 10px;font-size:10pt}
tr{page-break-inside:avoid}
th,td{border:1px solid #999;padding:6px 8px;vertical-align:top;text-align:left;overflow-wrap:anywhere}th{width:38%;background:#f3f3f3;font-weight:600}
.ph{background:#fff3c4;color:#7a4b00;padding:0 2px}
.note{font-size:9pt;color:#444;border-top:1px solid #ccc;padding-top:8px;margin-top:16px}
.toolbar{position:sticky;top:0;background:#fff;padding:8px 0 12px;display:flex;gap:8px;justify-content:flex-end}
.toolbar button{font:600 13px system-ui,sans-serif;padding:8px 14px;border-radius:6px;border:1px solid #0b0b6b;background:#0b0b6b;color:#fff;cursor:pointer}
@media print{.toolbar{display:none}body{padding:0}.ph{background:none;color:#000}}
</style></head><body>
<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button></div>
<h1>${esc(body.title.toUpperCase())}</h1>
${mode === "final" ? '<div class="draft final">EXECUTION COPY: SIGNED ELECTRONICALLY (SEE SIGNATURE CERTIFICATE)</div>' : '<div class="draft">DRAFT FOR REVIEW: NOT EFFECTIVE UNTIL SIGNED</div>'}
<div class="meta">Agreement reference: ${esc(opts.reference)}${summary}</div>

<h2>Parties</h2>
<p>HASHFORGAMERS PRIVATE LIMITED (“Hash”), CIN U72900MH2021PTC359189, GSTIN 27AAFCH7912J1ZC, registered office at Mira Road, Mumbai, Maharashtra, India, represented by an authorised signatory; and</p>
<p>${f("{{legal_name}}")}${constitution ? ` (${esc(constitution)})` : ""}, operating as ${f("{{trading_name}}")}, ${gstin ? `GSTIN ${esc(gstin)}, ` : ""}PAN ${f("{{pan}}")}, principal address ${f("{{address}}")}, represented by ${f("{{signatory_name}}, {{signatory_title}}")} (“${esc(body.party_label)}”). Together, the “Parties”.</p>

${sections}

${schedules}

<h2>EXECUTION</h2>
<table class="sig">
<tr><th>For Hashforgamers Private Limited</th><th>For ${name}${get(values, "legal_name") ? ` / ${esc(get(values, "legal_name"))}` : ""}</th></tr>
<tr><td>Authorised signatory: ${hash("hash_signatory_name", "NAME")}</td><td>Authorised signatory: ${f("{{signatory_name}}")}</td></tr>
<tr><td>Designation: ${hash("hash_signatory_title", "TITLE")}</td><td>Designation: ${f("{{signatory_title}}")}</td></tr>
${mode === "final" ? "<tr><td>Signature: signed electronically, see certificate</td><td>Signature: signed electronically, see certificate</td></tr>" : "<tr><td>Signature:</td><td>Signature:</td></tr>\n<tr><td>Date:</td><td>Date:</td></tr>"}
</table>
${mode === "final" ? "" : '<p class="note">This draft is for discussion and is not binding until both Parties sign. Highlighted items are still open.</p>'}
</body></html>`
}
