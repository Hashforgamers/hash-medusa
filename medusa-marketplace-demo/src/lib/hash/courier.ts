import { z } from "zod"
import { db, transaction, audit } from "./db"
import { fail, own } from "./access"

// Delhivery booked by Hash is the default. A partner owner may switch to their own courier
// after accepting these terms. Hash can switch a partner back at any time.
export const COURIER_TERMS_VERSION = "own-courier-2026-12-v1"
export const COURIER_TERMS = [
 "You book, pay for and manage your own courier. Hash does not book pickups, buy postage or pay courier bills for these orders.",
 "Dispatch every paid order within your stated dispatch time and add the courier name and a valid tracking (AWB) number in the Partner Console within 24 hours of handing the parcel over.",
 "Tracking must be real and checkable. A tracking link must be an HTTPS page of the courier. Fake, reused or wrong tracking is a breach of these terms.",
 "Ship prepaid only. Never collect cash or extra charges from the customer at delivery.",
 "The delivery charge you set is the only amount Hash charges customers for delivery. You cannot add other delivery fees.",
 "You carry the risk of loss, damage, delay and return to origin (RTO) until the customer confirms delivery with their OTP, including the cost of re-shipping or refunding.",
 "Delivery is complete only when the customer gives the delivery OTP. Do not write the OTP on the parcel or share it with the courier.",
 "Hash may hold payouts for orders with no tracking, late dispatch, open disputes or failed deliveries until the issue is resolved, and may refund the customer from your payouts where you are at fault.",
 "Use customer names, phone numbers and addresses only to deliver the order. Do not store them for marketing or share them with anyone except your courier.",
 "You follow the law for every shipment, including GST invoices, e-way bills for consignments of ₹50,000 or more, and the courier's packing and prohibited goods rules.",
 "Hash may move you back to Hash-managed Delhivery delivery if these terms are broken or customers complain repeatedly. Orders already placed keep their courier.",
 "Each acceptance is recorded with your account, time and network address. Hash may update these terms; you must accept the new version before you can keep using your own courier for new changes.",
]

const https = z.string().trim().max(500).refine(s => { try { const u = new URL(s.replace("{awb}", "AWB")); return u.protocol === "https:" && !u.username && !u.password } catch { return false } }, "Use an HTTPS link without credentials")
export const courierCommand = z.object({
 action: z.literal("courier_settings"), vendor_id: z.string().min(1).max(200), revision: z.number().int().nonnegative(),
 mode: z.enum(["hash", "own"]),
 courier_name: z.string().trim().max(100).default(""),
 tracking_url_template: z.union([z.literal(""), https.refine(s => s.includes("{awb}"), "Put {awb} where the tracking number goes")]).default(""),
 customer_fee_inr: z.number().min(0).max(5000).multipleOf(0.01).default(0),
 dispatch_days: z.number().int().min(1).max(7).default(2),
 accept_terms: z.boolean().default(false), terms_version: z.string().max(100).default(""),
})

export function courierView(v: any) {
 const d = v.courier_details || {}
 return { mode: v.courier_mode || "hash", revision: Number(v.courier_revision || 0), courier_name: d.courier_name || "", tracking_url_template: d.tracking_url_template || "", customer_fee_paise: Number(d.customer_fee_paise || 0), dispatch_days: Number(d.dispatch_days || 2), terms_version: d.terms_version || null, terms_accepted_at: d.terms_accepted_at || null, current_terms_version: COURIER_TERMS_VERSION }
}
export function trackingLink(template: string | undefined, awb: string) {
 return template && awb ? template.replace("{awb}", encodeURIComponent(awb)) : ""
}

export async function saveCourierSettings(a: any, b: z.infer<typeof courierCommand>, meta: { ip?: string, user_agent?: string }) {
 own(a, b.vendor_id)
 if (!a.superAdmin && a.role !== "owner") fail("Only the partner owner can change the courier")
 if (b.mode === "own") {
  if (a.superAdmin) fail("The partner owner must turn on their own courier and accept the terms")
  if (!b.accept_terms || b.terms_version !== COURIER_TERMS_VERSION) fail("Read and accept the current own-courier terms to continue")
  if (b.courier_name.length < 2) fail("Enter your courier partner's name")
 }
 return transaction(`vendor:${b.vendor_id}`, async c => {
  const { rows: [v] } = await c.query("SELECT courier_mode,courier_details,courier_revision FROM hash_vendor WHERE id=$1 FOR UPDATE", [b.vendor_id])
  if (!v) fail("Partner not found")
  if (Number(v.courier_revision) !== b.revision) fail("Courier settings changed; refresh and try again")
  const details = b.mode === "own" ? {
   courier_name: b.courier_name, tracking_url_template: b.tracking_url_template, customer_fee_paise: Math.round(b.customer_fee_inr * 100), dispatch_days: b.dispatch_days,
   terms_version: COURIER_TERMS_VERSION, terms_accepted_at: new Date().toISOString(), terms_accepted_by: a.id,
  } : { ...v.courier_details, disabled_at: new Date().toISOString(), disabled_by: a.id }
  await c.query("UPDATE hash_vendor SET courier_mode=$2,courier_details=$3,courier_revision=courier_revision+1,shipping_policy_revision=shipping_policy_revision+1 WHERE id=$1", [b.vendor_id, b.mode, JSON.stringify(details)])
  if (b.mode === "own") await c.query("INSERT INTO hash_courier_terms_acceptance(vendor_id,version,accepted_by,accepted_email,ip,user_agent,terms) VALUES($1,$2,$3,$4,$5,$6,$7)", [b.vendor_id, COURIER_TERMS_VERSION, a.id, a.email || "", (meta.ip || "").slice(0, 100), (meta.user_agent || "").slice(0, 300), JSON.stringify(COURIER_TERMS)])
  await audit(c, a.id, "courier_settings_changed", b.vendor_id, { from: v.courier_mode, to: b.mode, courier_name: b.mode === "own" ? b.courier_name : undefined, terms_version: b.mode === "own" ? COURIER_TERMS_VERSION : undefined })
  return { ok: true, mode: b.mode }
 })
}

// Own-courier orders: Hash never books Delhivery for them.
export function assertHashCourier(o: any) {
 if (o?.courier_mode === "own") fail("This order ships with the partner's own courier. Add the courier and tracking number in Orders > Update delivery.")
}
export async function ownCourierDetails(vendorId: string) {
 const { rows: [v] } = await db().query("SELECT courier_mode,courier_details FROM hash_vendor WHERE id=$1", [vendorId])
 return v?.courier_details || {}
}
