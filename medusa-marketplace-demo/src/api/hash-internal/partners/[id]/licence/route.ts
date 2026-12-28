import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { internalAuthorized } from "../../../../../lib/hash/internal-auth"
import { sendLicence } from "../../../../../lib/hash/licences"

// The FSSAI licence PDF of one partner, for the Hash super-admin console.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  await sendLicence(res, req.params.id)
}
