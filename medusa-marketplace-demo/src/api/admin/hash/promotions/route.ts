import { Modules } from '@medusajs/framework/utils'
import { actor, fail } from '../../../../lib/hash/access'
import { listPromotions, promotionCommand, runPromotion } from '../../../../lib/hash/promotion-store'
export async function GET(req:any,res:any){
 const a=await actor(req)
 res.setHeader('Cache-Control','no-store');res.json(await listPromotions(req.scope,a,req.query))
}
export async function POST(req:any,res:any){
 const a=await actor(req)
 const user=await req.scope.resolve(Modules.USER).retrieveUser(a.id)
 if(user.metadata?.hash_password_change_required)fail('Change your temporary password before continuing')
 const parsed=promotionCommand.safeParse(req.body)
 if(!parsed.success)return res.status(400).json({message:parsed.error.issues.map(x=>`${x.path.join('.')}: ${x.message}`).join('; ')})
 res.json({result:await runPromotion(req.scope,a,parsed.data)})
}
