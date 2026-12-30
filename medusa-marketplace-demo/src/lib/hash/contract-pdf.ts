import PdfPrinter from "pdfmake"
import type { Content, ContentText, TableCell, TDocumentDefinitions } from "pdfmake/interfaces"

// Renders the contract HTML from contract-template.ts (and the signature certificate) as an A4 PDF for email attachments.
// It reads the stored HTML rather than the contract fields, so a signed contract's PDF carries exactly the frozen text.
// Pure JS with bundled fonts: the production image has no browser.

const vfs: Record<string, string> = require("pdfmake/build/vfs_fonts")
let printer: PdfPrinter | null = null
const getPrinter = () => {
  const font = (name: string) => Buffer.from(vfs[`Roboto-${name}.ttf`], "base64") as any
  return printer ||= new PdfPrinter({ Roboto: { normal: font("Regular"), bold: font("Medium"), italics: font("Italic"), bolditalics: font("MediumItalic") } })
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": "\u00a0" }
// The bundled font has no arrow glyph.
const decode = (s: string) => s.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, e => ENTITIES[e]).replace(/→/g, ">")

/** Inline HTML to text runs. Open items (class "ph") are highlighted. */
function runs(html: string): ContentText[] {
  const out: ContentText[] = []
  let open = false
  for (const part of html.replace(/\s+/g, " ").split(/(<[^>]+>)/)) {
    if (/^<span class="ph"/.test(part)) open = true
    else if (part === "</span>") open = false
    else if (/^<br/.test(part)) out.push({ text: "\n" })
    else if (/^[0-9a-f]{64}$/.test(part)) out.push({ text: part, fontSize: 7.5 }) // hashes must fit on one line
    else if (part && part[0] !== "<") out.push(open ? { text: decode(part), background: "#fff3c4", color: "#7a4b00" } : { text: decode(part) })
  }
  return out
}

function table(html: string): Content {
  const signatures = html.startsWith('<table class="sig"')
  const body = [...html.matchAll(/<tr>(.*?)<\/tr>/gs)].map(([, row]) =>
    [...row.matchAll(/<(th|td)[^>]*>(.*?)<\/\1>/gs)].map(([, tag, cell]): TableCell => ({ text: runs(cell), bold: tag === "th", fillColor: tag === "th" ? "#f3f3f3" : undefined })))
  return {
    table: { widths: signatures ? ["*", "*"] : ["38%", "*"], body, dontBreakRows: true },
    layout: { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => "#999999", vLineColor: () => "#999999", paddingLeft: () => 6, paddingRight: () => 6, paddingTop: () => 4, paddingBottom: () => 4 },
    fontSize: 9, margin: [0, 4, 0, 8], unbreakable: signatures,
  }
}

export function contractPdfDefinition(html: string, reference: string, title = "Hash Marketplace pilot agreement"): TDocumentDefinitions {
  const content: Content[] = []
  let newPage = false
  const push = (node: any) => { content.push(newPage ? { ...node, pageBreak: "before" } : node); newPage = false }
  const source = html.slice(html.indexOf("<body>") + 6).replace(/<div class="toolbar">.*?<\/div>/s, "")
  const block = /<div style="page-break-before:always"><\/div>|<h1>(?<h1>.*?)<\/h1>|<h2>(?<h2>.*?)<\/h2>|<div class="cl"><span class="n">(?<n>.*?)<\/span><p>(?<clause>.*?)<\/p><\/div>|<div class="draft(?<final> final)?">(?<status>.*?)<\/div>|<div class="meta">(?<meta>.*?)<\/div>|(?<table><table.*?<\/table>)|<p class="note">(?<note>.*?)<\/p>|<p>(?<p>.*?)<\/p>/gs
  for (const { groups: g = {} } of source.matchAll(block)) {
    if (g.h1 !== undefined) push({ text: runs(g.h1), fontSize: 15, bold: true, alignment: "center" })
    else if (g.h2 !== undefined) push({ text: runs(g.h2), fontSize: 11, bold: true, margin: [0, 8, 0, 3], headlineLevel: 1 })
    else if (g.n !== undefined) push({ columns: [{ text: decode(g.n), bold: true, width: 28 }, { text: runs(g.clause), width: "*" }], margin: [0, 0, 0, 5] })
    else if (g.status !== undefined) push({ text: runs(g.status), bold: true, fontSize: 9, alignment: "center", color: g.final ? "#05603a" : "#b42318", margin: [0, 4, 0, 8] })
    else if (g.meta !== undefined) push({ text: runs(g.meta), fontSize: 8.5, alignment: "center", margin: [0, 0, 0, 8] })
    else if (g.table !== undefined) push(table(g.table))
    else if (g.note !== undefined) push({ text: runs(g.note), fontSize: 8.5, color: "#444444", margin: [0, 8, 0, 0] })
    else if (g.p !== undefined) push({ text: runs(g.p), margin: [0, 0, 0, 6] })
    else newPage = true
  }
  return {
    info: { title, author: "Hashforgamers Private Limited", subject: reference },
    pageSize: "A4", pageMargins: [48, 52, 48, 52],
    defaultStyle: { font: "Roboto", fontSize: 10, lineHeight: 1.18, color: "#111111" },
    header: { text: "Hash For Gamers", bold: true, color: "#3b3bd6", fontSize: 9, margin: [48, 24, 48, 0] },
    footer: (page, pages) => ({ columns: [{ text: reference }, { text: `Page ${page} of ${pages}`, alignment: "right" }], fontSize: 8, color: "#667085", margin: [48, 20, 48, 0] }),
    // Never leave a heading alone at the bottom of a page, or part it from the signature table.
    pageBreakBefore: node => node.headlineLevel === 1 && node.startPosition.verticalRatio > (/EXECUTION/.test(JSON.stringify(node.text)) ? 0.8 : 0.93),
    content,
  }
}

export function contractPdf(html: string, reference: string, title?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = getPrinter().createPdfKitDocument(contractPdfDefinition(html, reference, title))
    const chunks: Buffer[] = []
    doc.on("data", (c: Buffer) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject)
    doc.end()
  })
}
