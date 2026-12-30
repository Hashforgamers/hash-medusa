import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { internalAuthorized, consoleActor, publicBase, handle } from "../../../lib/hash/internal-auth"
import { listContracts, createContract, updateContract, addFollowUp, setStatus, sendDraft, hashSignAndSend, resendLink, onboardFromContract, requireKind } from "../../../lib/hash/contracts"

// Partner contracts for the super-admin console: drafts, follow-ups, Hash e-signature and partner signing links.
const id = z.string().min(1).max(200)
const details = z.record(z.string(), z.union([z.string().max(600), z.number()]))
const ids = z.array(id).max(50)
const emails = z.array(z.string().trim().email().max(320)).max(20)
const recipients = { stakeholder_ids: ids.optional(), partner_emails: emails.optional(), cc_emails: emails.optional() }
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), details, vendor_id: id.nullable().optional(), ...recipients }),
  z.object({ action: z.literal("update"), id, details: details.optional(), vendor_id: id.nullable().optional(), ...recipients }),
  z.object({ action: z.literal("follow_up"), id, note: z.string().trim().min(2).max(2000), next_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), channel: z.enum(["note", "call", "email", "whatsapp", "meeting"]).optional() }),
  z.object({ action: z.literal("set_status"), id, status: z.enum(["negotiating", "agreed", "cancelled"]) }),
  z.object({ action: z.literal("send_draft"), id, message: z.string().max(3000).optional() }),
  z.object({ action: z.literal("sign_and_send"), id, signer_id: id, message: z.string().max(3000).optional() }),
  z.object({ action: z.literal("resend_link"), id, message: z.string().max(3000).optional() }),
  z.object({ action: z.literal("onboard"), id }),
])

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  await handle(res, async () => { res.setHeader("Cache-Control", "no-store"); res.json(await listContracts()) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = body.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") })
  const b: any = parsed.data, by = consoleActor(req).by
  res.setHeader("Cache-Control", "no-store")
  await handle(res, async () => {
    if (b.id) await requireKind(b.id, "marketplace")
    switch (b.action) {
      case "create": return void res.json({ result: await createContract(by, b) })
      case "update": return void res.json({ result: await updateContract(by, b) })
      case "follow_up": return void res.json({ result: await addFollowUp(by, b) })
      case "set_status": return void res.json({ result: await setStatus(by, b) })
      case "send_draft": return void res.json({ result: await sendDraft(by, b) })
      case "sign_and_send": return void res.json({ result: await hashSignAndSend(by, { ...b, base_url: publicBase(req), ip: String(req.headers["x-hash-admin-ip"] || "").slice(0, 64) || undefined }) })
      case "resend_link": return void res.json({ result: await resendLink(by, { ...b, base_url: publicBase(req) }) })
      case "onboard": return void res.json({ result: await onboardFromContract(req.scope, by, b.id) })
    }
  })
}
