// Super-admin console API against the local fixtures. Run hash-smoke.cjs and hash-checkout-smoke.cjs first.
const fs=require('fs'),assert=require('node:assert/strict'),{Pool}=require('pg');
const base=process.env.HASH_TEST_URL||'http://localhost:9000',key=process.env.HASH_INTERNAL_API_KEY,url=process.env.DATABASE_URL;
if(![base,url].every(u=>['localhost','127.0.0.1'].includes(new URL(u).hostname)))throw new Error('Use the local fixture database only');
const f=JSON.parse(fs.readFileSync('.local/hash-test-fixture.json')),db=new Pool({connectionString:url});
async function req(path,body,expected=200,headers={}){const r=await fetch(base+'/hash-internal/'+path,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-hash-internal-key':key,'x-hash-admin-actor':'qa@example.test',...headers},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json().catch(()=>({}));assert.equal(r.status,expected,`${path} ${JSON.stringify(body)}: ${JSON.stringify(d)}`);return d}
(async()=>{
 await req('orders',null,401,{'x-hash-internal-key':'wrong'});
 const all=await req('orders?limit=100');assert(all.orders.length);
 assert.equal(Object.values(all.stages).reduce((a,b)=>a+b),all.count);
 for(const [stage,n] of Object.entries(all.stages)){const d=await req('orders?limit=100&stage='+stage);assert.equal(d.count,n);assert(d.orders.every(o=>o.stage===stage))}
 await req('orders?stage=nope',null,400);
 // The two order fixtures the checkout smoke leaves behind, moved back to an open, paid order.
 const o=all.orders[0];
 assert.equal((await req('orders?q='+encodeURIComponent('#'+o.display_id))).orders[0].order_id,o.order_id);
 assert((await req('orders?q=qa%20customer')).count);assert.equal((await req('orders?q=100%25')).count,0);
 await req('orders?order_id=missing',null,404);
 await db.query("UPDATE hash_order SET completed_at=NULL,cancellation_request=NULL,delivery_status='placed' WHERE order_id=$1",[o.order_id]);
 await db.query('DELETE FROM hash_settlement WHERE order_id=$1',[o.order_id]);
 let d=await req('orders?order_id='+o.order_id);
 assert.equal(d.record.stage,'to_ship');assert.equal(d.stale,false);assert(d.order.items.length&&d.accounts.settlements.length&&d.tracking.timeline.length);
 await req('orders',{action:'update_delivery',order_id:o.order_id,revision:d.tracking.revision,status:'preparing'});
 await req('orders',{action:'update_delivery',order_id:o.order_id,revision:d.tracking.revision,status:'preparing'},400);
 // Payout: refused before the due date, recorded once after it.
 const s=d.accounts.settlements[0];
 await req('orders',{action:'record_payout',settlement_id:s.id,reference:'QA-UTR-'+Date.now()},400);
 await req('orders',{action:'payout_failed',settlement_id:s.id,reason:'Bank returned it'});
 assert.equal((await req('orders?order_id='+o.order_id)).accounts.settlements[0].failure_reason,'Bank returned it');
 await db.query("UPDATE hash_settlement SET due_at=now()-interval '1 day' WHERE id=$1",[s.id]);
 assert((await req('orders?view=todo')).payouts_ready.amount_minor>=0);
 const ref='QA-UTR-'+Date.now();await req('orders',{action:'record_payout',settlement_id:s.id,reference:ref});
 await req('orders',{action:'record_payout',settlement_id:s.id,reference:ref+'X'},400);
 await req('orders',{action:'payout_failed',settlement_id:s.id,reason:'Too late'},400);
 // Cancellation: request, stop the courier, approve, then record the refund once.
 await req('orders',{action:'complete_cancellation',order_id:o.order_id,note:'Customer changed mind',goods_safe:true,confirmed:true},400);
 await req('orders',{action:'request_cancellation',order_id:o.order_id,reason:'Customer called support'});
 assert.equal((await req('orders?order_id='+o.order_id)).record.stage,'cancellation');
 await req('orders',{action:'cancel_courier',order_id:o.order_id,confirmed:true});
 await req('orders',{action:'complete_cancellation',order_id:o.order_id,note:'Customer changed mind',goods_safe:true,confirmed:true});
 d=await req('orders?order_id='+o.order_id);assert.equal(d.record.stage,'refund_due');
 const due=d.record.captured_paise-d.record.refunded_paise;
 await req('orders',{action:'record_manual_refund',order_id:o.order_id,amount_minor:due-1,reference:'RFND-1234',confirmed:true},400);
 await req('orders',{action:'record_manual_refund',order_id:o.order_id,amount_minor:due,reference:'RFND-1234',confirmed:true});
 d=await req('orders?order_id='+o.order_id);assert.equal(d.record.stage,'canceled');assert(d.accounts.order.recovery_minor>0);
 // Partners: terms, bank view and verify, suspend.
 const partner=async()=>(await req('partners')).partners.find(p=>p.id===f.v1.vendor_id);
 const before=await partner();assert.equal(before.effective_commission_bps,before.commission_bps);assert(!('commercial_terms' in before));
 await req('partners',{action:'set_terms',vendor_id:before.id,commission_bps:750,payment_mode:'hash_collects'});
 assert.equal((await partner()).commission_bps,750);
 await req('partners',{action:'set_terms',vendor_id:'nope',commission_bps:750,payment_mode:'hash_collects'},404);
 await req('partners',{action:'set_terms',vendor_id:before.id,commission_bps:before.commission_bps,payment_mode:before.payment_mode});
 await req('partners',{action:'view_bank',vendor_id:before.id},400);
 const {result:bank}=await req('partners',{action:'view_bank',vendor_id:before.id,note:'QA check'});assert(bank.bank_details.account_number);
 await req('partners',{action:'verify_bank',vendor_id:before.id,revision:bank.revision+1,note:'QA check'},400);
 await req('partners',{action:'verify_bank',vendor_id:before.id,revision:bank.revision,note:'QA check'});
 await req('partners',{action:'set_status',vendor_id:before.id,status:'suspended'});assert.equal((await partner()).status,'suspended');
 await req('partners',{action:'set_status',vendor_id:before.id,status:'active'});
 const {rows}=await db.query("SELECT DISTINCT action FROM hash_audit WHERE actor='super-admin-console:qa@example.test'");
 for(const a of ['manual_payout_recorded','payout_failed','manual_customer_refund_recorded','bank_details_viewed','bank_details_verified','vendor_settings_updated'])assert(rows.some(r=>r.action===a),a);
 console.log('PASS console orders: stages, search, delivery, payouts, cancellation and refund, partner terms and bank checks, audit log.');
 await db.end();
})().catch(e=>{console.error(e.message);process.exit(1)});
