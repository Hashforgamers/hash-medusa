import { join } from 'path'
// pdf.js for the portal, which shrinks large PDFs in the browser. The portal may be hosted on another origin (Vercel).
const files=['pdf.min.mjs','pdf.worker.min.mjs']
export async function GET(req:any,res:any){
 if(!files.includes(req.params.file))return res.status(404).json({message:'Not found'})
 res.setHeader('Access-Control-Allow-Origin','*')
 res.setHeader('Cross-Origin-Resource-Policy','cross-origin')
 res.setHeader('Cache-Control','public, max-age=86400')
 res.type('text/javascript').sendFile(join(require.resolve('pdfjs-dist/package.json'),'..','legacy','build',req.params.file))
}
