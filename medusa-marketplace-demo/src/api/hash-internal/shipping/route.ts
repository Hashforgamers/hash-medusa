import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { db } from "../../../lib/hash/db"
import { shippingAction, shippingCommands, shippingOverview } from "../../../lib/hash/delhivery"
import { resolveDispatch } from "../../../lib/hash/dispatch"
import { internalAuthorized, consoleActor } from "../../../lib/hash/internal-auth"

// Delhivery shipments, pickup addresses and delivery charges for the super-admin console.
// The API token itself is only changed in the partner workspace, and booking stays with the partner's order.
const ACTIONS = ["payer", "pickup", "enabled", "sync", "label", "reset_booking", "resolve_dispatch", "invoice", "wallet_snapshot"]

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const [{ shipments, ...rest }, { rows: partners }, { rows: orders }] = await Promise.all([
    shippingOverview(consoleActor(req)),
    db().query("SELECT id,name,status,shipping_payer,shipping_policy_revision FROM hash_vendor ORDER BY name"),
    db().query(`SELECT s.order_id,n.display_id FROM hash_shipment s JOIN "order" n ON n.id=s.order_id ORDER BY s.created_at DESC LIMIT 500`),
  ])
  const number = new Map(orders.map((o: any) => [o.order_id, o.display_id])), name = new Map(partners.map((p: any) => [p.id, p.name]))
  res.setHeader("Cache-Control", "no-store")
  res.json({
    ...rest, partners,
    shipments: shipments.map((s: any) => ({
      order_id: s.order_id, display_id: number.get(s.order_id) ?? null, vendor_id: s.vendor_id, vendor_name: name.get(s.vendor_id) || s.vendor_id, status: s.status, waybill: s.waybill,
      carrier_status: s.carrier_status, booking_error: s.booking_error, quote_paise: Number(s.quote_paise || 0), fee_paise: Number(s.fee_paise || 0), fee_final: s.fee_final,
      invoice_reference: s.invoice_reference, revision: s.revision, pickup_status: s.pickup_status, pickup_date: s.pickup_date, created_at: s.created_at,
    })),
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = shippingCommands.safeParse(req.body)
  if (!parsed.success || !ACTIONS.includes(parsed.data.action)) return res.status(400).json({ message: parsed.success ? "Do this in the partner workspace." : parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") })
  const b = parsed.data, a = consoleActor(req)
  res.setHeader("Cache-Control", "no-store")
  res.json({ result: await (b.action === "resolve_dispatch" ? resolveDispatch(a, b) : shippingAction(req.scope, a, b)) })
}
