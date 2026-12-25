import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { rateQuoteCommand } from "../../../lib/hash/delhivery"
import { rateQuote } from "../../../lib/hash/rate-quote"
import { internalAuthorized, consoleActor } from "../../../lib/hash/internal-auth"

// Server-to-server API for the Hash super-admin console: a Delhivery price check. Books and stores nothing.
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = rateQuoteCommand.safeParse({ ...(req.body as any), action: "rate_quote" })
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => i.message).join("; ") })
  res.setHeader("Cache-Control", "no-store")
  res.json({ result: await rateQuote(consoleActor(req), parsed.data) })
}
