import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { internalAuthorized, handle } from "../../../../../lib/hash/internal-auth"
import { documentPdf, requireKind } from "../../../../../lib/hash/contracts"

// Agreement as a PDF: ?variant=draft (current details) or final (signed copy with certificate).
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  await handle(res, async () => {
    const id = String(req.params.id)
    await requireKind(id, "agreement")
    const pdf = await documentPdf(id, req.query.variant === "final" ? "final" : "draft")
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("Content-Disposition", `inline; filename="${pdf.filename}"`)
    res.type("application/pdf").send(pdf.content)
  })
}
