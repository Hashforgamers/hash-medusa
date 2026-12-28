import { z } from 'zod'
import { db } from './db'
import { fail } from './access'
import { accounts } from './accounts'
import { reconcileOrder } from './settlements'
import { deliveryCommand, tracking } from './delivery'
import { shippingCommands } from './delhivery'

// Marketplace orders for the super-admin console. Reads the same rows as the Partner Console.

const id = z.string().min(1).max(200)
const shipping = (action: string) => shippingCommands.options.find(o => o.shape.action.value === action)!
/** The same commands, with the same checks, that Hash staff use in the Partner Console. */
export const orderCommands = z.union([
  deliveryCommand,
  shipping('request_cancellation'),
  shipping('cancel_courier'),
  shipping('resolve_cancellation'),
  shipping('complete_cancellation'),
  shipping('record_manual_refund'),
  z.object({ action: z.literal('review_adjustment'), order_id: id, note: z.string().trim().min(3).max(1000) }),
  z.object({ action: z.literal('record_payout'), settlement_id: id, reference: z.string().trim().min(3).max(200) }),
  z.object({ action: z.literal('payout_failed'), settlement_id: id, reason: z.string().trim().min(3).max(1000) }),
])

export const STAGES = ['cancellation', 'refund_due', 'on_hold', 'to_ship', 'in_transit', 'completed', 'canceled', 'unpaid'] as const
/** One stage per order, so the counts add up to the number of orders. */
const STAGE = `CASE
  WHEN o.canceled_at IS NOT NULL OR o.reviewed_canceled THEN CASE WHEN o.captured_paise>o.refunded_paise THEN 'refund_due' ELSE 'canceled' END
  WHEN o.cancellation_request IS NOT NULL AND o.cancellation_request->>'status' IS DISTINCT FROM 'closed' THEN 'cancellation'
  WHEN o.completed_at IS NOT NULL THEN 'completed'
  WHEN o.paid_at IS NULL THEN 'unpaid'
  WHEN o.hold_reason IS NOT NULL THEN 'on_hold'
  WHEN o.delivery_status IN ('shipped','out_for_delivery','delivery_attempted','in_progress') THEN 'in_transit'
  ELSE 'to_ship' END`

const text = (value: any) => typeof value === 'string' ? value.trim().slice(0, 100) : ''

export async function listOrders(query: any) {
  const stage = text(query.stage), vendor = text(query.vendor_id) || null
  if (stage && !STAGES.includes(stage as any)) fail('Unknown order stage')
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit)) || 25)), offset = Math.max(0, Math.floor(Number(query.offset)) || 0)
  const q = text(query.q).replace(/^#/, ''), like = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null
  const from = `FROM hash_order o JOIN hash_vendor v ON v.id=o.vendor_id
    LEFT JOIN "order" native ON native.id=o.order_id LEFT JOIN order_address sa ON sa.id=native.shipping_address_id
    LEFT JOIN hash_shipment hs ON hs.order_id=o.order_id
    WHERE ($1::text IS NULL OR o.vendor_id=$1) AND ($2::text IS NULL OR native.display_id::text=$3 OR o.order_id=$3
      OR native.email ILIKE $2 OR concat_ws(' ',sa.first_name,sa.last_name) ILIKE $2 OR sa.phone ILIKE $2 OR v.name ILIKE $2
      OR hs.waybill=$3 OR o.delivery_details->>'tracking_number'=$3)`
  const [{ rows: counts }, { rows }] = await Promise.all([
    db().query(`SELECT ${STAGE} AS stage, count(*)::int AS n ${from} GROUP BY 1`, [vendor, like, q]),
    db().query(`SELECT o.order_id,native.display_id,o.vendor_id,v.name AS vendor_name,o.currency_code,o.total_paise,o.captured_paise,o.refunded_paise,
      COALESCE(o.order_placed_at,o.created_at) AS placed_at,o.paid_at,o.completed_at,o.canceled_at,o.hold_reason,o.delivery_status,o.delivery_kind,o.courier_mode,o.sales_channel,
      native.email AS customer_email,NULLIF(concat_ws(' ',sa.first_name,sa.last_name),'') AS customer_name,sa.phone AS customer_phone,sa.city,
      COALESCE(hs.waybill,NULLIF(o.delivery_details->>'tracking_number','')) AS tracking_number,o.cancellation_request->>'status' AS cancellation_status,${STAGE} AS stage
      ${from} AND ($4='' OR ${STAGE}=$4) ORDER BY COALESCE(o.order_placed_at,o.created_at) DESC,o.order_id LIMIT $5 OFFSET $6`, [vendor, like, q, stage, limit, offset]),
  ])
  const stages: Record<string, number> = Object.fromEntries(STAGES.map(s => [s, counts.find((c: any) => c.stage === s)?.n || 0]))
  return {
    orders: rows.map((r: any) => ({ ...r, total_paise: Number(r.total_paise), captured_paise: Number(r.captured_paise), refunded_paise: Number(r.refunded_paise) })),
    stages, count: stage ? stages[stage] : Object.values(stages).reduce((n, c) => n + c, 0), limit, offset,
  }
}

