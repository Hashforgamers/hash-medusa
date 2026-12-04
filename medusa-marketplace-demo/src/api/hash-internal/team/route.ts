import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { internalAuthorized, handle } from "../../../lib/hash/internal-auth"
import { listTeam, saveTeamMember, deleteTeamMember } from "../../../lib/hash/contracts"

// Hash team profiles: stakeholders CC'd on partner contract emails, and authorised signatories.
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: z.string().max(200).optional(), name: z.string().trim().min(2).max(150), title: z.string().trim().max(150).default(""), email: z.string().trim().email().max(320), phone: z.string().trim().max(40).default(""), is_signatory: z.boolean().default(false), active: z.boolean().default(true) }),
  z.object({ action: z.literal("delete"), id: z.string().min(1).max(200) }),
])

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  await handle(res, async () => { res.setHeader("Cache-Control", "no-store"); res.json({ team: await listTeam() }) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = body.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") })
  const b = parsed.data
  await handle(res, async () => {
    if (b.action === "save") return void res.json({ result: await saveTeamMember(b as any) })
    await deleteTeamMember(b.id); res.json({ result: { ok: true } })
  })
}
