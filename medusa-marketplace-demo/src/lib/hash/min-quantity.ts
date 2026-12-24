import { createHash, randomBytes, randomUUID } from "crypto"
import { Modules, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"
import { db, transaction, audit } from "./db"
import { fail, own, requireHash } from "./access"
import { requestAudience, salesChannels, visibleTo, type Audience } from "./channels"
import { emailLayout, mailConfigured, sendMail } from "./mailer"
import { partnerRecipients, sendPartnerEmail } from "./notifications"

// Minimum order quantity for cafes buying at business (B2B) terms in the dashboard Shop. Stored per listing:
//  NULL : nobody has answered yet ("missing"); sold with no minimum meanwhile
//  1    : no minimum
//  2+   : a cafe must buy at least this many of the product, all variants together
// App and website (B2C) customers never have a minimum, and neither do services.
export const MAX_MIN_QTY = 1000
export const minQty = z.number().int().min(1).max(MAX_MIN_QTY)
export const minQtyItems = z.array(z.object({ product_id: z.string().min(1).max(200), min_order_qty: minQty })).min(1).max(500)
  .refine(items => new Set(items.map(i => i.product_id)).size === items.length, "Send each product once")
const LINK_DAYS = 14

export function minQtyApplies(l: any) { return l.kind === "product" && visibleTo(l.channels, "b2b") }
export function minQtyMissing(l: any) { return minQtyApplies(l) && l.min_order_qty == null }
/** What a storefront should enforce for this audience. Always a number, 1 when there is no minimum. */
export function effectiveMinQty(l: any, audience: Audience) { return audience === "b2b" && minQtyApplies(l) ? Number(l.min_order_qty || 1) : 1 }

export function minQtyIssues(items: any[], listings: any[], audience: Audience) {
  const totals = new Map<string, { title: string, quantity: number }>()
  for (const i of items) {
    const id = i.product_id || i.variant?.product_id || i.product?.id
    const t = totals.get(id) || { title: i.product_title || i.title || "this product", quantity: 0 }
    t.quantity += Number(i.quantity || 0)
    totals.set(id, t)
  }
  return listings.flatMap(l => {
    const t = totals.get(l.product_id), min = effectiveMinQty(l, audience)
    return t && t.quantity < min ? [{ product_id: l.product_id, title: t.title, quantity: t.quantity, min_order_qty: min }] : []
  })
}

/**
 * Checked before a payment is created, not when an item is added, so a cafe can build the
 * quantity up in the cart and a paid cart can never be refused by a minimum that changed later.
 */
export async function validateMinQty(container: any, cart: any) {
  const ids = [...new Set((cart.items || []).map((i: any) => i.product_id || i.variant?.product_id || i.product?.id))]
  if (!ids.length) return
  const { rows } = await db().query("SELECT product_id,kind,channels,min_order_qty FROM hash_listing WHERE product_id=ANY($1::text[]) AND min_order_qty>1", [ids])
  if (!rows.length) return
  const audience = requestAudience({ publishable_key_context: { sales_channel_ids: [cart.sales_channel_id] } }, (await salesChannels(container)).b2b)
  const [issue] = minQtyIssues(cart.items, rows, audience)
  if (issue) fail(`Minimum order for ${issue.title.slice(0, 80)} is ${issue.min_order_qty}. Your cart has ${issue.quantity}, so add ${issue.min_order_qty - issue.quantity} more.`)
}

/** Sets minimums without unpublishing the listings: a quantity rule needs no content review. */
export async function setMinQty(a: any, items: z.infer<typeof minQtyItems>) {
  return transaction("min-order-qty", async c => {
    const { rows } = await c.query("SELECT product_id,vendor_id,kind,channels,min_order_qty FROM hash_listing WHERE product_id=ANY($1::text[]) FOR UPDATE", [items.map(i => i.product_id)])
    for (const i of items) {
      const l = rows.find((r: any) => r.product_id === i.product_id)
      if (!l) fail("Product not found", MedusaError.Types.NOT_FOUND)
      own(a, l.vendor_id)
      if (!minQtyApplies(l)) fail("Minimum order quantity is for physical products sold to gaming cafes (B2B or B2B2C)")
      await c.query("UPDATE hash_listing SET min_order_qty=$2 WHERE product_id=$1", [i.product_id, i.min_order_qty])
      await audit(c, a.id, "min_order_qty_set", i.product_id, { from: l.min_order_qty, to: i.min_order_qty })
    }
    return { updated: items.length }
  })
}

/* ---------- Ask the partner: a private link that shows only the missing minimums ---------- */

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex")
const MISSING = "l.kind='product' AND 'b2b'=ANY(l.channels) AND l.approval<>'rejected' AND l.min_order_qty IS NULL"

async function missingProducts(container: any, vendorId: string) {
  const { rows } = await db().query(`SELECT l.product_id FROM hash_listing l WHERE l.vendor_id=$1 AND ${MISSING} ORDER BY l.updated_at DESC LIMIT 500`, [vendorId])
  if (!rows.length) return []
  const products = await container.resolve(Modules.PRODUCT).listProducts({ id: rows.map((r: any) => r.product_id) }, { select: ["id", "title", "thumbnail"], take: 500 })
  return products.map((p: any) => ({ product_id: p.id, title: p.title, thumbnail: p.thumbnail || "" }))
}

export async function requestMinQty(container: any, a: any, vendorId: string, baseUrl: string) {
  requireHash(a)
  const { rows: [vendor] } = await db().query("SELECT id,name,status FROM hash_vendor WHERE id=$1", [vendorId])
  if (!vendor) fail("Partner not found", MedusaError.Types.NOT_FOUND)
  if (vendor.status !== "active") fail("Activate the partner first")
  const missing = await missingProducts(container, vendorId)
  if (!missing.length) fail("This partner has no products missing a minimum order quantity")
  const token = randomBytes(32).toString("base64url"), id = `hmq_${randomUUID()}`, url = `${baseUrl}/hash-minimums/${token}`
  // A new link replaces the partner's earlier one.
  await transaction(`min-qty-request:${vendorId}`, async c => {
    await c.query("DELETE FROM hash_min_qty_request WHERE vendor_id=$1", [vendorId])
    await c.query(`INSERT INTO hash_min_qty_request(id,vendor_id,token_hash,requested_by,expires_at) VALUES($1,$2,$3,$4,now()+make_interval(days => $5))`, [id, vendorId, sha256(token), a.id, LINK_DAYS])
    await audit(c, a.id, "min_order_qty_requested", vendorId, { products: missing.length })
  })
  const n = missing.length, products = n === 1 ? "1 product" : `${n} products`
  const mail = {
    subject: `Set the minimum order quantity for ${products} on Hash`,
    ...emailLayout({
      heading: "One quick detail is missing",
      paragraphs: [
        `Hi ${vendor.name}, tell us the smallest quantity a gaming cafe can order for ${products}:`,
        missing.slice(0, 10).map((p: any) => `• ${p.title}`).join("\n") + (n > 10 ? `\n…and ${n - 10} more` : ""),
        "It takes a minute and you don't need to sign in. Enter 1 if there is no minimum.",
      ],
      button: { label: "Fill in minimums", url },
      footer: `This private link works for ${LINK_DAYS} days. Please don't forward it.`,
    }),
  }
  const to: string[] = await partnerRecipients(db(), vendorId, "test")
  let result: any = { status: "no_email", error: "This partner has no email address" }
  if (to.length) {
    result = await sendPartnerEmail(to, mail)
    if (result.status === "not_configured" && mailConfigured()) result = await sendMail({ to, ...mail }).then(() => ({ status: "sent" }), (e: any) => ({ status: "failed", error: String(e?.message || e).slice(0, 300) }))
  }
  const sent = result.status === "sent"
  await db().query("UPDATE hash_min_qty_request SET sent_to=$2 WHERE id=$1", [id, sent ? to : []])
  // The link comes back too, so it can go over WhatsApp when email is not available.
  return { url, products: n, emailed: sent, to: sent ? to : [], error: sent ? null : result.error || "Email could not be sent" }
}

export async function minQtyRequests() {
  const { rows } = await db().query("SELECT vendor_id,sent_to,created_at,expires_at,answered_at FROM hash_min_qty_request")
  return rows
}

async function requestForToken(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null
  const { rows: [row] } = await db().query("SELECT r.*,v.name AS vendor_name FROM hash_min_qty_request r JOIN hash_vendor v ON v.id=r.vendor_id WHERE r.token_hash=$1 AND r.expires_at>now() AND v.status='active'", [sha256(token)])
  return row || null
}
export async function openMinQtyRequest(container: any, token: string) {
  const row = await requestForToken(token)
  return row ? { vendor_name: row.vendor_name, products: await missingProducts(container, row.vendor_id) } : null
}
/** The link can only fill in what is still missing. It cannot change a minimum that is already set. */
export async function answerMinQtyRequest(token: string, items: z.infer<typeof minQtyItems>) {
  const row = await requestForToken(token)
  if (!row) return null
  return transaction("min-order-qty", async c => {
    let updated = 0
    for (const i of items) {
      const { rowCount } = await c.query(`UPDATE hash_listing l SET min_order_qty=$3 WHERE l.product_id=$1 AND l.vendor_id=$2 AND ${MISSING}`, [i.product_id, row.vendor_id, i.min_order_qty])
      if (!rowCount) continue
      updated++
      await audit(c, `partner-link:${row.id}`, "min_order_qty_set", i.product_id, { from: null, to: i.min_order_qty })
    }
    if (updated) await c.query("UPDATE hash_min_qty_request SET answered_at=now() WHERE id=$1", [row.id])
    return { updated }
  })
}
