import { randomUUID } from 'crypto'
import { z } from 'zod'
import { MedusaError } from '@medusajs/framework/utils'
import { audit, db, transaction } from './db'
import { fail, own } from './access'
import { shelfLifeDays, validDate } from './drinks'
import { portalUrl, sendPartnerEmail } from './notifications'

// Partners upload their FSSAI licence as a PDF. Hash reviews it, like cafe documents. The licence only counts for
// listings once it is approved: approval copies the number and expiry date into the partner's business details, so
// a renewal under review never takes away the licence that is still valid.
export const MAX_LICENCE_BYTES = 2 * 1024 * 1024
export const licenceUpload = z.object({
 vendor_id: z.string().min(1).max(200),
 fssai_license: z.string().trim().regex(/^\d{14}$/, 'The FSSAI licence number has 14 digits'),
 fssai_expiry: z.string().refine(validDate, 'Enter the date the licence is valid until'),
 filename: z.string().trim().min(1).max(200),
 data_url: z.string().max(3_000_000, 'The PDF must be 2 MB or smaller'),
})
/** The newest upload, without the file itself. `v` is hash_vendor. */
export const LICENCE_COLUMN = `(SELECT jsonb_build_object('id',l.id,'fssai_license',l.fssai_license,'fssai_expiry',l.fssai_expiry,'filename',l.filename,'status',l.status,'note',l.note,'uploaded_at',l.uploaded_at,'reviewed_at',l.reviewed_at,'reviewed_by',l.reviewed_by) FROM hash_vendor_licence l WHERE l.vendor_id=v.id)`

const invalid = (message: string): never => fail(message, MedusaError.Types.INVALID_DATA)
export function licencePdf(dataUrl: string) {
 const match = /^data:application\/pdf;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)
 if (!match) return invalid('Upload the licence as a PDF')
 const bytes = Buffer.from(match[1], 'base64')
 if (!bytes.subarray(0, 1024).includes('%PDF-')) return invalid('This file is not a PDF')
 if (bytes.length > MAX_LICENCE_BYTES) return invalid('The PDF must be 2 MB or smaller')
 return bytes
}
export async function uploadLicence(a: any, b: z.infer<typeof licenceUpload>) {
 own(a, b.vendor_id)
 if (!a.superAdmin && a.role !== 'owner') fail('Only the partner account owner can upload the licence')
 const bytes = licencePdf(b.data_url)
 if (shelfLifeDays(b.fssai_expiry) < 0) invalid('This licence has expired. Upload the renewed one')
 return transaction(`vendor:${b.vendor_id}`, async c => {
  if (!(await c.query('SELECT 1 FROM hash_vendor WHERE id=$1', [b.vendor_id])).rowCount) fail('Partner not found')
  await c.query(`INSERT INTO hash_vendor_licence(vendor_id,id,fssai_license,fssai_expiry,filename,document,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7)
   ON CONFLICT(vendor_id) DO UPDATE SET id=excluded.id,fssai_license=excluded.fssai_license,fssai_expiry=excluded.fssai_expiry,filename=excluded.filename,document=excluded.document,uploaded_by=excluded.uploaded_by,uploaded_at=now(),status='pending',note='',reviewed_by=NULL,reviewed_at=NULL`,
   [b.vendor_id, `lic_${randomUUID()}`, b.fssai_license, b.fssai_expiry, b.filename, bytes, a.id])
  await audit(c, a.id, 'fssai_licence_uploaded', b.vendor_id, { fssai_license: b.fssai_license, fssai_expiry: b.fssai_expiry })
  return { ok: true }
 })
}
export async function sendLicence(res: any, vendorId: string) {
 const { rows: [l] } = await db().query('SELECT document FROM hash_vendor_licence WHERE vendor_id=$1', [vendorId])
 if (!l) fail('No licence has been uploaded', MedusaError.Types.NOT_FOUND)
 res.setHeader('Content-Type', 'application/pdf')
 res.setHeader('Content-Disposition', 'inline; filename="fssai-licence.pdf"')
 res.setHeader('X-Content-Type-Options', 'nosniff')
 res.setHeader('Cache-Control', 'no-store')
 res.send(l.document)
}
/** `id` is the upload the reviewer opened, so a file replaced meanwhile is never approved unseen. */
export async function reviewLicence(a: any, b: { vendor_id: string, id: string, decision: 'approved' | 'rejected', note: string }) {
 if (!a.superAdmin) fail('Only Hash administrators can perform this action')
 if (b.decision === 'rejected' && b.note.length < 5) invalid('Tell the partner what is wrong with the licence')
 await transaction(`vendor:${b.vendor_id}`, async c => {
  const { rows: [l] } = await c.query('SELECT id,status,fssai_license,fssai_expiry FROM hash_vendor_licence WHERE vendor_id=$1 FOR UPDATE', [b.vendor_id])
  if (!l) fail('No licence has been uploaded', MedusaError.Types.NOT_FOUND)
  if (l.id !== b.id || l.status !== 'pending') fail('This licence changed or was already reviewed. Open it again')
  if (b.decision === 'approved') {
   if (shelfLifeDays(l.fssai_expiry) < 0) fail('This licence has expired. Ask the partner for the renewed one')
   await c.query('UPDATE hash_vendor SET business_details=business_details||$2::jsonb WHERE id=$1', [b.vendor_id, JSON.stringify({ fssai_license: l.fssai_license, fssai_expiry: l.fssai_expiry })])
  }
  await c.query('UPDATE hash_vendor_licence SET status=$2,note=$3,reviewed_by=$4,reviewed_at=now() WHERE vendor_id=$1', [b.vendor_id, b.decision, b.note, a.id])
  await audit(c, a.id, `fssai_licence_${b.decision}`, b.vendor_id, { fssai_license: l.fssai_license, fssai_expiry: l.fssai_expiry, note: b.note })
 })
 // The review is saved, so a mail problem must not fail or delay it.
 void tellOwners(b).catch(e => console.error('Licence review email failed', e?.message || e))
 return { ok: true }
}
async function tellOwners(b: { vendor_id: string, decision: string, note: string }) {
 const { rows } = await db().query(`SELECT u.email FROM hash_member m JOIN "user" u ON u.id=m.user_id WHERE m.vendor_id=$1 AND m.role='owner' AND u.deleted_at IS NULL`, [b.vendor_id])
 if (!rows.length) return
 const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
 const lines = b.decision === 'approved'
  ? ['Hash approved your FSSAI licence. Your food and drink listings can now be approved.']
  : ['Hash could not approve your FSSAI licence.', `Reason: ${b.note}`, `Upload a new PDF in Business profile: ${portalUrl()}/`]
 const result = await sendPartnerEmail(rows.map((r: any) => r.email), { subject: b.decision === 'approved' ? 'Your FSSAI licence is approved' : 'Please upload your FSSAI licence again', text: lines.join('\n\n') + '\n', html: lines.map(l => `<p>${esc(l)}</p>`).join('') })
 if (result.status !== 'sent') console.warn('Licence review email not sent:', result.error)
}
