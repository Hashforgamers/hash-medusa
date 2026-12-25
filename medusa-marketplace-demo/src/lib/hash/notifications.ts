import { randomUUID } from "crypto"
import { z } from "zod"
import { db, transaction, audit } from "./db"
import { fail, own } from "./access"
import { smtpConfig, sendSmtp } from "./smtp"

// Every new order queues one email to the partner in hash_notification (an outbox), inside the
// same transaction that records the order, so no order is missed. A job sends and retries.
// Transport: SMTP from MAIL_SERVER/MAIL_PORT/MAIL_USERNAME/MAIL_PASSWORD/MAIL_USE_TLS/MAIL_USE_SSL/MAIL_DEFAULT_SENDER
// (same settings as the other Hash backends), else the SMTP2GO HTTP API (SMTP2GO_API_KEY), else "not_configured".
export const notificationCommand = z.object({
 action: z.literal("notification_settings"), vendor_id: z.string().min(1).max(200),
 emails: z.array(z.string().trim().toLowerCase().email()).max(5),
 new_order: z.boolean().default(true), cancellation: z.boolean().default(true),
})
export const testMailCommand = z.object({ action: z.literal("notification_test"), vendor_id: z.string().min(1).max(200) })

export function notificationView(v: any, ownerEmails: string[] = []) {
 const s = v.notification_settings || {}
 const emails: string[] = s.emails?.length ? s.emails : []
 return { emails, new_order: s.new_order !== false, cancellation: s.cancellation !== false, fallback_emails: emails.length ? [] : fallbackEmails(v, ownerEmails) }
}
function fallbackEmails(v: any, ownerEmails: string[]) {
 return [...new Set([v.business_details?.support_email, ...ownerEmails].filter(Boolean).map((e: string) => e.toLowerCase()))].slice(0, 5)
}
export async function partnerRecipients(c: any, vendorId: string, kind: "new_order" | "cancellation" | "test") {
 const { rows: [v] } = await c.query("SELECT notification_settings,business_details FROM hash_vendor WHERE id=$1", [vendorId])
 if (!v) return []
 const s = v.notification_settings || {}
 if (kind !== "test" && s[kind] === false) return []
 if (s.emails?.length) return s.emails
 const { rows } = await c.query(`SELECT u.email FROM hash_member m JOIN "user" u ON u.id=m.user_id WHERE m.vendor_id=$1 AND m.role='owner' AND u.deleted_at IS NULL`, [vendorId])
 return fallbackEmails(v, rows.map((r: any) => r.email))
}

export async function saveNotificationSettings(a: any, b: z.infer<typeof notificationCommand>) {
 own(a, b.vendor_id)
 if (!a.superAdmin && a.role !== "owner") fail("Only the partner owner can change order notifications")
 const emails = [...new Set(b.emails)]
 return transaction(`vendor:${b.vendor_id}`, async c => {
  const { rowCount } = await c.query("UPDATE hash_vendor SET notification_settings=$2 WHERE id=$1", [b.vendor_id, JSON.stringify({ emails, new_order: b.new_order, cancellation: b.cancellation })])
  if (!rowCount) fail("Partner not found")
  await audit(c, a.id, "notification_settings_changed", b.vendor_id, { emails, new_order: b.new_order, cancellation: b.cancellation })
  return { ok: true }
 })
}

const esc = (v: any) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))
const rupees = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(paise || 0) / 100)
export function portalUrl() { return (process.env.HASH_PORTAL_URL || "https://partners.hashforgamers.com").replace(/\/$/, "") }

