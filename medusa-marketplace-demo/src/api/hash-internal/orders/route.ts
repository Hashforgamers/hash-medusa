import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { fail } from "../../../lib/hash/access"
import { db } from "../../../lib/hash/db"
import { internalAuthorized, consoleActor } from "../../../lib/hash/internal-auth"
import { orderCommands, listOrders, orderDetail, marketplaceOverview, marketplaceToDo } from "../../../lib/hash/console-orders"
import { updateDelivery } from "../../../lib/hash/delivery"
import { requestCancellation, cancelCourier, resolveCancellation } from "../../../lib/hash/cancellation"
import { completeCancellation, recordManualRefund } from "../../../lib/hash/cancellation-completion"
import { markPayoutFailed, recordPayout, reconcileOrder, reviewAdjustment } from "../../../lib/hash/settlements"

// Marketplace orders, cancellations, refunds and partner payouts for the super-admin console.
// The console checks the member's role before it calls: the money actions need the finance permission there.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  res.setHeader("Cache-Control", "no-store")
  if (req.query.view === "todo") return void res.json(await marketplaceToDo(consoleActor(req)))
  if (req.query.view === "overview") return void res.json(await marketplaceOverview(consoleActor(req)))
  if (typeof req.query.order_id === "string") return void res.json(await orderDetail(req.scope, consoleActor(req), req.query.order_id))
  res.json(await listOrders(req.query))
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!internalAuthorized(req, res)) return
  const parsed = orderCommands.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: "Check the details you entered and try again." })
  const b: any = parsed.data, a = consoleActor(req)
  res.setHeader("Cache-Control", "no-store")
  if (b.order_id) {
    if (!(await db().query("SELECT 1 FROM hash_order WHERE order_id=$1", [b.order_id])).rowCount) fail("Order not found", "not_found" as any)
    // A cancellation can only be judged against the latest payment and delivery state.
    if (b.action === "request_cancellation") await reconcileOrder(req.scope, b.order_id)
  }
  const work: Record<string, () => Promise<unknown>> = {
    update_delivery: () => updateDelivery(req.scope, a, b),
    request_cancellation: () => requestCancellation(b.order_id, b.reason, { actor: a }),
    cancel_courier: () => cancelCourier(a, b.order_id),
    resolve_cancellation: () => resolveCancellation(a, b),
    complete_cancellation: () => completeCancellation(req.scope, a, b),
    record_manual_refund: () => recordManualRefund(req.scope, a, b),
    review_adjustment: () => reviewAdjustment(req.scope, a, b.order_id, b.note),
    record_payout: () => recordPayout(req.scope, a, b.settlement_id, b.reference),
    payout_failed: () => markPayoutFailed(a, b.settlement_id, b.reason),
  }
  res.json({ result: await work[b.action]() })
}
