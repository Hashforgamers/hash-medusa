import net from "net"
import { sendSmtp, smtpConfig, buildMessage } from "../smtp"

describe("smtp", () => {
 it("reads the shared MAIL_* settings", () => {
  const c = smtpConfig({ MAIL_SERVER: "mail.smtp2go.com", MAIL_PORT: "2525", MAIL_USERNAME: "u@x.in", MAIL_PASSWORD: "p", MAIL_USE_TLS: "true", MAIL_USE_SSL: "false", MAIL_DEFAULT_SENDER: "support@x.in" } as any)!
  expect(c).toMatchObject({ host: "mail.smtp2go.com", port: 2525, secure: false, starttls: true, from: "support@x.in" })
  expect(smtpConfig({} as any)).toBeNull()
 })
 it("builds a multipart message with encoded subject", () => {
  const m = buildMessage("Hash <a@x.in>", ["b@y.in"], "New order · ₹10", "hi", "<p>hi</p>")
  expect(m).toContain("Subject: =?UTF-8?B?")
  expect(m).toContain("multipart/alternative")
 })
 it("talks SMTP with AUTH LOGIN and delivers the message", async () => {
  const seen: string[] = []
  const server = net.createServer(s => {
   let data = false, buf = ""
   s.write("220 test ready\r\n")
   s.on("data", d => {
    buf += d.toString()
    let i
    while ((i = buf.indexOf("\r\n")) >= 0) {
     const line = buf.slice(0, i); buf = buf.slice(i + 2)
     if (data) { if (line === ".") { data = false; s.write("250 queued\r\n") } continue }
     seen.push(line)
     if (line.startsWith("EHLO")) s.write("250-test\r\n250 AUTH LOGIN\r\n")
     else if (line === "AUTH LOGIN") s.write("334 VXNlcm5hbWU6\r\n")
     else if (seen.length === 3) s.write("334 UGFzc3dvcmQ6\r\n")
     else if (seen.length === 4) s.write("235 ok\r\n")
     else if (line.startsWith("MAIL FROM") || line.startsWith("RCPT TO")) s.write("250 ok\r\n")
     else if (line === "DATA") { data = true; s.write("354 go\r\n") }
     else if (line === "QUIT") { s.write("221 bye\r\n"); s.end() }
    }
   })
  })
  await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()))
  const port = (server.address() as any).port
  await sendSmtp({ host: "127.0.0.1", port, user: "u", pass: "p", secure: false, starttls: false, from: "Hash <a@x.in>" }, ["b@y.in"], "Hi", "text", "<p>html</p>")
  server.close()
  expect(seen).toEqual(["EHLO hash-marketplace", "AUTH LOGIN", Buffer.from("u").toString("base64"), Buffer.from("p").toString("base64"), "MAIL FROM:<a@x.in>", "RCPT TO:<b@y.in>", "DATA", "QUIT"])
 })
})
