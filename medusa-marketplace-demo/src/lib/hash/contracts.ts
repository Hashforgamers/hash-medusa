import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "crypto"
import { db, transaction } from "./db"
import { buildContractHtml, blankContract, contractFileName, contractReference, ContractInput } from "./contract-template"
import { contractPdf } from "./contract-pdf"
import { AgreementBody, agreementFileBase, agreementReference, bodyProblems, buildAgreementHtml, keyTerms, missingFromPartner, normalizeValues, valueProblems, Vertical } from "./agreement-engine"
import { AgreementTemplate, BUILT_IN } from "./agreement-templates"
import { emailLayout, EmailParagraph, mailConfigured, sendMail } from "./mailer"
import { onboard } from "./marketplace"

// Partner contracts: draft -> sent -> negotiating (follow-ups) -> agreed -> awaiting_partner (Hash signed) -> signed.
// Built-in e-signature: Hash signs from the super-admin console; the partner signs on a secure link after an email OTP.
// Marketplace contracts use the fixed text in contract-template.ts. Agreements for any other deal carry their own form and
// clauses in `body` (see agreement-engine.ts) and share every other step: drafts, follow-ups, signing, codes, seal and emails.
// The final contract body is frozen, hashed with SHA-256 and sealed with an HMAC over both signatures.

export const CONTRACT_STATUSES = ["draft", "sent", "negotiating", "agreed", "awaiting_partner", "signed", "cancelled"] as const
export type ContractStatus = typeof CONTRACT_STATUSES[number]

let ready: Promise<void> | null = null
export function ensureContractTables() {
  return ready ||= db().query(`
    CREATE TABLE IF NOT EXISTS hash_team_member (
      id text PRIMARY KEY, name text NOT NULL, title text NOT NULL DEFAULT '', email text NOT NULL,
      phone text NOT NULL DEFAULT '', is_signatory boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS hash_team_member_email ON hash_team_member(lower(email));
    CREATE TABLE IF NOT EXISTS hash_contract (
      id text PRIMARY KEY, reference text NOT NULL, vendor_id text REFERENCES hash_vendor(id) ON DELETE SET NULL,
      status text NOT NULL DEFAULT 'draft', details jsonb NOT NULL DEFAULT '{}', stakeholder_ids jsonb NOT NULL DEFAULT '[]',
      follow_ups jsonb NOT NULL DEFAULT '[]', events jsonb NOT NULL DEFAULT '[]', next_follow_up_at date,
      final_html text, final_sha256 text, hash_signature jsonb, partner_signature jsonb, seal text,
      sign_token_hash text, sign_expires_at timestamptz, otp_hash text, otp_expires_at timestamptz, otp_attempts integer NOT NULL DEFAULT 0,
      created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE hash_contract ADD COLUMN IF NOT EXISTS partner_emails jsonb NOT NULL DEFAULT '[]';
    ALTER TABLE hash_contract ADD COLUMN IF NOT EXISTS cc_emails jsonb NOT NULL DEFAULT '[]';
    ALTER TABLE hash_contract ADD COLUMN IF NOT EXISTS body jsonb;
    ALTER TABLE hash_contract ADD COLUMN IF NOT EXISTS vertical text NOT NULL DEFAULT 'marketplace';
    ALTER TABLE hash_contract ADD COLUMN IF NOT EXISTS template_name text NOT NULL DEFAULT '';
    CREATE TABLE IF NOT EXISTS hash_contract_template (
      id text PRIMARY KEY, name text NOT NULL, vertical text NOT NULL, description text NOT NULL DEFAULT '', body jsonb NOT NULL,
      archived boolean NOT NULL DEFAULT false, updated_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS hash_contract_vendor ON hash_contract(vendor_id);
    CREATE UNIQUE INDEX IF NOT EXISTS hash_contract_sign_token ON hash_contract(sign_token_hash) WHERE sign_token_hash IS NOT NULL;
  `).then(() => undefined).catch(e => { ready = null; throw e })
}

export class ContractError extends Error { constructor(message: string, public status = 400, public code = "invalid") { super(message) } }
const fail = (message: string, status = 400, code = "invalid"): never => { throw new ContractError(message, status, code) }

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex")
const sealKey = () => {
  const secret = process.env.HASH_OTP_SECRET || process.env.HASH_INTERNAL_API_KEY || ""
  if (secret.length < 32) fail("Set HASH_OTP_SECRET (32+ characters) on the marketplace backend before signing contracts.", 503, "seal_not_configured")
  return createHmac("sha256", secret).update("hash-contract-seal-v1").digest()
}
const now = () => new Date().toISOString()
// Key-sorted JSON so the seal survives the jsonb round trip (Postgres reorders object keys).
const canonical = (value: any): string => Array.isArray(value) ? `[${value.map(canonical).join(",")}]` : value && typeof value === "object" ? `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}` : JSON.stringify(value ?? null)
const sealOf = (key: Buffer, row: { final_sha256: string; hash_signature: any }, partner: any) => createHmac("sha256", key).update(canonical([row.final_sha256, row.hash_signature, partner])).digest("hex")
const event = (type: string, by: string, detail: Record<string, unknown> = {}) => ({ type, by, at: now(), ...detail })

export function normalizeDetails(raw: any): ContractInput {
  const base = blankContract()
  const out: any = { ...base }
  for (const key of Object.keys(base)) {
    const value = raw?.[key]
    out[key] = typeof value === "string" ? value.slice(0, key.includes("address") ? 600 : 200) : typeof value === "number" ? String(value) : (base as any)[key]
  }
  return out
}

