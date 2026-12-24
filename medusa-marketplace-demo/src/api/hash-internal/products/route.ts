import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { catalog, reviewProduct } from "../../../lib/hash/marketplace"
import { minQtyApplies, minQtyItems, minQtyMissing, minQtyRequests, requestMinQty, setMinQty } from "../../../lib/hash/min-quantity"
import { internalAuthorized, consoleActor, publicBase } from "../../../lib/hash/internal-auth"

// Server-to-server API for the Hash super-admin console: the marketplace product review queue.
// GET lists every partner listing with its approval state; POST approves or rejects one, sets minimum
// order quantities in place, or emails a partner a link that asks only for the missing ones.

const reviewBody = z.object({
  action: z.literal("review"),
  product_id: z.string().min(1).max(200),
  approval: z.enum(["approved", "rejected"]),
  review_note: z.string().trim().max(1000).default(""),
})

const body = z.discriminatedUnion("action", [
  reviewBody,
  z.object({ action: z.literal("set_min_qty"), items: minQtyItems }),
  z.object({ action: z.literal("request_min_qty"), vendor_id: z.string().min(1).max(200) }),
])

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const [rows, requests] = await Promise.all([catalog(req.scope), minQtyRequests()])
  res.setHeader("Cache-Control", "no-store")
  res.json({
    products: rows.map((p: any) => ({
      product_id: p.product_id, vendor_id: p.vendor_id, vendor_name: p.vendor_name, title: p.title, description: p.description,
      thumbnail: p.thumbnail, gallery: (p.gallery || []).map((g: any) => g.url).slice(0, 8), approval: p.approval, review_note: p.review_note || "",
      status: p.status, price_inr: p.price_inr ?? null, stock: p.stock, categories: (p.categories || []).map((c: any) => c.name),
      specifications: p.specifications || {}, variants: (p.variants || []).map((v: any) => ({ id: v.id, sku: v.sku, title: v.title, options: v.options, stock: v.stock, price_inr: v.prices?.find((x: any) => x.currency_code === "inr")?.amount ?? null })),
      kind: p.kind, channel: p.channel, min_order_qty: p.min_order_qty ?? null, min_qty_applies: minQtyApplies(p), min_qty_missing: p.approval !== "rejected" && minQtyMissing(p), updated_at: p.updated_at,
    })),
    min_qty_requests: requests,
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = body.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") })
  const b = parsed.data, a = consoleActor(req)
  res.setHeader("Cache-Control", "no-store")
  if (b.action === "set_min_qty") return res.json({ result: await setMinQty(a, b.items as any) })
  if (b.action === "request_min_qty") return res.json({ result: await requestMinQty(req.scope, a, b.vendor_id, publicBase(req)) })
  if (b.approval === "rejected" && b.review_note.length < 3) return res.status(400).json({ message: "Tell the partner why the product was rejected." })
  res.json({ result: await reviewProduct(req.scope, a, b) })
}
