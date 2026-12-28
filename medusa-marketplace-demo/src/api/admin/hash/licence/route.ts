import { Modules } from '@medusajs/framework/utils'
import { actor, fail, own } from '../../../../lib/hash/access'
import { licenceUpload, sendLicence, uploadLicence } from '../../../../lib/hash/licences'
export async function GET(req:any,res:any){
 const a=await actor(req),vendorId=a.superAdmin?String(req.query.vendor_id||''):a.vendor_id
 if(!a.superAdmin&&a.role!=='owner')fail('Only the partner account owner can open the licence')
 own(a,vendorId);await sendLicence(res,vendorId)
}
export async function POST(req:any,res:any){
 const a=await actor(req),user=await req.scope.resolve(Modules.USER).retrieveUser(a.id)
 if(user.metadata?.hash_password_change_required)fail('Change your temporary password before continuing')
 const parsed=licenceUpload.safeParse(req.body)
 if(!parsed.success)return res.status(400).json({message:parsed.error.issues.map(i=>i.message).join('; ')})
 res.setHeader('Cache-Control','no-store');res.json({result:await uploadLicence(a,parsed.data)})
}