/* ---------- marketplace pilot or built agreement ---------- */

const detailsOf = (row: any): any => row.body ? normalizeValues(row.body, row.details) : normalizeDetails(row.details)
/** Name of the agreement in emails and on the signing page. */
export const agreementName = (row: any): string => row.body ? row.body.title : "Hash Marketplace pilot agreement"
export const partnerOf = (row: any): any => detailsOf(row)
const fileBase = (row: any) => row.body ? agreementFileBase(row.body, detailsOf(row)) : contractFileName(row.details).replace(/-draft$/, "")
const bodyHtml = (row: any, details: any, mode: "draft" | "final", reference: string) => row.body ? buildAgreementHtml(row.body, details, { mode, reference }) : buildContractHtml(details, { mode, reference })

/** Each kind has its own console page and rights, so one page's route can't act on the other's contracts. */
export async function requireKind(id: string, kind: "marketplace" | "agreement") {
  await ensureContractTables()
  const { rows: [row] } = await db().query("SELECT body IS NOT NULL AS built FROM hash_contract WHERE id=$1", [id])
  if (!row || row.built !== (kind === "agreement")) fail("Contract not found", 404, "not_found")
}

function checkedBody(body: AgreementBody) {
  const problems = bodyProblems(body)
  if (problems.length) fail(problems.slice(0, 5).join(" "), 400, "bad_body")
  return body
}

/* ---------- Hash team ---------- */

export async function listTeam() {
  await ensureContractTables()
  return (await db().query("SELECT * FROM hash_team_member ORDER BY active DESC, is_signatory DESC, lower(name)")).rows
}

export async function saveTeamMember(b: { id?: string; name: string; title: string; email: string; phone: string; is_signatory: boolean; active: boolean }) {
  await ensureContractTables()
  const email = b.email.trim().toLowerCase()
  try {
    if (b.id) {
      const { rows: [row] } = await db().query("UPDATE hash_team_member SET name=$2,title=$3,email=$4,phone=$5,is_signatory=$6,active=$7,updated_at=now() WHERE id=$1 RETURNING *", [b.id, b.name.trim(), b.title.trim(), email, b.phone.trim(), b.is_signatory, b.active])
      return row || fail("Team member not found", 404, "not_found")
    }
    const { rows: [row] } = await db().query("INSERT INTO hash_team_member(id,name,title,email,phone,is_signatory,active) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *", [`htm_${randomUUID()}`, b.name.trim(), b.title.trim(), email, b.phone.trim(), b.is_signatory, b.active])
    return row
  } catch (e: any) {
    if (e?.code === "23505") fail("A team member with this email already exists.", 409, "duplicate")
    throw e
  }
}

export async function deleteTeamMember(id: string) {
  await ensureContractTables()
  const { rowCount } = await db().query("DELETE FROM hash_team_member WHERE id=$1", [id])
  if (!rowCount) fail("Team member not found", 404, "not_found")
}

async function teamByIds(ids: string[]) {
  if (!ids.length) return []
  return (await db().query("SELECT * FROM hash_team_member WHERE id = ANY($1) AND active", [ids])).rows
}

/* ---------- contracts ---------- */

function publicContract(row: any, team: any[] = []) {
  const { final_html, sign_token_hash, otp_hash, otp_expires_at, otp_attempts, ...rest } = row
  return { ...rest, has_final: Boolean(final_html), stakeholders: team.filter(t => (row.stakeholder_ids || []).includes(t.id)).map(t => ({ id: t.id, name: t.name, email: t.email, title: t.title })) }
}

export async function listContracts(kind: "marketplace" | "all" = "marketplace") {
  await ensureContractTables()
  const [{ rows }, team] = await Promise.all([
    db().query(`SELECT c.*, v.name AS vendor_name, v.status AS vendor_status FROM hash_contract c LEFT JOIN hash_vendor v ON v.id=c.vendor_id ${kind === "marketplace" ? "WHERE c.body IS NULL" : ""} ORDER BY c.updated_at DESC LIMIT 500`),
    listTeam(),
  ])
  return { contracts: rows.map(r => publicContract(r, team)), team, mail_configured: mailConfigured() }
}

async function load(c: any, id: string) {
  const { rows: [row] } = await c.query("SELECT * FROM hash_contract WHERE id=$1 FOR UPDATE", [id])
  return row || fail("Contract not found", 404, "not_found")
}

async function validVendor(c: any, vendorId?: string | null) {
  if (!vendorId) return null
  if (!(await c.query("SELECT 1 FROM hash_vendor WHERE id=$1", [vendorId])).rowCount) fail("Partner not found", 404, "not_found")
  return vendorId
}

async function validStakeholders(ids?: string[]) {
  if (!ids) return undefined
  const unique = [...new Set(ids)].slice(0, 50)
  const found = await teamByIds(unique)
  if (found.length !== unique.length) fail("One of the selected Hash team members no longer exists or is inactive.")
  return unique
}

const cleanEmails = (list?: string[]) => list && [...new Set(list.map(e => e.trim().toLowerCase()).filter(Boolean))]

type Recipients = { stakeholder_ids?: string[]; partner_emails?: string[]; cc_emails?: string[] }

