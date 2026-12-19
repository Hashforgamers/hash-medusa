import net from "net"
import tls from "tls"
import { randomUUID } from "crypto"

// Minimal SMTP client (STARTTLS or implicit TLS, AUTH LOGIN) so partner emails use the same
// MAIL_* settings as the other Hash backends without adding a dependency.
export type SmtpConfig = { host: string, port: number, user: string, pass: string, secure: boolean, starttls: boolean, from: string }
export function smtpConfig(env = process.env): SmtpConfig | null {
 if (!env.MAIL_SERVER || !env.MAIL_USERNAME || !env.MAIL_PASSWORD) return null
 const secure = /^(1|true|yes)$/i.test(env.MAIL_USE_SSL || "")
 return {
  host: env.MAIL_SERVER, port: Number(env.MAIL_PORT || (secure ? 465 : 587)), user: env.MAIL_USERNAME, pass: env.MAIL_PASSWORD,
  secure, starttls: !secure && !/^(0|false|no)$/i.test(env.MAIL_USE_TLS || "true"),
  from: env.HASH_MAIL_FROM || env.MAIL_DEFAULT_SENDER || env.MAIL_USERNAME,
 }
}
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
const header = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`
const wrap = (s: string) => s.replace(/.{1,76}/g, "$&\r\n")
export function address(from: string) { return (from.match(/<([^>]+)>/)?.[1] || from).trim() }
export function buildMessage(from: string, to: string[], subject: string, text: string, html: string, now = new Date()) {
 const boundary = "hash-" + randomUUID()
 const domain = address(from).split("@")[1] || "hashforgamers.com"
 return [
  `From: ${from}`, `To: ${to.join(", ")}`, `Subject: ${header(subject)}`, `Date: ${now.toUTCString()}`,
  `Message-ID: <${randomUUID()}@${domain}>`, "MIME-Version: 1.0", `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
  `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(text)),
  `--${boundary}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(html)),
  `--${boundary}--`, "",
 ].join("\r\n")
}

export async function sendSmtp(cfg: SmtpConfig, to: string[], subject: string, text: string, html: string) {
 let socket: net.Socket = cfg.secure ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host }) : net.connect({ host: cfg.host, port: cfg.port })
 socket.setTimeout(30000)
 let buffer = "", waiting: ((line: string) => void) | null = null, failed: Error | null = null
 const onData = (d: Buffer) => {
  buffer += d.toString("utf8")
  // A reply is complete when its last line has "NNN " (space, not dash).
  const m = buffer.match(/(?:^|\r\n)(\d{3}) [^\r\n]*\r\n$/)
  if (m && waiting) { const reply = buffer; buffer = ""; const w = waiting; waiting = null; w(reply) }
 }
 const attach = (s: net.Socket) => { s.on("data", onData); s.on("error", e => { failed = e; waiting?.("") }); s.on("timeout", () => { failed = new Error("SMTP timeout"); s.destroy(); waiting?.("") }) }
 attach(socket)
 const read = () => new Promise<string>(resolve => { if (failed) return resolve(""); waiting = resolve })
 const expect = async (codes: number[], command?: string) => {
  const reply = read()
  if (command !== undefined) socket.write(command + "\r\n")
  const r = await reply
  if (failed) throw failed
  const code = Number(r.match(/(\d{3}) [^\r\n]*\r\n$/)?.[1])
  if (!codes.includes(code)) throw new Error(`SMTP ${command?.split(" ")[0] || "greeting"} failed: ${r.trim().split("\r\n").pop()}`)
  return r
 }
 try {
  await expect([220])
  await expect([250], "EHLO hash-marketplace")
  if (cfg.starttls) {
   await expect([220], "STARTTLS")
   socket.removeListener("data", onData)
   socket = tls.connect({ socket, servername: cfg.host })
   attach(socket)
   await new Promise<void>((resolve, reject) => { socket.once("secureConnect", () => resolve()); socket.once("error", reject) })
   await expect([250], "EHLO hash-marketplace")
  }
  await expect([334], "AUTH LOGIN")
  await expect([334], b64(cfg.user))
  await expect([235], b64(cfg.pass))
  await expect([250], `MAIL FROM:<${address(cfg.from)}>`)
  for (const r of to) await expect([250, 251], `RCPT TO:<${r}>`)
  await expect([354], "DATA")
  const body = buildMessage(cfg.from, to, subject, text, html).replace(/\r\n\./g, "\r\n..")
  await expect([250], body + "\r\n.")
  await expect([221], "QUIT").catch(() => {})
 } finally { socket.destroy() }
}