export function orderEmail(o: any, items: { title: string, quantity: number }[], vendor: any) {
 const channel = o.sales_channel === "b2b" ? "B2B · gaming cafe" : "B2C · Hash app / website"
 const own = o.courier_mode === "own", d = vendor.courier_details || {}
 const next = o.delivery_kind === "service" ? "Accept the order and prepare the service. The customer confirms completion with their OTP."
  : own ? `Pack and ship with ${d.courier_name || "your courier"} within ${d.dispatch_days || 2} business day(s), then add the tracking number in the Partner Console within 24 hours.`
   : "Accept the order and mark it Ready to Ship. Hash books the Delhivery pickup from the Partner Console."
 const ref = o.order_id
 const subject = `New Hash order ${ref} · ${rupees(o.total_paise)}`
 const rows = items.map(i => `<tr><td style="padding:6px 0">${esc(i.title)}</td><td style="padding:6px 0;text-align:right">× ${esc(i.quantity)}</td></tr>`).join("")
 const html = `<!doctype html><html><body style="margin:0;background:#f5f7f7;font-family:Arial,sans-serif;color:#182d29"><div style="max-width:560px;margin:0 auto;padding:24px"><div style="font-size:26px;font-weight:800;color:#08664f">hash</div><div style="background:#fff;border:1px solid #e0e7e5;border-radius:12px;padding:24px;margin-top:16px"><h1 style="font-size:20px;margin:0 0 8px">You have a new order</h1><p style="color:#60746e;margin:0 0 16px">${esc(vendor.name)} · ${esc(channel)}</p><table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table><p style="font-size:14px;border-top:1px solid #e0e7e5;padding-top:12px">Order <b>${esc(ref)}</b><br>Total paid ${esc(rupees(o.total_paise))} · your amount after commission ${esc(rupees(o.net_paise))}<br>Delivery: ${own ? "your own courier" : o.delivery_kind === "service" ? "service" : "Delhivery (booked by Hash)"}</p><p style="font-size:14px;background:#ecf4f0;border-radius:8px;padding:12px">${esc(next)}</p><p><a href="${esc(portalUrl())}/" style="display:inline-block;background:#08664f;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600">Open orders</a></p><p style="font-size:12px;color:#60746e">The delivery address is in the Partner Console. Never share the customer's delivery OTP with the courier.</p></div><p style="font-size:11px;color:#60746e">You get this because you are listed for order notifications. Change the addresses in Partner Console &gt; Settings &gt; Order notifications.</p></div></body></html>`
 const text = `You have a new Hash order\n${vendor.name} · ${channel}\n\n${items.map(i => `${i.title} x ${i.quantity}`).join("\n")}\n\nOrder ${ref}\nTotal paid ${rupees(o.total_paise)} · your amount after commission ${rupees(o.net_paise)}\n\n${next}\n\nOpen orders: ${portalUrl()}/\n`
 return { subject, html, text }
}

export async function queueOrderEmail(c: any, orderId: string, vendorId: string) {
 await c.query("INSERT INTO hash_notification(id,vendor_id,order_id,kind) VALUES($1,$2,$3,'new_order') ON CONFLICT(order_id,kind) DO NOTHING", [randomUUID(), vendorId, orderId])
}
export async function queueCancellationEmail(orderId: string) {
 const { rows: [o] } = await db().query("SELECT vendor_id FROM hash_order WHERE order_id=$1", [orderId])
 if (o) await db().query("INSERT INTO hash_notification(id,vendor_id,order_id,kind) VALUES($1,$2,$3,'cancellation') ON CONFLICT(order_id,kind) DO NOTHING", [randomUUID(), o.vendor_id, orderId])
}

export async function sendPartnerEmail(to: string[], mail: { subject: string, html: string, text: string }) {
 const smtp = smtpConfig()
 if (smtp) {
  try { await sendSmtp(smtp, to, mail.subject, mail.text, mail.html); return { status: "sent" } }
  catch (e: any) { return { status: "failed", error: String(e?.message || e).slice(0, 500) } }
 }
 const key = process.env.SMTP2GO_API_KEY
 if (!key) return { status: "not_configured", error: "Set MAIL_SERVER, MAIL_USERNAME and MAIL_PASSWORD to send partner emails" }
 const r = await fetch("https://api.smtp2go.com/v3/email/send", { method: "POST", redirect: "error", signal: AbortSignal.timeout(20000), headers: { "Content-Type": "application/json", "X-Smtp2go-Api-Key": key }, body: JSON.stringify({ sender: process.env.HASH_MAIL_FROM || process.env.MAIL_DEFAULT_SENDER || "Hash Marketplace <orders@hashforgamers.com>", to, subject: mail.subject, html_body: mail.html, text_body: mail.text }) })
 const body: any = await r.json().catch(() => ({}))
 if (!r.ok || !body?.data?.succeeded) return { status: "failed", error: String(body?.data?.error || body?.data?.failures?.[0] || `SMTP2GO ${r.status}`).slice(0, 500) }
 return { status: "sent" }
}

