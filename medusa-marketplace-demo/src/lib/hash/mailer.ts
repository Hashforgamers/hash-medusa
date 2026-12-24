import nodemailer from "nodemailer"

// SMTP mail for partner contracts. Uses the same SMTP2GO account as the HFG services.
// Env: SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, MAIL_FROM, MAIL_REPLY_TO (optional).
let transport: nodemailer.Transporter | null = null

export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
}

export type Mail = {
  to: string[]
  cc?: string[]
  subject: string
  html: string
  text: string
  attachments?: { filename: string; content: string | Buffer; contentType: string }[]
}

export async function sendMail(mail: Mail) {
  if (!mailConfigured()) throw Object.assign(new Error("Email is not set up on the marketplace backend. Add SMTP_HOST, SMTP_USER, SMTP_PASS and MAIL_FROM on Render."), { code: "mail_not_configured" })
  transport ||= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  })
  const unique = (list: string[] = []) => [...new Set(list.map(e => e.trim().toLowerCase()).filter(Boolean))]
  const to = unique(mail.to), cc = unique(mail.cc).filter(e => !to.includes(e))
  const info = await transport.sendMail({
    from: process.env.MAIL_FROM || "Hash For Gamers <notifications@hashforgamers.com>",
    replyTo: process.env.MAIL_REPLY_TO || undefined,
    to, cc: cc.length ? cc : undefined,
    subject: mail.subject, html: mail.html, text: mail.text,
    attachments: mail.attachments,
  })
  return { message_id: info.messageId, to, cc }
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string))

export type EmailParagraph = string | { title: string; lines: string[] }

/** Simple branded email body. `paragraphs` are plain text, or a bold title with lines under it; `button` adds one call to action. */
export function emailLayout(opts: { heading: string; paragraphs: EmailParagraph[]; button?: { label: string; url: string }; footer?: string }) {
  const p = opts.paragraphs.map(t => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1d2433">${typeof t === "string" ? esc(t).replace(/\n/g, "<br>") : `<b>${esc(t.title)}</b><br>${t.lines.map(esc).join("<br>")}`}</p>`).join("")
  const btn = opts.button ? `<p style="margin:22px 0"><a href="${esc(opts.button.url)}" style="background:#3b3bd6;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px;display:inline-block">${esc(opts.button.label)}</a></p><p style="font-size:12px;color:#667085;word-break:break-all">${esc(opts.button.url)}</p>` : ""
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f4f5f8;padding:24px;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;padding:28px"><tr><td><div style="font-weight:800;font-size:18px;color:#3b3bd6;margin-bottom:18px">Hash For Gamers</div><h1 style="font-size:20px;margin:0 0 16px;color:#101828">${esc(opts.heading)}</h1>${p}${btn}<p style="font-size:12px;color:#98a2b3;margin-top:24px">${esc(opts.footer || "Hashforgamers Private Limited · Mumbai, India")}</p></td></tr></table></body></html>`
  const text = [opts.heading, "", ...opts.paragraphs.map(t => typeof t === "string" ? t : ["", t.title, ...t.lines, ""].join("\n")), ...(opts.button ? ["", `${opts.button.label}: ${opts.button.url}`] : [])].join("\n")
  return { html, text }
}