export async function orderDetail(container: any, a: any, orderId: string) {
  const { rows: [o] } = await db().query('SELECT vendor_id FROM hash_order WHERE order_id=$1', [orderId])
  if (!o) fail('Order not found', 'not_found' as any)
  // A payment provider hiccup must not hide the order from support; say the figures may be old instead.
  let stale = false
  try { await reconcileOrder(container, orderId) } catch { stale = true }
  const { data: [order] } = await container.resolve('query').graph({
    entity: 'order', fields: ['id', 'display_id', 'email', 'currency_code', 'created_at', 'items.title', 'items.variant_title', 'items.quantity', 'items.detail.quantity', 'items.unit_price', 'shipping_address.*'], filters: { id: orderId },
  })
  const { rows: [saved] } = await db().query(`SELECT o.order_id,o.vendor_id,v.name AS vendor_name,v.status AS vendor_status,o.total_paise,o.captured_paise,o.refunded_paise,o.hold_reason,o.payment_mode,o.canceled_at,o.reviewed_canceled,o.completed_at,o.paid_at,${STAGE} AS stage
    FROM hash_order o JOIN hash_vendor v ON v.id=o.vendor_id WHERE o.order_id=$1`, [orderId])
  const books: any = await accounts(a, { order_id: orderId, vendor_id: o.vendor_id, limit: 1 })
  return {
    order: order || null, stale, tracking: await tracking(orderId), accounts: books.detail,
    record: { ...saved, total_paise: Number(saved.total_paise), captured_paise: Number(saved.captured_paise), refunded_paise: Number(saved.refunded_paise) },
  }
}

/** What needs a person at Hash, for the dashboard. */
export async function marketplaceToDo(a: any) {
  const [{ stages }, { rows: [work] }, payouts] = await Promise.all([
    listOrders({ limit: 1 }),
    db().query(`SELECT
      (SELECT count(*)::int FROM hash_listing l JOIN hash_vendor v ON v.id=l.vendor_id JOIN product p ON p.id=l.product_id AND p.deleted_at IS NULL WHERE l.approval='pending' AND v.status='active') AS products_to_review,
      (SELECT count(*)::int FROM hash_vendor WHERE status='active' AND bank_details ? 'account_number' AND bank_verified_at IS NULL) AS banks_to_verify,
      (SELECT count(*)::int FROM hash_vendor_licence l JOIN hash_vendor v ON v.id=l.vendor_id WHERE l.status='pending' AND v.status='active') AS licences_to_review,
      (SELECT count(*)::int FROM hash_vendor WHERE status='active' AND business_details->>'fssai_expiry' ~ '^\\d{4}-\\d{2}-\\d{2}$' AND business_details->>'fssai_expiry' <= to_char(now()+interval '30 days','YYYY-MM-DD')) AS licences_expiring`),
    accounts(a, { view: 'payouts', limit: 1 }) as Promise<any>,
  ])
  const ready = payouts.settlement_totals.find((t: any) => t.state === 'ready')
  return { ...work, orders: stages, payouts_ready: { count: ready?.count || 0, amount_minor: ready?.amount_minor || 0 } }
}