export async function createContract(by: string, b: { details: any; vendor_id?: string | null } & Recipients) {
  await ensureContractTables()
  const details = normalizeDetails(b.details)
  const stakeholders = (await validStakeholders(b.stakeholder_ids)) || []
  return transaction(`contract:new:${by}`, async c => {
    const vendorId = await validVendor(c, b.vendor_id)
    const id = `hct_${randomUUID()}`
    const ref = contractReference(details).replace(/\/DRAFT$/, `/${id.slice(4, 10).toUpperCase()}`)
    const { rows: [row] } = await c.query(`INSERT INTO hash_contract(id,reference,vendor_id,details,stakeholder_ids,events,created_by,partner_emails,cc_emails) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [id, ref, vendorId, JSON.stringify(details), JSON.stringify(stakeholders), JSON.stringify([event("created", by)]), by, JSON.stringify(cleanEmails(b.partner_emails) || []), JSON.stringify(cleanEmails(b.cc_emails) || [])])
    return publicContract(row, await listTeam())
  })
}

/* ---------- agreements built from a template ---------- */

export async function listTemplates(): Promise<AgreementTemplate[]> {
  await ensureContractTables()
  const { rows } = await db().query("SELECT id,name,vertical,description,body,updated_by,updated_at FROM hash_contract_template WHERE NOT archived ORDER BY lower(name)")
  return [...rows, ...BUILT_IN]
}

export async function saveTemplate(by: string, b: { id?: string; name: string; vertical: Vertical; description: string; body: AgreementBody }) {
  await ensureContractTables()
  const body = JSON.stringify(checkedBody(b.body))
  if (b.id) {
    const { rows: [row] } = await db().query("UPDATE hash_contract_template SET name=$2,vertical=$3,description=$4,body=$5,updated_by=$6,updated_at=now() WHERE id=$1 AND NOT archived RETURNING *", [b.id, b.name, b.vertical, b.description, body, by])
    return row || fail("Template not found. Built-in templates can only be saved as a new template.", 404, "not_found")
  }
  return (await db().query("INSERT INTO hash_contract_template(id,name,vertical,description,body,updated_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *", [`hctt_${randomUUID()}`, b.name, b.vertical, b.description, body, by])).rows[0]
}

export async function archiveTemplate(by: string, id: string) {
  await ensureContractTables()
  const { rowCount } = await db().query("UPDATE hash_contract_template SET archived=true,updated_by=$2,updated_at=now() WHERE id=$1 AND NOT archived", [id, by])
  if (!rowCount) fail("Template not found. Built-in templates can't be removed.", 404, "not_found")
}

export function previewAgreement(b: { body: AgreementBody; details: any }) {
  const problems = bodyProblems(b.body)
  const values = normalizeValues(b.body, b.details)
  return { problems, missing: valueProblems(b.body, values), html: buildAgreementHtml(b.body, values, { mode: "draft", reference: "PREVIEW" }) }
}

export async function createAgreement(by: string, b: { template_name: string; vertical: Vertical; body: AgreementBody; details: any } & Recipients) {
  await ensureContractTables()
  const body = checkedBody(b.body)
  const details = normalizeValues(body, b.details)
  const stakeholders = (await validStakeholders(b.stakeholder_ids)) || []
  const id = `hct_${randomUUID()}`
  const { rows: [row] } = await db().query(`INSERT INTO hash_contract(id,reference,details,stakeholder_ids,events,created_by,partner_emails,cc_emails,body,vertical,template_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [id, agreementReference(b.vertical, details, id), JSON.stringify(details), JSON.stringify(stakeholders), JSON.stringify([event("created", by)]), by, JSON.stringify(cleanEmails(b.partner_emails) || []), JSON.stringify(cleanEmails(b.cc_emails) || []), JSON.stringify(body), b.vertical, b.template_name])
  return publicContract(row, await listTeam())
}

export async function updateAgreement(by: string, b: { id: string; details?: any; body?: AgreementBody; vertical?: Vertical } & Recipients) {
  await ensureContractTables()
  const stakeholders = await validStakeholders(b.stakeholder_ids)
  if (b.body) checkedBody(b.body)
  return transaction(`contract:${b.id}`, async c => {
    const row = await load(c, b.id)
    const terms = b.details !== undefined || b.body !== undefined || b.vertical !== undefined
    if (terms && LOCKED.includes(row.status)) fail("This contract is already signed or sent for signature. Cancel it and start a new one to change the terms.", 409, "locked")
    const body = b.body ?? row.body
    // Signatures stay on record once made, so a recipients-only change leaves the answers exactly as they were signed.
    const details = terms ? normalizeValues(body, b.details ?? row.details) : row.details
    const { rows: [updated] } = await c.query(`UPDATE hash_contract SET details=$2, body=$3, vertical=$4, stakeholder_ids=$5, events=events||$6::jsonb, partner_emails=$7, cc_emails=$8, updated_at=now() WHERE id=$1 RETURNING *`,
      [b.id, JSON.stringify(details), JSON.stringify(body), b.vertical ?? row.vertical, JSON.stringify(stakeholders ?? row.stakeholder_ids), JSON.stringify([event("updated", by)]), JSON.stringify(cleanEmails(b.partner_emails) ?? row.partner_emails), JSON.stringify(cleanEmails(b.cc_emails) ?? row.cc_emails)])
    return publicContract(updated, await listTeam())
  })
}

const LOCKED: ContractStatus[] = ["awaiting_partner", "signed", "cancelled"]

export async function updateContract(by: string, b: { id: string; details?: any; vendor_id?: string | null } & Recipients) {
  await ensureContractTables()
  const stakeholders = await validStakeholders(b.stakeholder_ids)
  return transaction(`contract:${b.id}`, async c => {
    const row = await load(c, b.id)
    if (b.details !== undefined && LOCKED.includes(row.status)) fail("This contract is already signed or sent for signature. Cancel it and start a new one to change the terms.", 409, "locked")
    const details = b.details !== undefined ? normalizeDetails(b.details) : row.details
    const vendorId = b.vendor_id !== undefined ? await validVendor(c, b.vendor_id) : row.vendor_id
    const { rows: [updated] } = await c.query(`UPDATE hash_contract SET details=$2, vendor_id=$3, stakeholder_ids=$4, events=events||$5::jsonb, partner_emails=$6, cc_emails=$7, updated_at=now() WHERE id=$1 RETURNING *`,
      [b.id, JSON.stringify(details), vendorId, JSON.stringify(stakeholders ?? row.stakeholder_ids), JSON.stringify([event("updated", by)]), JSON.stringify(cleanEmails(b.partner_emails) ?? row.partner_emails), JSON.stringify(cleanEmails(b.cc_emails) ?? row.cc_emails)])
    return publicContract(updated, await listTeam())
  })
}

export async function addFollowUp(by: string, b: { id: string; note: string; next_at?: string | null; channel?: string }) {
  await ensureContractTables()
  return transaction(`contract:${b.id}`, async c => {
    const row = await load(c, b.id)
    if (["signed", "cancelled"].includes(row.status)) fail("This contract is closed.", 409, "closed")
    const entry = { id: randomUUID(), at: now(), by, note: b.note.trim(), channel: b.channel || "note", next_at: b.next_at || null }
    const status = ["draft", "sent"].includes(row.status) ? "negotiating" : row.status
    const { rows: [updated] } = await c.query(`UPDATE hash_contract SET follow_ups=follow_ups||$2::jsonb, next_follow_up_at=$3, status=$4, updated_at=now() WHERE id=$1 RETURNING *`,
      [b.id, JSON.stringify([entry]), b.next_at || null, status])
    return publicContract(updated, await listTeam())
  })
}

export async function setStatus(by: string, b: { id: string; status: "negotiating" | "agreed" | "cancelled" }) {
  await ensureContractTables()
  return transaction(`contract:${b.id}`, async c => {
    const row = await load(c, b.id)
    if (row.status === "signed") fail("A signed contract can't change status.", 409, "closed")
    if (row.status === "awaiting_partner" && b.status !== "cancelled") fail("Sent for signature: cancel it to reopen negotiation.", 409, "locked")
    const clearSigning = b.status === "cancelled" ? ", sign_token_hash=NULL, sign_expires_at=NULL, otp_hash=NULL" : ""
    const { rows: [updated] } = await c.query(`UPDATE hash_contract SET status=$2, events=events||$3::jsonb, updated_at=now()${clearSigning} WHERE id=$1 RETURNING *`,
      [b.id, b.status, JSON.stringify([event(`status_${b.status}`, by)])])
    return publicContract(updated, await listTeam())
  })
}

/* ---------- documents ---------- */

const REQUIRED: Array<[keyof ContractInput, string]> = [
  ["trading_name", "Partner trading name"], ["legal_name", "Legal entity name"], ["pan", "PAN"], ["address", "Registered address"],
  ["signatory_name", "Partner signatory name"], ["signatory_title", "Partner signatory designation"], ["contact_email", "Partner email"],
  ["commission_pct", "Commission"], ["start_date", "Pilot start date"],
]

export function missingForFinal(details: ContractInput) {
  return REQUIRED.filter(([k]) => !String(details[k] || "").trim()).map(([, label]) => label)
}

function certificateHtml(row: any) {
  const e = (s: any) => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] as string))
  const sig = (label: string, s: any) => s ? `<tr><th>${e(label)}</th><td>${e(s.name)}${s.title ? `, ${e(s.title)}` : ""}<br>${e(s.email)}<br>Signed ${e(new Date(s.at).toUTCString())}${s.ip ? `<br>IP ${e(s.ip)}` : ""}${s.method ? `<br>Method: ${e(s.method)}` : ""}</td></tr>` : `<tr><th>${e(label)}</th><td><span class="ph">[Awaiting signature]</span></td></tr>`
  return `<div style="page-break-before:always"></div><h2>SIGNATURE CERTIFICATE</h2>
<table>
<tr><th>Agreement reference</th><td>${e(row.reference)}</td></tr>
<tr><th>Document SHA-256 (contract body)</th><td style="font-family:monospace;word-break:break-all">${e(row.final_sha256)}</td></tr>
${sig("Signed for Hashforgamers Private Limited", row.hash_signature)}
${sig(row.body ? `Signed for the ${row.body.party_label}` : "Signed for the Vendor", row.partner_signature)}
${row.seal ? `<tr><th>Integrity seal (HMAC-SHA256)</th><td style="font-family:monospace;word-break:break-all">${e(row.seal)}</td></tr>` : ""}
</table>
<p class="note">Signed electronically through the Hash contract system. Each signature records the signer's name, email, time and IP address. The ${row.body ? "partner" : "vendor"} signature was confirmed with a one-time code sent to the ${row.body ? "partner" : "vendor"}'s email address. The SHA-256 value identifies the exact contract text both parties signed; any change to the text produces a different value.</p>`
}

