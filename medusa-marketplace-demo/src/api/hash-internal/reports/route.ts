import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { accounts } from "../../../lib/hash/accounts"
import { internalAuthorized, consoleActor } from "../../../lib/hash/internal-auth"

// Server-to-server API for the Hash super-admin console: the marketplace transaction and settlement reports.
// Same figures as the Partner Console, for one partner or all of them. Read only.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  res.setHeader("Cache-Control", "no-store")
  res.json(await accounts(consoleActor(req), req.query))
}
