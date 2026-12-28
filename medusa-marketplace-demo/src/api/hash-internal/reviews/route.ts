import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { internalAuthorized, consoleActor } from "../../../lib/hash/internal-auth"
import { moderateReview, operationsReviews, reviewModeration } from "../../../lib/hash/reviews"

// Customer reviews for the super-admin console: read them, publish them or hide them with a reason.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  res.setHeader("Cache-Control", "no-store")
  res.json(await operationsReviews(consoleActor(req), req.query))
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = reviewModeration.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => i.message).join("; ") })
  res.setHeader("Cache-Control", "no-store")
  res.json({ result: await moderateReview(consoleActor(req), parsed.data) })
}
