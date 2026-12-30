import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { internalAuthorized, consoleActor, publicBase, handle } from "../../../lib/hash/internal-auth"
import { addFollowUp, archiveTemplate, createAgreement, hashSignAndSend, listContracts, listTemplates, previewAgreement, requireKind, resendLink, saveTemplate, sendDraft, setStatus, updateAgreement } from "../../../lib/hash/contracts"
import { FIELD_TYPES, PARTY_FIELDS, VERTICALS } from "../../../lib/hash/agreement-engine"

// Agreements for any vertical, built from templates: the Contracts page of the super-admin console.
const id = z.string().min(1).max(200)
const text = (max: number) => z.string().trim().max(max)
const key = z.string().max(40)
const when = z.object({ field: key, is: text(200).optional(), not: text(200).optional() }).optional()
const field = z.object({ key, label: text(160).min(1), type: z.enum(FIELD_TYPES), required: z.boolean().optional(), options: z.array(text(120).min(1)).max(30).optional(), default: z.string().max(2000).optional(), help: text(300).optional(), when })
const row = z.object({ label: text(160).min(1), text: text(2000), when })
const agreementBody = z.object({
  title: text(160).min(3), party_label: text(60).min(2),
  groups: z.array(z.object({ title: text(120).min(1), fields: z.array(field).max(40) })).max(15),
  sections: z.array(z.object({ title: text(160).min(1), clauses: z.array(z.object({ text: text(5000), when })).max(40) })).max(40),
  schedules: z.array(z.object({ title: text(160).min(1), rows: z.array(row).max(40) })).max(10),
  summary: z.array(row).max(8),
})
const details = z.record(z.string().max(60), z.union([z.string().max(4000), z.number()]))
const emails = z.array(z.string().trim().email().max(320)).max(20)
const recipients = { stakeholder_ids: z.array(id).max(50).optional(), partner_emails: emails.optional(), cc_emails: emails.optional() }
const vertical = z.enum(VERTICALS)
const message = z.string().max(3000).optional()
const request = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), body: agreementBody, details }),
  z.object({ action: z.literal("create"), template_name: text(160).default(""), vertical, body: agreementBody, details, ...recipients }),
  z.object({ action: z.literal("update"), id, vertical: vertical.optional(), body: agreementBody.optional(), details: details.optional(), ...recipients }),
  z.object({ action: z.literal("follow_up"), id, note: text(2000).min(2), next_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), channel: z.enum(["note", "call", "email", "whatsapp", "meeting"]).optional() }),
  z.object({ action: z.literal("set_status"), id, status: z.enum(["negotiating", "agreed", "cancelled"]) }),
  z.object({ action: z.literal("send_draft"), id, message }),
  z.object({ action: z.literal("sign_and_send"), id, signer_id: id, message }),
  z.object({ action: z.literal("resend_link"), id, message }),
  z.object({ action: z.literal("save_template"), id: id.optional(), name: text(160).min(2), vertical, description: text(400).default(""), body: agreementBody }),
  z.object({ action: z.literal("archive_template"), id }),
])

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  await handle(res, async () => {
    res.setHeader("Cache-Control", "no-store")
    const [list, templates] = await Promise.all([listContracts("all"), listTemplates()])
    res.json({ ...list, templates, party_fields: PARTY_FIELDS })
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = request.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.slice(0, 5).map(i => `${i.path.join(".")}: ${i.message}`).join("; ") })
  const b: any = parsed.data, by = consoleActor(req).by
  res.setHeader("Cache-Control", "no-store")
  await handle(res, async () => {
    if (b.id && !b.action.endsWith("_template")) await requireKind(b.id, "agreement")
    switch (b.action) {
      case "preview": return void res.json({ result: previewAgreement(b) })
      case "create": return void res.json({ result: await createAgreement(by, b) })
      case "update": return void res.json({ result: await updateAgreement(by, b) })
      case "follow_up": return void res.json({ result: await addFollowUp(by, b) })
      case "set_status": return void res.json({ result: await setStatus(by, b) })
      case "send_draft": return void res.json({ result: await sendDraft(by, b) })
      case "sign_and_send": return void res.json({ result: await hashSignAndSend(by, { ...b, base_url: publicBase(req), ip: String(req.headers["x-hash-admin-ip"] || "").slice(0, 64) || undefined }) })
      case "resend_link": return void res.json({ result: await resendLink(by, { ...b, base_url: publicBase(req) }) })
      case "save_template": return void res.json({ result: await saveTemplate(by, b) })
      case "archive_template": await archiveTemplate(by, b.id); return void res.json({ ok: true })
    }
  })
}