async function render(container: any, n: any) {
 const { rows: [o] } = await db().query("SELECT * FROM hash_order WHERE order_id=$1", [n.order_id])
 const { rows: [vendor] } = await db().query("SELECT name,courier_details FROM hash_vendor WHERE id=$1", [n.vendor_id])
 if (!o || !vendor) return null
 const { data: [order] } = await container.resolve("query").graph({ entity: "order", fields: ["id", "display_id", "items.title", "items.quantity","items.detail.quantity"], filters: { id: n.order_id } })
 const items = (order?.items || []).map((i: any) => ({ title: i.title, quantity: Number(i.quantity) }))
 if (n.kind === "cancellation") {
  const subject = `Cancellation requested · Hash order ${o.order_id}`
  const text = `The customer asked to cancel order ${o.order_id}. Stop dispatch if you have not shipped it yet and follow the steps in the Partner Console.\n\n${portalUrl()}/\n`
  return { subject, text, html: `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#182d29"><p><b>The customer asked to cancel order ${esc(o.order_id)}.</b></p><p>Stop dispatch if you have not shipped it yet and follow the steps in the Partner Console.</p><p><a href="${esc(portalUrl())}/">Open orders</a></p></body></html>` }
 }
 return orderEmail(o, items, vendor)
}

// Called by the job and right after an order is recorded. Safe to run concurrently.
export async function deliverNotifications(container: any, limit = 20) {
 const { rows } = await db().query(`UPDATE hash_notification SET status='sending',attempts=attempts+1,next_attempt_at=now()+interval '10 minutes'
  WHERE id IN (SELECT id FROM hash_notification WHERE status IN ('pending','failed') AND attempts<8 AND next_attempt_at<=now() ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING *`, [limit])
 for (const n of rows) {
  let result: any
  try {
   const to = await partnerRecipients(db(), n.vendor_id, n.kind)
   const mail = to.length ? await render(container, n) : null
   result = !to.length ? { status: "skipped", error: "No notification email set or this alert is turned off" } : !mail ? { status: "skipped", error: "Order not found" } : { ...(await sendPartnerEmail(to, mail)), to, subject: mail.subject }
  } catch (e: any) { result = { status: "failed", error: String(e?.message || e).slice(0, 500) } }
  // Back off 1, 2, 4 ... minutes between retries.
  await db().query(`UPDATE hash_notification SET status=$2,last_error=$3,recipients=COALESCE($4,recipients),subject=COALESCE($5,subject),sent_at=CASE WHEN $2='sent' THEN now() ELSE sent_at END,next_attempt_at=now()+make_interval(mins => power(2,attempts-1)::int) WHERE id=$1`,
   [n.id, result.status, result.error || null, result.to || null, result.subject || null])
 }
 return rows.length
}

export async function sendTestEmail(a: any, vendorId: string) {
 own(a, vendorId)
 const to = await partnerRecipients(db(), vendorId, "test")
 if (!to.length) fail("Add at least one notification email first")
 const { rows: [v] } = await db().query("SELECT name FROM hash_vendor WHERE id=$1", [vendorId])
 const result = await sendPartnerEmail(to, { subject: "Hash order notifications are working", text: `This is a test from the Hash Partner Console for ${v?.name}. New orders will be sent to: ${to.join(", ")}.`, html: `<p>This is a test from the Hash Partner Console for <b>${esc(v?.name)}</b>.</p><p>New orders will be sent to: ${esc(to.join(", "))}.</p>` })
 await audit(db(), a.id, "notification_test_sent", vendorId, { to, status: result.status })
 if (result.status !== "sent") fail(result.error || "Test email failed")
 return { ok: true, to }
}

export async function notificationLog(vendorId: string | null) {
 const { rows } = await db().query("SELECT id,vendor_id,order_id,kind,status,recipients,subject,attempts,last_error,created_at,sent_at FROM hash_notification WHERE ($1::text IS NULL OR vendor_id=$1) ORDER BY created_at DESC LIMIT 50", [vendorId])
 return rows
}
