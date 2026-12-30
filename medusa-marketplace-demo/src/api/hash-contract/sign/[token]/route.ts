import { randomBytes } from "crypto"
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { clientIp, handle } from "../../../../lib/hash/internal-auth"
import { agreementName, contractForToken, documentHtml, partnerOf, partnerSign, sendOtp } from "../../../../lib/hash/contracts"

// Public partner signing page. The token in the URL is the only credential; signing also needs an email OTP.
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string))

function security(res: MedusaResponse, nonce?: string) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("X-Robots-Tag", "noindex, nofollow")
  res.setHeader("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; frame-ancestors 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'${nonce ? `; script-src 'nonce-${nonce}'` : ""}`)
}

function page(title: string, body: string, nonce?: string, script = "") {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;background:#f4f5f8;color:#101828}
header{background:#0d1022;color:#fff;padding:14px 20px;font-weight:800;letter-spacing:.3px}header span{color:#9aa9ff}
main{max-width:980px;margin:0 auto;padding:20px}
.card{background:#fff;border:1px solid #e4e7ec;border-radius:12px;padding:20px;margin-bottom:16px}
h1{font-size:20px;margin:0 0 6px}p{margin:0 0 10px;line-height:1.5;color:#344054}
iframe{width:100%;height:70vh;border:1px solid #e4e7ec;border-radius:8px;background:#fff}
label{display:grid;gap:6px;font-size:13px;font-weight:600;color:#344054}
input[type=text]{font:inherit;padding:10px 12px;border:1px solid #d0d5dd;border-radius:8px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:12px 0}
.check{display:flex;gap:10px;align-items:flex-start;font-weight:400}
button{font:inherit;font-weight:700;border-radius:8px;padding:11px 18px;border:1px solid #3b3bd6;background:#fff;color:#3b3bd6;cursor:pointer}
button.primary{background:#3b3bd6;color:#fff}button:disabled{opacity:.5;cursor:not-allowed}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.msg{padding:10px 12px;border-radius:8px;margin-top:12px;display:none}.msg.ok{display:block;background:#ecfdf3;color:#05603a}.msg.bad{display:block;background:#fef3f2;color:#b42318}
.meta{font-size:13px;color:#667085}
</style></head><body><header>Hash <span>For Gamers</span> · Agreement signing</header><main>${body}</main>${script ? `<script nonce="${nonce}">${script}</script>` : ""}</body></html>`
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const token = String(req.params.token)
  const found = await contractForToken(token)
  if (!found || found.expired) { security(res); return res.status(410).type("html").send(page("Link expired", `<div class="card"><h1>This link is no longer valid</h1><p>Signing links expire after 14 days, and a new link replaces the old one. Ask your Hash contact to send a fresh link.</p></div>`)) }
  const row = found.row
  if (req.query.view === "document") {
    const doc = await documentHtml(row.id, "final")
    security(res, randomBytes(12).toString("base64"))
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'self'")
    return res.type("html").send(doc.html)
  }
  const d = partnerOf(row)
  const nonce = randomBytes(16).toString("base64")
  security(res, nonce)
  if (row.status === "signed") {
    return res.type("html").send(page("Agreement signed", `<div class="card"><h1>Agreement signed</h1><p>Signed for ${esc(d.trading_name)} by ${esc(row.partner_signature?.name)} on ${esc(new Date(row.partner_signature?.at).toUTCString())}. Signed for Hash by ${esc(row.hash_signature?.name)}.</p><p class="meta">Reference ${esc(row.reference)} · SHA-256 ${esc(row.final_sha256)}</p><div class="row"><a href="?view=document" target="_blank" rel="noopener"><button class="primary">Open signed copy (print or save as PDF)</button></a></div></div><iframe src="?view=document" title="Signed agreement"></iframe>`))
  }
  const masked = d.contact_email.replace(/^(.)(.*)(@.*)$/, (_m: string, a: string, b: string, c: string) => `${a}${"*".repeat(Math.min(6, b.length))}${c}`)
  const body = `<div class="card"><h1>${esc(agreementName(row))}</h1>
<p>For <b>${esc(d.trading_name)}</b> (${esc(d.legal_name)}). Signed for Hashforgamers Private Limited by <b>${esc(row.hash_signature?.name)}</b>${row.hash_signature?.title ? `, ${esc(row.hash_signature.title)}` : ""}.</p>
<p class="meta">Reference ${esc(row.reference)} · Link valid until ${esc(new Date(row.sign_expires_at).toUTCString())}</p></div>
<iframe src="?view=document" title="Agreement"></iframe>
<div class="card"><h1>Sign electronically</h1>
<p>Read the agreement above. To confirm it's you, we'll email a 6-digit code to <b>${esc(masked)}</b>.</p>
<div class="row"><button id="otp" type="button">Email me a code</button><span id="otpMsg" class="meta"></span></div>
<div class="grid"><label>Full name<input type="text" id="name" autocomplete="name" value="${esc(d.signatory_name)}"></label><label>Designation<input type="text" id="title" value="${esc(d.signatory_title)}"></label><label>6-digit code<input type="text" id="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label></div>
<label class="check"><input type="checkbox" id="consent"> I have read this agreement, I am authorised to sign it for ${esc(d.legal_name || d.trading_name)}, and I agree to sign it electronically. My name, email, IP address and the time will be recorded with my signature.</label>
<div class="row" style="margin-top:14px"><button class="primary" id="sign" type="button">Sign agreement</button></div>
<div id="msg" class="msg"></div></div>`
  const script = `
const $=id=>document.getElementById(id);
const post=async(payload)=>{const r=await fetch(location.pathname,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||'Something went wrong. Try again.');return d};
const show=(t,ok)=>{const m=$('msg');m.textContent=t;m.className='msg '+(ok?'ok':'bad')};
$('otp').onclick=async()=>{$('otp').disabled=true;try{const d=await post({action:'otp'});$('otpMsg').textContent='Code sent to '+d.sent_to+'. It expires in 10 minutes.'}catch(e){$('otpMsg').textContent=e.message}finally{setTimeout(()=>$('otp').disabled=false,60000)}};
$('sign').onclick=async()=>{if(!$('consent').checked)return show('Tick the box to confirm you agree to sign electronically.');if(!/^\\d{6}$/.test($('code').value.trim()))return show('Enter the 6-digit code from your email.');$('sign').disabled=true;try{await post({action:'sign',name:$('name').value,title:$('title').value,code:$('code').value,consent:true});show('Signed. A signed copy is on its way to your email.',true);setTimeout(()=>location.reload(),1500)}catch(e){show(e.message);$('sign').disabled=false}};`
  res.type("html").send(page("Sign agreement", body, nonce, script))
}

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("otp") }),
  z.object({ action: z.literal("sign"), name: z.string().max(150), title: z.string().max(150).default(""), code: z.string().max(10), consent: z.boolean() }),
])

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const origin = req.headers.origin
  if (origin && origin !== `https://${req.headers["x-forwarded-host"] || req.headers.host}` && origin !== `http://${req.headers.host}`) return res.status(403).json({ message: "Cross-origin request denied" })
  const parsed = body.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: "Invalid request" })
  const b: any = parsed.data, token = String(req.params.token)
  await handle(res, async () => {
    if (b.action === "otp") return void res.json(await sendOtp(token, clientIp(req)))
    await partnerSign(token, b, { ip: clientIp(req), ua: String(req.headers["user-agent"] || "") }, req.scope)
    res.json({ ok: true })
  })
}
