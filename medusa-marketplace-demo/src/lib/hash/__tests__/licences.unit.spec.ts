import { MAX_LICENCE_BYTES, licencePdf, licenceUpload, reviewLicence, uploadLicence } from '../licences'
import { transaction } from '../db'
import { sendPartnerEmail } from '../notifications'
jest.mock('../db',()=>({transaction:jest.fn(),audit:jest.fn(),db:jest.fn(()=>({query:async()=>({rows:[{email:'owner@example.test'}]})}))}))
jest.mock('../notifications',()=>({portalUrl:()=>'https://portal.test',sendPartnerEmail:jest.fn(async()=>({status:'sent'}))}))

const url=(bytes:Buffer,type='application/pdf')=>`data:${type};base64,${bytes.toString('base64')}`
const pdf=Buffer.from('%PDF-1.4\nqa')
const upload=(extra={})=>licenceUpload.parse({vendor_id:'v1',fssai_license:'10012345678901',fssai_expiry:'2099-12-31',filename:'licence.pdf',data_url:url(pdf),...extra})
const owner={id:'u1',role:'owner',vendor_id:'v1'},hash={id:'admin',superAdmin:true}
const saved={id:'lic_1',status:'pending',fssai_license:'10012345678901',fssai_expiry:'2099-12-31'}
let query:jest.Mock
const stored=(row:any)=>{query=jest.fn(async()=>({rowCount:1,rows:[row]}));(transaction as jest.Mock).mockImplementation((_key,run)=>run({query}))}
const wrote=(text:string)=>query.mock.calls.find(([sql])=>sql.includes(text))
beforeEach(()=>{jest.clearAllMocks();stored(saved)})

describe('FSSAI licence upload',()=>{
 test('takes PDFs up to 2 MB only',()=>{
  expect(licencePdf(url(pdf)).equals(pdf)).toBe(true)
  expect(()=>licencePdf(url(pdf,'image/png'))).toThrow('as a PDF')
  expect(()=>licencePdf(url(Buffer.from('hello')))).toThrow('not a PDF')
  const full=Buffer.concat([pdf,Buffer.alloc(MAX_LICENCE_BYTES-pdf.length)])
  expect(licencePdf(url(full))).toHaveLength(MAX_LICENCE_BYTES)
  expect(()=>licencePdf(url(Buffer.concat([full,Buffer.alloc(1)])))).toThrow('2 MB')
  expect(url(full).length).toBeLessThan(3_000_000)
 })
 test('needs 14 digits, a real date and the partner owner',async()=>{
  expect(()=>upload({fssai_license:'123'})).toThrow('14 digits');expect(()=>upload({fssai_expiry:'2099-02-31'})).toThrow()
  await expect(uploadLicence({...owner,role:'staff'},upload())).rejects.toThrow('Only the partner account owner')
  await expect(uploadLicence({...owner,vendor_id:'v2'},upload())).rejects.toThrow('Resource not found')
  await expect(uploadLicence(owner,upload({fssai_expiry:'2020-01-01'}))).rejects.toThrow('expired')
  expect(transaction).not.toHaveBeenCalled()
 })
 test('a new upload waits for review and leaves the current licence alone',async()=>{
  await uploadLicence(owner,upload())
  expect(wrote('INSERT INTO hash_vendor_licence')![0]).toContain("status='pending'");expect(wrote('UPDATE hash_vendor SET')).toBeUndefined()
 })
})
describe('FSSAI licence review',()=>{
 const review=(b:any,a:any=hash)=>reviewLicence(a,{vendor_id:'v1',id:'lic_1',decision:'approved',note:'',...b})
 test('approval puts the licence on the partner and emails the owner',async()=>{
  await review({});expect(JSON.parse(wrote('UPDATE hash_vendor SET')![1][1])).toEqual({fssai_license:saved.fssai_license,fssai_expiry:saved.fssai_expiry})
  await new Promise(setImmediate);expect((sendPartnerEmail as jest.Mock).mock.calls[0][0]).toEqual(['owner@example.test'])
 })
 test('rejection needs a reason, sends it, and changes nothing on the partner',async()=>{
  await expect(review({decision:'rejected'})).rejects.toThrow('Tell the partner')
  await review({decision:'rejected',note:'Name <b>differs</b>'});expect(wrote('UPDATE hash_vendor SET')).toBeUndefined()
  await new Promise(setImmediate);const mail=(sendPartnerEmail as jest.Mock).mock.calls[0][1];expect(mail.text).toContain('Name <b>differs</b>');expect(mail.html).toContain('Name &lt;b>differs')
 })
 test('only Hash can review, and only the file that was opened',async()=>{
  await expect(review({},owner)).rejects.toThrow('Only Hash administrators')
  await expect(review({id:'lic_old'})).rejects.toThrow('Open it again')
  stored({...saved,status:'approved'});await expect(review({})).rejects.toThrow('Open it again')
  stored({...saved,fssai_expiry:'2020-01-01'});await expect(review({})).rejects.toThrow('expired')
 })
})
