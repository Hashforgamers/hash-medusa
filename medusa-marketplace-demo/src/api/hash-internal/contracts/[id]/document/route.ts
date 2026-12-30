import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { internalAuthorized, handle } from "../../../../../lib/hash/internal-auth"
import { documentHtml, requireKind } from "../../../../../lib/hash/contracts"

// Contract document as printable HTML: ?variant=draft (current details) or final (signed copy with certificate).
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  await handle(res, async () => {
    await requireKind(String(req.params.id), "marketplace")
    const doc = await documentHtml(String(req.params.id), req.query.variant === "final" ? "final" : "draft")
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Filename", doc.filename)
    res.type("html").send(doc.html)
  })
}
