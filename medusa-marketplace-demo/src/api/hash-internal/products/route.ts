import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { catalog, reviewProduct } from "../../../lib/hash/marketplace"
import { internalAuthorized, consoleActor } from "../../../lib/hash/internal-auth"

// Server-to-server API for the Hash super-admin console: the marketplace product review queue.
// GET lists every partner listing with its approval state; POST approves or rejects one.

const reviewBody = z.object({
  action: z.literal("review"),
  product_id: z.string().min(1).max(200),
  approval: z.enum(["approved", "rejected"]),
  review_note: z.string().trim().max(1000).default(""),
})

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const rows = await catalog(req.scope)
  res.setHeader("Cache-Control", "no-store")
  res.json({
    products: rows.map((p: any) => ({
      product_id: p.product_id, vendor_id: p.vendor_id, vendor_name: p.vendor_name, title: p.title, description: p.description,
      thumbnail: p.thumbnail, gallery: (p.gallery || []).map((g: any) => g.url).slice(0, 8), approval: p.approval, review_note: p.review_note || "",
      status: p.status, price_inr: p.price_inr ?? null, stock: p.stock, categories: (p.categories || []).map((c: any) => c.name),
      specifications: p.specifications || {}, variants: (p.variants || []).map((v: any) => ({ id: v.id, sku: v.sku, title: v.title, options: v.options, stock: v.stock, price_inr: v.prices?.find((x: any) => x.currency_code === "inr")?.amount ?? null })),
      kind: p.kind, updated_at: p.updated_at,
    })),
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = reviewBody.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") })
  const b = parsed.data
  if (b.approval === "rejected" && b.review_note.length < 3) return res.status(400).json({ message: "Tell the partner why the product was rejected." })
  res.setHeader("Cache-Control", "no-store")
  res.json({ result: await reviewProduct(req.scope, consoleActor(req), b) })
}
