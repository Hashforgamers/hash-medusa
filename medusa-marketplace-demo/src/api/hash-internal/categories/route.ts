import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { internalAuthorized, consoleActor } from "../../../lib/hash/internal-auth"
import { categories, categoryCommand, saveCategory } from "../../../lib/hash/categories"

// Shop categories for the super-admin console. The specifications each category asks for are kept when they are not sent.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  res.setHeader("Cache-Control", "no-store")
  res.json({ categories: await categories(req.scope, true) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = categoryCommand.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") })
  res.setHeader("Cache-Control", "no-store")
  res.json({ result: await saveCategory(req.scope, consoleActor(req), parsed.data) })
}
