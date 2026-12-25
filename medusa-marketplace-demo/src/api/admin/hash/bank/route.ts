import { actor, requireHash, fail } from '../../../../lib/hash/access'
import { reviewBank } from '../../../../lib/hash/vendor-profile'
import { Modules } from '@medusajs/framework/utils'
import { z } from 'zod'
const command=z.object({vendor_id:z.string().min(1).max(200),action:z.enum(['view','verify']),revision:z.number().int().nonnegative().optional(),note:z.string().trim().min(3).max(500)})
export async function POST(req:any,res:any){
 const a=await actor(req);requireHash(a)
 const user=await req.scope.resolve(Modules.USER).retrieveUser(a.id)
 if(user.metadata?.hash_password_change_required)fail('Change your temporary password before continuing')
 const parsed=command.safeParse(req.body)
 if(!parsed.success)return res.status(400).json({message:'Provide a vendor, action and review reason'})
 const b=parsed.data
 const result=await reviewBank(a,b as Parameters<typeof reviewBank>[1])
 res.setHeader('Cache-Control','no-store');res.json(result)
}
