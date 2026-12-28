import { normalizeState } from './geography'
import { fssaiStatus, validDate } from './drinks'
import { z } from "zod"
import { Modules } from "@medusajs/framework/utils"
import { audit, db, transaction } from "./db"
import { fail, requireHash } from "./access"
import { portalUrl, sendPartnerEmail } from "./notifications"
const text = (max=200) => z.string().trim().max(max).default("")
export const businessSchema = z.object({
 legal_name:text(),contact_name:text(),phone:text(40),support_email:z.union([z.string().email(),z.literal("")]).default(""),
 tax_id:text(80),registration_id:text(80),
 // Food and drink partners only. Both are needed before a drink listing can be approved.
 fssai_license:z.string().trim().regex(/^\d{14}$/,'The FSSAI licence number has 14 digits').or(z.literal('')).default(''),fssai_expiry:z.string().refine(validDate,'Enter the FSSAI expiry date').or(z.literal('')).default(''),
 address_line1:text(),address_line2:text(),city:text(100),state:text(100),postal_code:text(30),country_code:z.string().regex(/^[a-z]{2}$/).default("in"),
}).transform((b,ctx)=>{try{return {...b,state:b.state?normalizeState(b.country_code,b.state):''}}catch(e){ctx.addIssue({code:'custom',path:['state'],message:e.message});return z.NEVER}})
export const bankSchema = z.object({
 account_holder:z.string().trim().min(2).max(150),bank_name:z.string().trim().min(2).max(150),branch:text(150),
 account_number:z.string().trim().regex(/^[A-Za-z0-9]{4,34}$/),account_number_confirmation:z.string(),
 account_type:z.enum(["current","savings","business"]),country_code:z.string().regex(/^[a-z]{2}$/),
 currency_code:z.string().regex(/^[a-z]{3}$/),ifsc:text(11),swift:text(11),iban:text(34),routing_number:text(30),
 beneficiary_address:text(500),payout_email:z.union([z.string().email(),z.literal("")]).default(""),
}).superRefine((b,ctx)=>{
 if(b.account_number!==b.account_number_confirmation)ctx.addIssue({code:"custom",path:["account_number_confirmation"],message:"Account numbers must match"})
 if(b.country_code==='in'&&!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.ifsc))ctx.addIssue({code:"custom",path:["ifsc"],message:"Enter a valid 11-character IFSC"})
 if(b.country_code!=='in'&&!b.swift&&!b.iban&&!b.routing_number)ctx.addIssue({code:"custom",path:["swift"],message:"Provide SWIFT, IBAN or routing number for international payouts"})
 if(b.swift&&!/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(b.swift))ctx.addIssue({code:"custom",path:["swift"],message:"Invalid SWIFT/BIC"})
 if(b.iban&&!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(b.iban))ctx.addIssue({code:"custom",path:["iban"],message:"Invalid IBAN format"})
})
export function storedBank(bank:any){const {account_number_confirmation,...stored}=bank;return stored}
export function publicVendor(v:any,a:any){
 const {bank_details,business_details,payout_details,licence,...rest}=v
 // Staff write drink listings, so they see whether the licence is valid, and nothing else from the profile.
 rest.fssai_status=fssaiStatus(business_details);rest.licence_status=licence?.status||null
 if(!a.superAdmin&&a.role!=='owner')return rest
 const bank=bank_details||{}
 return {...rest,licence:licence||null,business_details:business_details||{},payout_details:payout_details||'',bank_summary:bank.account_number?{
 account_holder:bank.account_holder,bank_name:bank.bank_name,account_last4:bank.account_number.slice(-4),currency_code:bank.currency_code,country_code:bank.country_code,ifsc:bank.ifsc||'',account_type:bank.account_type,
 }:null}
}
/** Shows a partner's full bank account, or marks it as checked. Both are written to the audit log with the reason. */
export async function reviewBank(a:any,b:{vendor_id:string,action:'view'|'verify',revision?:number,note:string}){
 requireHash(a)
 return transaction(`vendor:${b.vendor_id}`,async c=>{
  const {rows:[v]}=await c.query('SELECT bank_details,bank_revision FROM hash_vendor WHERE id=$1',[b.vendor_id])
  if(!v?.bank_details?.account_number)fail('Partner bank details are incomplete')
  if(b.action==='verify'&&b.revision!==v.bank_revision)fail('Bank details changed; review the current account again')
  if(b.action==='verify')await c.query('UPDATE hash_vendor SET bank_verified_at=now(),bank_verified_by=$2 WHERE id=$1',[b.vendor_id,a.id])
  await audit(c,a.id,b.action==='view'?'bank_details_viewed':'bank_details_verified',b.vendor_id,{note:b.note})
  return b.action==='view'?{bank_details:v.bank_details,revision:v.bank_revision}:{ok:true}
 })
}
/** What a partner owner can change about their own business. The trading name, commission and status stay with Hash. */
export const profileCommand = z.object({action:z.literal('vendor_profile'),business_details:businessSchema})
export const vendorBankCommand = z.object({action:z.literal('vendor_bank'),current_password:z.string().min(1).max(200),bank_details:bankSchema})
function requireOwner(a:any){if(a.superAdmin||a.role!=='owner'||!a.vendor_id)fail('Only the partner account owner can change the business profile')}
export async function saveOwnProfile(a:any,b:z.infer<typeof profileCommand>){
 requireOwner(a)
 return transaction(`vendor:${a.vendor_id}`,async c=>{
  const {rows:[v]}=await c.query('SELECT business_details FROM hash_vendor WHERE id=$1 FOR UPDATE',[a.vendor_id])
  if(!v)fail('Partner not found')
  const before=v.business_details||{}
  // The FSSAI licence changes only through a reviewed upload (licences.ts).
  const {fssai_license,fssai_expiry,...after}:any=b.business_details
  const changes=Object.fromEntries(Object.keys(after).filter(k=>(before[k]||'')!==after[k]).map(k=>[k,{from:before[k]||'',to:after[k]}]))
  await c.query('UPDATE hash_vendor SET business_details=$2 WHERE id=$1',[a.vendor_id,JSON.stringify({...before,...after})])
  await audit(c,a.id,'vendor_profile_updated',a.vendor_id,{changes})
  return {ok:true}
 })
}
/** Saves a partner's own payout account. Hash has to verify it again before any payout, and every owner is told by email. */
export async function saveOwnBank(container:any,a:any,b:z.infer<typeof vendorBankCommand>){
 requireOwner(a)
 // An open session alone must not be enough to redirect payouts.
 const verified=await container.resolve(Modules.AUTH).authenticate('emailpass',{body:{email:a.email,password:b.current_password}})
 if(!verified.success)fail('Current password is incorrect')
 const bank=storedBank(b.bank_details),last4=bank.account_number.slice(-4)
 await transaction(`vendor:${a.vendor_id}`,async c=>{
  const {rowCount}=await c.query('UPDATE hash_vendor SET bank_details=$2,auto_payout=false,bank_verified_at=NULL,bank_verified_by=NULL,bank_revision=bank_revision+1 WHERE id=$1',[a.vendor_id,JSON.stringify(bank)])
  if(!rowCount)fail('Partner not found')
  await audit(c,a.id,'bank_details_updated',a.vendor_id,{by:'partner',account_last4:last4})
 })
 // The account is already saved, so a mail problem must not fail or delay the request.
 void tellOwners(a.vendor_id,last4).catch(e=>console.error('Bank change email failed',e?.message||e))
 return {ok:true}
}
async function tellOwners(vendorId:string,last4:string){
 const {rows}=await db().query(`SELECT u.email FROM hash_member m JOIN "user" u ON u.id=m.user_id WHERE m.vendor_id=$1 AND m.role='owner' AND u.deleted_at IS NULL`,[vendorId])
 if(!rows.length)return
 const text=`The bank account for your Hash payouts was changed to the account ending ${last4}. Payouts start again after Hash verifies it.\n\nIf you did not make this change, change your password at ${portalUrl()}/ and contact Hash straight away.\n`
 const result=await sendPartnerEmail(rows.map((r:any)=>r.email),{subject:'Your Hash payout bank account was changed',text,html:text.trim().split('\n\n').map(p=>`<p>${p}</p>`).join('')})
 if(result.status!=='sent')console.warn('Bank change email not sent:',result.error)
}
