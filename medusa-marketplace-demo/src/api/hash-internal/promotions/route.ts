import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { internalAuthorized, consoleActor } from "../../../lib/hash/internal-auth"
import { listPromotions, promotionCommand, runPromotion } from "../../../lib/hash/promotion-store"

// Store and partner offers for the super-admin console, with the same rules as the partner workspace.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  res.setHeader("Cache-Control", "no-store")
  res.json(await listPromotions(req.scope, consoleActor(req), req.query))
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = promotionCommand.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => i.message).join("; ") })
  res.setHeader("Cache-Control", "no-store")
  res.json({ result: await runPromotion(req.scope, consoleActor(req), parsed.data) })
}
