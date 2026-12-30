import { AgreementBody, bodyProblems, buildAgreementHtml, keyTerms, normalizeValues, valueProblems } from "../agreement-engine"
import { BUILT_IN } from "../agreement-templates"
import { contractPdf, contractPdfDefinition } from "../contract-pdf"

const cloud = BUILT_IN.find(t => t.vertical === "cloud_gaming")!.body
const host = BUILT_IN.find(t => t.id === "builtin_cloud_host")!.body
const general = BUILT_IN.find(t => t.vertical === "other")!.body
const party = {
  trading_name: "Tom & Jerry's <Play>", legal_name: "T&J \"Cloud\" LLP", constitution: "LLP", pan: "ABCDE1234F", address: "1 Test Road\nMumbai",
  signatory_name: "Ravi Sample", signatory_title: "Partner", contact_email: "ravi@example.com",
}
const deal = { ...party, hash_signatory_name: "Asha", hash_signatory_title: "Director", start_date: "2027-01-10" }
const html = (body: AgreementBody, raw: any, mode: "draft" | "final" = "final") => buildAgreementHtml(body, normalizeValues(body, raw), { mode, reference: "HFG/1" })
const text = (h: string) => h.slice(h.indexOf("<body>")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")

const squash = (s: string) => s.replace(/\s+/g, "")
const visible = (h: string) => squash(h.slice(h.indexOf("<body>")).replace(/<div class="toolbar">.*?<\/div>/s, "").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"))
const nodeText = (node: any): string => typeof node === "string" ? node : Array.isArray(node) ? node.map(nodeText).join("") : node ? nodeText(node.text ?? node.columns ?? node.table?.body ?? "") : ""

describe("built-in templates", () => {
  it.each(BUILT_IN.map(t => [t.name, t.body] as const))("%s has no broken markers", (_n, body) => { expect(bodyProblems(body)).toEqual([]) })
  it("asks only for what the deal needs", () => {
    expect(valueProblems(cloud, normalizeValues(cloud, deal))).toEqual([])
    expect(valueProblems(general, normalizeValues(general, { ...party, start_date: "2027-01-10", notice_days: "15", purpose: "a", partner_provides: "b", hash_provides: "c" }))).toEqual(["Fee (₹)", "Fee covers"])
    expect(valueProblems(general, normalizeValues(general, { ...deal, notice_days: "15", purpose: "a", partner_provides: "b", hash_provides: "c", payment_model: "No payment" }))).toEqual([])
  })
  it("leaves no open item in a signed copy", () => {
    for (const other of [{}, { gst_included: "No", dispute_route: "Courts in Mumbai", hash_contact: "Asha", gst_registered: "Yes" }]) for (const body of [cloud, host]) {
      const out = html(body, { ...deal, ...other })
      expect(out).not.toMatch(/class="ph">|\{\{|not applicable/)
    }
  })
})

describe("form answers in the text", () => {
  it("formats money, dates and the end date", () => {
    const out = text(html(cloud, deal))
    expect(out).toContain("The all-in price is ₹30 for each hour played")
    expect(out).toContain("₹8 an hour for the Technology Partner and ₹22 an hour for the Host Cafe")
    expect(out).toContain("runs from 10 January 2027 to 9 January 2029")
  })
  it("swaps clauses with the answers and keeps the numbering in order", () => {
    expect(text(html(cloud, deal))).toContain("decided by one arbitrator")
    const out = text(html(cloud, { ...deal, dispute_route: "Courts in Mumbai", total_rate: "150000" }))
    expect(out).toContain("The all-in price is ₹1,50,000")
    expect(out).not.toContain("decided by one arbitrator")
    expect(text(html(host, deal))).toContain("declares that it is not registered for GST")
    expect(text(html(host, { ...deal, gst_registered: "Yes" }))).not.toContain("declares that it is not registered")
    const numbers = [...html(cloud, deal).matchAll(/class="n">(\d+)\.(\d+)</g)].map(m => [+m[1], +m[2]])
    numbers.forEach(([s, c], i) => { if (i) expect(c === numbers[i - 1][1] + 1 && s === numbers[i - 1][0] || c === 1 && s === numbers[i - 1][0] + 1).toBe(true) })
  })
  it("drops the answer of a question that is hidden again", () => {
    expect(html(general, { ...deal, payment_model: "Revenue share", share: "20", share_of: "ads", fee: "987", fee_for: "each month" })).not.toContain("987")
  })
  it("highlights what is still open in a draft", () => { expect(html(cloud, { trading_name: "AnyGame" }, "draft")).toContain('<span class="ph">[PAN]</span>') })
  it("escapes answers", () => { expect(html(cloud, { ...deal, host_cafe: "<script>alert(1)</script>" })).not.toContain("<script>") })
  it("rejects answers of the wrong kind", () => {
    expect(valueProblems(cloud, normalizeValues(cloud, { ...deal, partner_rate: "six", start_date: "2027-02-30", contact_email: "a@x.com, b@x.com" }))).toEqual([
      "Signatory email (contract and code go here) (enter one valid email)", "Start date (enter a date)", "Technology Partner’s share per hour (₹) (enter a number)",
    ])
  })
  it("leaves unfinished key terms out of the email", () => {
    expect(keyTerms(cloud, normalizeValues(cloud, {}))).toEqual(["Price: ₹30 per hour played", "Monthly minimum: none", "Uptime: 98%"])
  })
})

describe("editing the form and clauses", () => {
  const edit = (change: (b: AgreementBody) => void) => { const b = JSON.parse(JSON.stringify(cloud)); change(b); return bodyProblems(b) }
  it("explains broken edits", () => {
    expect(edit(b => { b.sections[0].clauses[0].text = "Pay {{bonus}}" })[0]).toContain("{{bonus}}, which is not on the form")
    expect(edit(b => { b.groups[0].fields.push({ key: "pan", label: "PAN again", type: "text" }) })[0]).toContain("already used by a built-in field")
    expect(edit(b => { b.groups[0].fields.push({ key: "total_rate", label: "Rate", type: "money" }) })[0]).toContain("Two fields use the code total_rate")
    expect(edit(b => { b.groups[0].fields = b.groups[0].fields.filter(f => f.key !== "start_date") }).join()).toContain("{{end_date}}")
    expect(edit(b => { b.groups[0].fields.push({ key: "constructor", label: "Odd", type: "text" }) })).toHaveLength(1)
  })
  it("a new field reaches the contract", () => {
    const b = JSON.parse(JSON.stringify(cloud)) as AgreementBody
    b.groups[0].fields.push({ key: "city", label: "City", type: "text" })
    b.sections[1].clauses.push({ text: "The launch city is {{city}}." })
    expect(bodyProblems(b)).toEqual([])
    expect(html(b, { ...deal, city: "Mumbai" })).toContain("The launch city is Mumbai.")
  })
})

describe("agreement PDF", () => {
  it.each([["draft", {}], ["final", deal]] as const)("keeps every word of the %s", (mode, values) => {
    const h = html(cloud, values, mode)
    expect(squash(nodeText(contractPdfDefinition(h, "HFG/1").content))).toBe(visible(h))
  })
  it("produces a PDF", async () => { expect((await contractPdf(html(cloud, deal), "HFG/1", cloud.title)).subarray(0, 5).toString()).toBe("%PDF-") })
})