export async function documentHtml(id: string, variant: "draft" | "final") {
  await ensureContractTables()
  const { rows: [row] } = await db().query("SELECT * FROM hash_contract WHERE id=$1", [id])
  if (!row) fail("Contract not found", 404, "not_found")
  if (variant === "final") {
    if (!row.final_html) fail("This contract has not been signed by Hash yet.", 409, "not_final")
    return { html: withAppendix(row.final_html, certificateHtml(row)), filename: `${fileBase(row)}-signed.html` }
  }
  return { html: bodyHtml(row, detailsOf(row), "draft", `${row.reference}/DRAFT`), filename: `${fileBase(row)}-draft.html` }
}

function withAppendix(html: string, appendix: string) {
  const i = html.lastIndexOf("</body>")
  return i < 0 ? html + appendix : html.slice(0, i) + appendix + html.slice(i)
}

/* ---------- email ---------- */

const mask = (email: string) => email.replace(/^(.)(.*)(@.*)$/, (_m, a, b, c) => `${a}${"*".repeat(Math.min(6, b.length))}${c}`)

// Other partners get the draft, the signing link and the signed copy. The signing code and the marketplace login
// go only to contact_email, so only the named signatory can sign.
const partnerRecipients = (row: any): string[] => [row.details.contact_email, ...(row.partner_emails || [])]

