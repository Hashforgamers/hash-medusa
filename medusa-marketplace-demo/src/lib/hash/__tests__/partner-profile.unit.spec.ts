import { profileCommand, saveOwnBank, saveOwnProfile, vendorBankCommand } from '../vendor-profile'
import { audit, db, transaction } from '../db'
import { sendPartnerEmail } from '../notifications'
jest.mock('../db',()=>({transaction:jest.fn(),audit:jest.fn(),db:jest.fn()}))
jest.mock('../notifications',()=>({portalUrl:()=>'https://portal.test',sendPartnerEmail:jest.fn(async()=>({status:'sent'}))}))

const owner={id:'u1',email:'owner@example.test',role:'owner',vendor_id:'v1',superAdmin:false}
const bank={account_holder:'QA Traders',bank_name:'QA Bank',account_number:'000012345678',account_number_confirmation:'000012345678',account_type:'current',country_code:'in',currency_code:'inr',ifsc:'TEST0123456'}
const bankCommand=()=>vendorBankCommand.parse({action:'vendor_bank',current_password:'secret',bank_details:bank})
const profile=(business_details:any)=>profileCommand.parse({action:'vendor_profile',business_details})
const auth=(success:boolean)=>({resolve:()=>({authenticate:jest.fn(async()=>({success}))})})
let query:jest.Mock

beforeEach(()=>{
 jest.clearAllMocks()
 query=jest.fn(async()=>({rowCount:1,rows:[{business_details:{city:'Pune',legacy_note:'keep'}}]}))
 ;(transaction as jest.Mock).mockImplementation((_key,run)=>run({query}))
 ;(db as jest.Mock).mockReturnValue({query:jest.fn(async()=>({rows:[{email:owner.email},{email:'second@example.test'}]}))})
})

describe('partner business profile',()=>{
 test.each([{...owner,role:'staff'},{...owner,superAdmin:true},{...owner,vendor_id:undefined}])('only the partner owner can save',async a=>{
  await expect(saveOwnProfile(a,profile({}))).rejects.toThrow('Only the partner account owner')
  await expect(saveOwnBank(auth(true),a,bankCommand())).rejects.toThrow('Only the partner account owner')
  expect(transaction).not.toHaveBeenCalled()
 })
 test('saves to the signed-in partner, keeps unknown fields and audits what changed',async()=>{
  await saveOwnProfile(owner,profile({city:'Mumbai',phone:'9876543210'}))
  const [sql,values]=query.mock.calls[1]
  expect(sql).toContain('SET business_details=$2 WHERE id=$1');expect(values[0]).toBe('v1')
  expect(JSON.parse(values[1])).toMatchObject({city:'Mumbai',phone:'9876543210',legacy_note:'keep'})
  expect((audit as jest.Mock).mock.calls[0][4].changes).toMatchObject({city:{from:'Pune',to:'Mumbai'},phone:{from:'',to:'9876543210'}})
 })
 test('a wrong password leaves the bank account alone',async()=>{
  await expect(saveOwnBank(auth(false),owner,bankCommand())).rejects.toThrow('Current password is incorrect')
  expect(transaction).not.toHaveBeenCalled();expect(sendPartnerEmail).not.toHaveBeenCalled()
 })
 test('a new account loses verification, stops automatic payouts and tells every owner',async()=>{
  await saveOwnBank(auth(true),owner,bankCommand());await new Promise(setImmediate)
  const [sql,values]=query.mock.calls[0]
  for(const part of ['auto_payout=false','bank_verified_at=NULL','bank_verified_by=NULL','bank_revision=bank_revision+1'])expect(sql).toContain(part)
  expect(values[0]).toBe('v1');expect(JSON.parse(values[1])).not.toHaveProperty('account_number_confirmation')
  expect(JSON.stringify((audit as jest.Mock).mock.calls)).not.toContain('000012345678')
  const [to,mail]=(sendPartnerEmail as jest.Mock).mock.calls[0]
  expect(to).toEqual([owner.email,'second@example.test']);expect(mail.text).toContain('5678');expect(mail.text).not.toContain('000012345678')
 })
 test('a mail failure does not undo the saved account',async()=>{
  const log=jest.spyOn(console,'error').mockImplementation(()=>{});(sendPartnerEmail as jest.Mock).mockRejectedValueOnce(new Error('smtp down'))
  await expect(saveOwnBank(auth(true),owner,bankCommand())).resolves.toEqual({ok:true});await new Promise(setImmediate);log.mockRestore()
 })
})
