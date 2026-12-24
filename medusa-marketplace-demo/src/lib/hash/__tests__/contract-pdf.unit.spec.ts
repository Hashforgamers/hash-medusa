import { blankContract, buildContractHtml } from "../contract-template"
import { contractPdf, contractPdfDefinition } from "../contract-pdf"

const squash = (s: string) => s.replace(/→/g, ">").replace(/\s+/g, "")
const visible = (html: string) => squash(html.slice(html.indexOf("<body>")).replace(/<div class="toolbar">.*?<\/div>/s, "").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"))
const texts = (node: any): string => typeof node === "string" ? node : Array.isArray(node) ? node.map(texts).join("") : node ? texts(node.text ?? node.columns ?? node.table?.body ?? "") : ""

const filled = { ...blankContract(), trading_name: "Tom & Jerry's <Snacks>", legal_name: "T&J \"Foods\" LLP", address: "1 Test Road\nMumbai", pan: "ABCDE1234F", signatory_name: "Ravi", start_date: "2027-01-10" }

describe("contract PDF", () => {
  it.each([["blank draft", blankContract(), "draft"], ["filled draft", filled, "draft"], ["final", filled, "final"]] as const)("keeps every word of the %s", (_name, input, mode) => {
    const html = buildContractHtml(input, { mode, reference: "HFG/1" })
    expect(squash(texts(contractPdfDefinition(html, "HFG/1").content))).toBe(visible(html))
  })
  it("produces a PDF", async () => {
    expect((await contractPdf(buildContractHtml(filled), "HFG/1")).subarray(0, 5).toString()).toBe("%PDF-")
  })
})
