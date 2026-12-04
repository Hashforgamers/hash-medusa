import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { db, audit, transaction } from "../../../lib/hash/db"
import { onboard } from "../../../lib/hash/marketplace"
import { internalAuthorized as authorized, consoleActor } from "../../../lib/hash/internal-auth"
import { fail } from "../../../lib/hash/access"
import { MedusaError } from "@medusajs/framework/utils"

// Server-to-server API for the Hash super-admin console (vendor-Onboard): list, onboard, suspend partners.

const onboardBody = z.object({
  action: z.literal("onboard"),
  name: z.string().trim().min(2).max(150),
  email: z.string().trim().email().transform(s => s.toLowerCase()),
  commission_bps: z.number().int().min(0).max(10000).default(0),
  payment_mode: z.enum(["hash_collects", "vendor_direct"]).default("hash_collects"),
})
const statusBody = z.object({
  action: z.literal("set_status"),
  vendor_id: z.string().min(1).max(200),
  status: z.enum(["active", "suspended"]),
})
const body = z.discriminatedUnion("action", [onboardBody, statusBody])

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!authorized(req, res)) return
  const { rows } = await db().query(`
    SELECT v.id, v.name, v.status, v.commission_bps, v.payment_mode, v.created_at,
      v.business_details->>'legal_name' AS legal_name, v.business_details->>'phone' AS phone,
      v.business_details->>'city' AS city, coalesce(v.business_details,'{}'::jsonb) AS business_details, (v.bank_details ? 'account_number') AS bank_added, (v.bank_verified_at IS NOT NULL) AS bank_verified,
      (SELECT u.email FROM hash_member m JOIN "user" u ON u.id=m.user_id AND u.deleted_at IS NULL WHERE m.vendor_id=v.id AND m.role='owner' ORDER BY u.created_at LIMIT 1) AS owner_email,
      (SELECT count(*)::int FROM hash_member m WHERE m.vendor_id=v.id) AS members,
      (SELECT count(*)::int FROM hash_listing l WHERE l.vendor_id=v.id AND l.approval='approved') AS listings_approved,
      (SELECT count(*)::int FROM hash_listing l WHERE l.vendor_id=v.id AND l.approval='pending') AS listings_pending,
      (SELECT count(*)::int FROM hash_listing l WHERE l.vendor_id=v.id AND l.approval='rejected') AS listings_rejected,
      (SELECT count(*)::int FROM hash_order o WHERE o.vendor_id=v.id AND o.paid_at IS NOT NULL AND o.canceled_at IS NULL) AS paid_orders,
      (SELECT coalesce(sum(o.captured_paise-o.refunded_paise),0)::bigint FROM hash_order o WHERE o.vendor_id=v.id AND o.paid_at IS NOT NULL) AS net_captured_paise
    FROM hash_vendor v ORDER BY v.created_at DESC LIMIT 1000`)
  res.setHeader("Cache-Control", "no-store")
  res.json({ partners: rows.map(r => ({ ...r, net_captured_paise: Number(r.net_captured_paise) })) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!authorized(req, res)) return
  const parsed = body.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") })
  const b = parsed.data, a = consoleActor(req)
  res.setHeader("Cache-Control", "no-store")
  if (b.action === "onboard") {
    const result = await onboard(req.scope, a, { ...b, payout_details: "" })
    return res.json({ result })
  }
  await transaction(`vendor:${b.vendor_id}`, async c => {
    const { rowCount } = await c.query("UPDATE hash_vendor SET status=$2 WHERE id=$1", [b.vendor_id, b.status])
    if (!rowCount) fail("Partner not found", MedusaError.Types.NOT_FOUND)
    await audit(c, a.id, "vendor_status_updated", b.vendor_id, { status: b.status, via: "super_admin_console" })
  })
  res.json({ result: { ok: true } })
}