async function ccFor(row: any): Promise<string[]> { return [...(await teamByIds(row.stakeholder_ids || [])).map((t: any) => t.email), ...(row.cc_emails || [])] }

/** The same PDF the emails carry, for downloading in the console. */
export async function documentPdf(id: string, variant: "draft" | "final") {
  await ensureContractTables()
  const { rows: [row] } = await db().query("SELECT * FROM hash_contract WHERE id=$1", [id])
  return pdfAttachment(row || fail("Contract not found", 404, "not_found"), variant)
}

async function pdfAttachment(row: any, variant: "draft" | "final") {
  const { html } = await documentHtml(row.id, variant)
  const suffix = variant === "draft" ? "draft" : row.status === "signed" ? "signed" : "to-sign"
  return { filename: `${fileBase(row)}-${suffix}.pdf`, content: await contractPdf(html, row.reference, agreementName(row)), contentType: "application/pdf" }
}

// What the partner has to do with the draft: check the key terms, send the details we don't have yet, then confirm.
function draftRequest(d: ContractInput): EmailParagraph[] {
  const terms = [
    `Commission: ${d.commission_pct}% on delivered orders. Listing and onboarding are free during the pilot.`,
    `Pilot: ${d.pilot_days || 30} days${d.start_date ? `, starting ${new Date(`${d.start_date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}` : ". Tell us the start date that suits you"}.`,
    d.settlement.trim() && `Payouts: ${d.settlement.trim()}.`,
  ].filter(Boolean)
  const needed = ([
    ["legal_name", "Legal name of the business or proprietor"], ["pan", "PAN"], ["gstin", "GSTIN, if you have one"], ["address", "Registered address, and the pickup address if it's different"],
    ["signatory_name", "Full name of the person who will sign"], ["signatory_title", "Their designation"], ["contact_phone", "Contact phone number"],
  ] as Array<[keyof ContractInput, string]>).filter(([k]) => !d[k].trim()).map(([, label]) => label)
  const steps = ["Read the attached agreement and check the terms above.", ...(needed.length ? ["Send us the missing details listed below."] : []), "Reply \"Agreed\", or tell us what you'd like to change."]
  return [
    { title: "Key terms", lines: terms.map(t => `• ${t}`) },
    { title: "What we need from you", lines: steps.map((t, i) => `${i + 1}. ${t}`) },
    ...(needed.length ? [{ title: "Missing details", lines: needed.map(t => `• ${t}`) }] : []),
    "You don't need to print or sign this draft. Once the terms are agreed, we'll email a link to sign online.",
  ]
}

function agreementDraftRequest(row: any, details: any): EmailParagraph[] {
  const terms = keyTerms(row.body, details), needed = missingFromPartner(details)
  const steps = ["Read the attached agreement and check the terms.", ...(needed.length ? ["Send us the missing details listed below."] : []), "Reply \"Agreed\", or tell us what you'd like to change."]
  return [
    ...(terms.length ? [{ title: "Key terms", lines: terms.map(t => `• ${t}`) }] : []),
    { title: "What we need from you", lines: steps.map((t, i) => `${i + 1}. ${t}`) },
    ...(needed.length ? [{ title: "Missing details", lines: needed.map(t => `• ${t}`) }] : []),
    "You don't need to print or sign this draft. Once the terms are agreed, we'll email a link to sign online.",
  ]
}

export async function sendDraft(by: string, b: { id: string; message?: string }) {
  await ensureContractTables()
  const { rows: [row] } = await db().query("SELECT * FROM hash_contract WHERE id=$1", [b.id])
  if (!row) fail("Contract not found", 404, "not_found")
  if (LOCKED.includes(row.status)) fail("This contract is past the draft stage.", 409, "locked")
  const details = detailsOf(row)
  if (!details.contact_email.trim()) fail("Add the partner email before sending the draft.")
  const attachment = await pdfAttachment(row, "draft")
  const body = emailLayout({
    heading: row.body ? `Draft: ${row.body.title}` : `Draft pilot agreement for ${details.trading_name || "your business"}`,
    paragraphs: [
      `Hi ${details.signatory_name || details.trading_name || "there"},`,
      b.message?.trim() || (row.body ? `The draft of our ${row.body.title} is attached as a PDF for your review.` : "Thank you for your interest in selling on Hash Marketplace. The draft pilot agreement is attached as a PDF for your review."),
      ...(row.body ? agreementDraftRequest(row, details) : draftRequest(details)),
      `Reference: ${row.reference}`,
    ],
  })
  const sent = await sendMail({ to: partnerRecipients(row), cc: await ccFor(row), subject: row.body ? `Draft: ${row.body.title} — ${details.trading_name || row.reference}` : `Draft agreement: Hash Marketplace pilot — ${details.trading_name || row.reference}`, ...body, attachments: [attachment] })
  return transaction(`contract:${b.id}`, async c => {
    const cur = await load(c, b.id)
    const status = cur.status === "draft" ? "sent" : cur.status
    const { rows: [updated] } = await c.query(`UPDATE hash_contract SET status=$2, events=events||$3::jsonb, updated_at=now() WHERE id=$1 RETURNING *`, [b.id, status, JSON.stringify([event("draft_emailed", by, { to: sent.to, cc: sent.cc })])])
    return { contract: publicContract(updated, await listTeam()), sent }
  })
}

/* ---------- Hash signature and partner link ---------- */

export function signLink(base: string, token: string) { return `${base.replace(/\/$/, "")}/hash-contract/sign/${token}` }

export async function hashSignAndSend(by: string, b: { id: string; signer_id: string; message?: string; base_url: string; ip?: string }) {
  await ensureContractTables()
  const [signer] = await teamByIds([b.signer_id])
  if (!signer) fail("Choose an active Hash team member to sign.")
  if (!signer.is_signatory) fail(`${signer.name} is not marked as an authorised signatory in Hash team profiles.`)
  sealKey()
  const token = randomBytes(32).toString("base64url")
  const result = await transaction(`contract:${b.id}`, async c => {
    const row = await load(c, b.id)
    if (row.status !== "agreed") fail("Mark the contract as agreed before signing it for Hash.", 409, "not_agreed")
    const details = detailsOf({ ...row, details: { ...row.details, hash_signatory_name: signer.name, hash_signatory_title: signer.title } })
    const missing = row.body ? valueProblems(checkedBody(row.body), details) : missingForFinal(details)
    if (missing.length) fail(`Fill these before signing: ${missing.join(", ")}.`, 400, "incomplete")
    const finalHtml = bodyHtml(row, details, "final", row.reference)
    const digest = sha256(finalHtml)
    const hashSignature = { member_id: signer.id, name: signer.name, title: signer.title, email: signer.email, at: now(), ip: b.ip || null, by, sha256: digest, method: "Hash console, signed by authorised signatory" }
    const { rows: [updated] } = await c.query(`UPDATE hash_contract SET details=$2, final_html=$3, final_sha256=$4, hash_signature=$5, status='awaiting_partner', sign_token_hash=$6, sign_expires_at=now()+interval '14 days', otp_hash=NULL, otp_attempts=0, events=events||$7::jsonb, updated_at=now() WHERE id=$1 RETURNING *`,
      [b.id, JSON.stringify(details), finalHtml, digest, JSON.stringify(hashSignature), sha256(token), JSON.stringify([event("hash_signed", by, { signer: signer.email, sha256: digest })])])
    return updated
  })
  const link = signLink(b.base_url, token)
  const mail = await emailSignRequest(result, link, b.message).catch(e => ({ error: e.message, code: e.code }))
  return { contract: publicContract(result, await listTeam()), sign_link: link, mail }
}

export async function resendLink(by: string, b: { id: string; base_url: string; message?: string }) {
  await ensureContractTables()
  const token = randomBytes(32).toString("base64url")
  const row = await transaction(`contract:${b.id}`, async c => {
    const cur = await load(c, b.id)
    if (cur.status !== "awaiting_partner") fail("Only contracts waiting for the partner's signature have a signing link.", 409, "not_awaiting")
    const { rows: [updated] } = await c.query(`UPDATE hash_contract SET sign_token_hash=$2, sign_expires_at=now()+interval '14 days', otp_hash=NULL, otp_attempts=0, events=events||$3::jsonb, updated_at=now() WHERE id=$1 RETURNING *`, [b.id, sha256(token), JSON.stringify([event("link_reissued", by)])])
    return updated
  })
  const link = signLink(b.base_url, token)
  const mail = await emailSignRequest(row, link, b.message).catch(e => ({ error: e.message, code: e.code }))
  return { contract: publicContract(row, await listTeam()), sign_link: link, mail }
}

async function emailSignRequest(row: any, link: string, message?: string) {
  const d = detailsOf(row)
  const body = emailLayout({
    heading: `Please sign: ${agreementName(row)}`,
    paragraphs: [
      `Hi ${d.signatory_name || d.trading_name},`,
      message?.trim() || `Thank you for agreeing the terms. The final agreement has been signed by ${row.hash_signature?.name} for Hashforgamers Private Limited. Please review and sign it electronically using the button below. We'll email a one-time code to ${mask(d.contact_email)} to confirm it's you.`,
      `Reference: ${row.reference}. The link expires in 14 days. The agreement is also attached as a PDF for your records.`,
    ],
    button: { label: "Review and sign", url: link },
  })
  const sent = await sendMail({ to: partnerRecipients(row), cc: await ccFor(row), subject: `Signature requested: ${agreementName(row)} — ${d.trading_name}`, ...body, attachments: [await pdfAttachment(row, "final")] })
  await db().query(`UPDATE hash_contract SET events=events||$2::jsonb WHERE id=$1`, [row.id, JSON.stringify([event("sign_request_emailed", "system", { to: sent.to, cc: sent.cc })])])
  return sent
}

/* ---------- partner side (public, token) ---------- */

export async function contractForToken(token: string) {
  await ensureContractTables()
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return null
  const { rows: [row] } = await db().query("SELECT * FROM hash_contract WHERE sign_token_hash=$1", [sha256(token)])
  if (!row) return null
  const expired = row.status === "awaiting_partner" ? new Date(row.sign_expires_at) < new Date() : row.status === "signed" ? new Date(row.updated_at).getTime() + 90 * 864e5 < Date.now() : true
  return expired ? { row, expired: true } : { row, expired: false }
}

export async function sendOtp(token: string, ip: string) {
  const found = await contractForToken(token)
  if (!found || found.expired || found.row.status !== "awaiting_partner") fail("This signing link is no longer valid. Ask Hash for a new one.", 410, "invalid_link")
  const row = found!.row
  if (row.otp_expires_at && new Date(row.otp_expires_at).getTime() - 9 * 60e3 > Date.now()) fail("A code was just sent. Please wait a minute before asking for another.", 429, "slow_down")
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const d = detailsOf(row)
  const body = emailLayout({ heading: "Your signing code", paragraphs: [`Use this code to sign the ${agreementName(row)} (${row.reference}):`, code, "It expires in 10 minutes. If you didn't request it, ignore this email."] })
  await sendMail({ to: [d.contact_email], subject: `Signing code ${code}`, ...body })
  await db().query(`UPDATE hash_contract SET otp_hash=$2, otp_expires_at=now()+interval '10 minutes', otp_attempts=0, events=events||$3::jsonb WHERE id=$1`, [row.id, sha256(`${row.id}:${code}`), JSON.stringify([event("otp_sent", "partner", { ip })])])
  return { sent_to: mask(d.contact_email) }
}

export async function partnerSign(token: string, b: { name: string; title: string; code: string; consent: boolean }, meta: { ip: string; ua: string }, container?: any) {
  if (!b.consent) fail("Tick the box to confirm you agree to sign electronically.")
  if (b.name.trim().length < 2) fail("Type your full name.")
  const found = await contractForToken(token)
  if (!found || found.expired || found.row.status !== "awaiting_partner") fail("This signing link is no longer valid. Ask Hash for a new one.", 410, "invalid_link")
  const id = found!.row.id
  const key = sealKey()
  const signed = await transaction(`contract:${id}`, async c => {
    const row = await load(c, id)
    if (row.status !== "awaiting_partner") fail("This contract is no longer waiting for a signature.", 409, "closed")
    if (!row.otp_hash || !row.otp_expires_at || new Date(row.otp_expires_at) < new Date()) fail("The code has expired. Request a new one.", 400, "otp_expired")
    if (row.otp_attempts >= 5) fail("Too many wrong codes. Request a new one.", 429, "otp_locked")
    const ok = timingSafeEqual(Buffer.from(row.otp_hash), Buffer.from(sha256(`${row.id}:${b.code.trim()}`)))
    if (!ok) { await c.query("UPDATE hash_contract SET otp_attempts=otp_attempts+1 WHERE id=$1", [id]); return { wrong: true } as any }
    if (sha256(row.final_html) !== row.final_sha256) fail("The contract text failed its integrity check. Contact Hash.", 409, "integrity")
    const d = detailsOf(row)
    const partnerSignature = { name: b.name.trim().slice(0, 150), title: b.title.trim().slice(0, 150), email: d.contact_email, at: now(), ip: meta.ip, user_agent: meta.ua.slice(0, 300), sha256: row.final_sha256, method: "Secure link + email one-time code" }
    const seal = sealOf(key, row, partnerSignature)
    const { rows: [updated] } = await c.query(`UPDATE hash_contract SET partner_signature=$2, seal=$3, status='signed', otp_hash=NULL, events=events||$4::jsonb, updated_at=now() WHERE id=$1 RETURNING *`,
      [id, JSON.stringify(partnerSignature), seal, JSON.stringify([event("partner_signed", "partner", { ip: meta.ip, name: partnerSignature.name })])])
    return updated
  })
  if ((signed as any).wrong) fail("That code is not right. Check the latest email and try again.", 400, "otp_wrong")
  // Signed copy to the partner and every Hash stakeholder (best effort; signing already succeeded).
  const d = detailsOf(signed)
  const body = emailLayout({ heading: "Agreement signed", paragraphs: [`The ${agreementName(signed)} (${signed.reference}) is now signed by both parties.`, `Signed for Hash by ${signed.hash_signature?.name}; signed for ${d.trading_name} by ${signed.partner_signature?.name}.`, "The signed copy with its signature certificate is attached as a PDF."] })
  const cc = [...await ccFor(signed), signed.hash_signature?.email].filter(Boolean)
  await pdfAttachment(signed, "final")
    .then(pdf => sendMail({ to: partnerRecipients(signed), cc, subject: `Signed: ${agreementName(signed)} — ${d.trading_name}`, ...body, attachments: [pdf] }))
    .then(s => db().query(`UPDATE hash_contract SET events=events||$2::jsonb WHERE id=$1`, [id, JSON.stringify([event("signed_copy_emailed", "system", { to: s.to, cc: s.cc })])]))
    .catch(() => undefined)
  // Onboard the partner onto the marketplace now that both parties have signed (best effort; retry from the console).
  if (container && !signed.vendor_id && !signed.body) await onboardFromContract(container, "system", id).catch(() => undefined)
  return signed
}

const PARTNER_CONSOLE_URL = () => (process.env.HASH_PARTNER_CONSOLE_URL || "https://partners.hashforgamers.com").replace(/\/$/, "")

/**
 * Creates the marketplace partner and its owner login from a signed contract, links it to the contract and emails
 * the partner their sign-in details. Only signed contracts can be onboarded, and only once.
 * If the email fails, the temporary password is returned once so the console can show it for manual sharing.
 */
export async function onboardFromContract(container: any, by: string, id: string) {
  await ensureContractTables()
  const claimed = await transaction(`contract:${id}`, async c => {
    const row = await load(c, id)
    if (row.body) fail("Only marketplace contracts create a marketplace login.", 409, "not_marketplace")
    if (row.status !== "signed") fail("Partners are onboarded only after both parties have signed the contract.", 409, "not_signed")
    if (row.vendor_id) fail("This partner is already on the marketplace.", 409, "already_onboarded")
    const last = [...(row.events || [])].reverse().find((e: any) => e.type === "onboarding_started" || e.type === "onboarding_failed")
    if (last?.type === "onboarding_started" && Date.now() - Date.parse(last.at) < 120000) fail("Onboarding is already in progress. Refresh in a minute.", 409, "onboarding")
    await c.query(`UPDATE hash_contract SET events=events||$2::jsonb WHERE id=$1`, [id, JSON.stringify([event("onboarding_started", by)])])
    return row
  })
  const d = normalizeDetails(claimed.details)
  const email = d.contact_email.trim().toLowerCase()
  const pct = Number(d.commission_pct)
  if (!/^\S+@\S+\.\S+$/.test(email)) fail("The contract has no valid partner email.", 400, "no_email")
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) fail("The contract commission must be between 0 and 100%.", 400, "bad_commission")
  let created: { vendor_id: string; email: string; temporary_password: string }
  try {
    created = await onboard(container, { id: `super-admin-console:${by}`, superAdmin: true }, {
      name: d.trading_name.trim(), email, commission_bps: Math.round(pct * 100), payment_mode: "hash_collects", payout_details: "",
      business_details: { legal_name: d.legal_name, contact_name: d.signatory_name, phone: d.contact_phone, support_email: email, tax_id: d.gstin, address_line1: d.address, country_code: "in" },
    })
  } catch (e: any) {
    await db().query(`UPDATE hash_contract SET events=events||$2::jsonb WHERE id=$1`, [id, JSON.stringify([event("onboarding_failed", by, { error: String(e?.message || e).slice(0, 300) })])])
    if (/exist|already|unique|duplicate/i.test(String(e?.message))) fail(`A marketplace login already exists for ${email}. Link the contract to that partner instead.`, 409, "email_taken")
    throw e
  }
  const { rows: [row] } = await db().query(`UPDATE hash_contract SET vendor_id=$2, events=events||$3::jsonb, updated_at=now() WHERE id=$1 RETURNING *`,
    [id, created.vendor_id, JSON.stringify([event("onboarded", by, { vendor_id: created.vendor_id, email })])])
  const portal = PARTNER_CONSOLE_URL()
  const body = emailLayout({
    heading: "Welcome to the Hash Marketplace",
    paragraphs: [
      `Hi ${d.signatory_name || d.trading_name},`,
      `Thank you for signing the Hash Marketplace pilot agreement (${row.reference}). Your partner account for ${d.trading_name} is ready.`,
      `Sign-in email: ${email}\nTemporary password: ${created.temporary_password}`,
      "You'll be asked to set your own password the first time you sign in. Then add your business and bank details and list your first products. Hash reviews each product before it goes live.",
    ],
    button: { label: "Open your partner dashboard", url: portal },
  })
  const mail = await sendMail({ to: [email], subject: `Your Hash Marketplace partner login — ${d.trading_name}`, ...body })
    .then(async s => { await db().query(`UPDATE hash_contract SET events=events||$2::jsonb WHERE id=$1`, [id, JSON.stringify([event("login_emailed", "system", { to: s.to })])]); return { to: s.to } as { to: string[]; error?: string } })
    .catch(e => ({ to: [] as string[], error: String(e?.message || e) }))
  // Hash stakeholders get a notice without the password.
  const cc = [...await ccFor(row), row.hash_signature?.email].filter(Boolean) as string[]
  if (cc.length) {
    const notice = emailLayout({ heading: "Partner onboarded", paragraphs: [`${d.trading_name} signed ${row.reference} and now has a marketplace login (${email}).`, mail.error ? `The login email could not be sent (${mail.error}). Share the sign-in details from the super admin Contracts tab.` : "Their sign-in details were emailed to them."] })
    await sendMail({ to: cc, subject: `Onboarded: ${d.trading_name} on Hash Marketplace`, ...notice }).catch(() => undefined)
  }
  return {
    contract: publicContract(row, await listTeam()), vendor_id: created.vendor_id, email, portal_url: portal, mail,
    // Only returned when the partner did not get the email, so the console can show it once.
    temporary_password: mail.error ? created.temporary_password : undefined,
  }
}

export async function verifySeal(row: any) {
  if (!row.seal || !row.partner_signature) return false
  const expected = sealOf(sealKey(), row, row.partner_signature)
  return expected === row.seal && sha256(row.final_html) === row.final_sha256
}
