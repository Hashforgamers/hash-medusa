import { randomBytes } from "crypto"
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerMinQtyRequest, minQtyItems, openMinQtyRequest, MAX_MIN_QTY } from "../../../lib/hash/min-quantity"

// Public page a partner opens from the "minimum order quantity" email. The token in the URL is the
// only credential, and it can only fill in minimums that are still missing for that one partner.
const esc = (s: any) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string))

function page(title: string, body: string, nonce = "", script = "") {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;background:#f4f5f8;color:#101828}
header{background:#0d1022;color:#fff;padding:14px 20px;font-weight:800}header span{color:#9aa9ff}
main{max-width:640px;margin:0 auto;padding:20px 16px}.card{background:#fff;border:1px solid #e4e7ec;border-radius:12px;padding:20px}
h1{font-size:20px;margin:0 0 6px}p{margin:0 0 14px;line-height:1.5;color:#475467}
.row{display:flex;gap:12px;align-items:center;padding:12px 0;border-top:1px solid #eef0f4}.row img,.row i{width:48px;height:48px;border-radius:8px;object-fit:cover;background:#eef1f6;flex:none}
.row span{flex:1;min-width:0;font-weight:600;overflow-wrap:anywhere}.row input{width:92px;font:inherit;font-size:16px;padding:10px;border:1px solid #d0d5dd;border-radius:8px;text-align:center}
.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
button{font:inherit;font-weight:700;border-radius:8px;padding:11px 18px;border:1px solid #3b3bd6;background:#fff;color:#3b3bd6;cursor:pointer}button.primary{background:#3b3bd6;color:#fff}button:disabled{opacity:.5}
.msg{margin-top:12px;padding:10px 12px;border-radius:8px;background:#fef3f2;color:#b42318}.msg[hidden]{display:none}
</style></head><body><header>Hash <span>For Gamers</span></header><main><div class="card">${body}</div></main>${script ? `<script nonce="${nonce}">${script}</script>` : ""}</body></html>`
}
function security(res: MedusaResponse, nonce: string) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("X-Robots-Tag", "noindex, nofollow")
  res.setHeader("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`)
}
const DONE = `<h1>All set, thank you</h1><p>Your minimum order quantities are saved and already apply on Hash. You can close this page.</p>`

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const nonce = randomBytes(16).toString("base64")
  security(res, nonce)
  const found = await openMinQtyRequest(req.scope, String(req.params.token))
  if (!found) return res.status(410).type("html").send(page("Link expired", `<h1>This link is no longer valid</h1><p>Links work for 14 days and a new one replaces the old one. You can also set the minimum in your Hash partner dashboard, under Products &amp; services.</p>`))
  if (!found.products.length) return res.type("html").send(page("All set", DONE))
  const rows = found.products.map((p: any) => `<label class="row">${/^https:\/\//.test(p.thumbnail) ? `<img src="${esc(p.thumbnail)}" alt="">` : "<i></i>"}<span>${esc(p.title)}</span><input type="number" inputmode="numeric" min="1" max="${MAX_MIN_QTY}" step="1" data-id="${esc(p.product_id)}" placeholder="Qty" aria-label="Minimum order quantity for ${esc(p.title)}"></label>`).join("")
  const body = `<h1>Minimum order quantity</h1><p>${esc(found.vendor_name)}, what is the smallest quantity a gaming cafe can order? Enter 1 if there is no minimum. App and website customers can still buy any quantity.</p>${rows}<div class="actions"><button class="primary" id="save" type="button">Save</button><button id="ones" type="button">No minimum for the empty ones</button></div><div class="msg" id="msg" role="alert" hidden></div>`
  const script = `
const inputs=[...document.querySelectorAll('input[data-id]')],msg=document.getElementById('msg'),save=document.getElementById('save');
const show=t=>{msg.textContent=t;msg.hidden=!t};
document.getElementById('ones').onclick=()=>inputs.forEach(i=>{if(!i.value)i.value=1});
save.onclick=async()=>{show('');const filled=inputs.filter(i=>i.value!==''||!i.validity.valid);
if(!filled.length)return show('Enter a quantity for at least one product.');
const bad=filled.find(i=>!i.checkValidity());if(bad){bad.focus();return show('Use whole numbers from 1 to ${MAX_MIN_QTY}.')}
save.disabled=true;try{const r=await fetch(location.pathname,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({items:filled.map(i=>({product_id:i.dataset.id,min_order_qty:Number(i.value)}))})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||'Something went wrong. Try again.');location.reload()}catch(e){show(e.message);save.disabled=false}};`
  res.type("html").send(page("Minimum order quantity", body, nonce, script))
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const origin = req.headers.origin
  if (origin && origin !== `https://${req.headers["x-forwarded-host"] || req.headers.host}` && origin !== `http://${req.headers.host}`) return res.status(403).json({ message: "Cross-origin request denied" })
  const parsed = minQtyItems.safeParse((req.body as any)?.items)
  if (!parsed.success) return res.status(400).json({ message: `Use whole numbers from 1 to ${MAX_MIN_QTY}.` })
  const result = await answerMinQtyRequest(String(req.params.token), parsed.data as any)
  if (!result) return res.status(410).json({ message: "This link is no longer valid. Ask Hash for a new one." })
  res.json(result)
}
