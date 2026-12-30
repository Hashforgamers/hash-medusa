import { AgreementBody, bodyProblems, buildAgreementHtml, keyTerms, normalizeValues, valueProblems } from "../agreement-engine"
import { BUILT_IN } from "../agreement-templates"
import { contractPdf, contractPdfDefinition } from "../contract-pdf"

const cloud = BUILT_IN.find(t => t.vertical === "cloud_gaming")!.body
const general = BUILT_IN.find(t => t.vertical === "other")!.body
const party = {
  trading_name: "Tom & Jerry's <Play>", legal_name: "T&J \"Cloud\" LLP", constitution: "LLP", pan: "ABCDE1234F", address: "1 Test Road\nMumbai",
  signatory_name: "Ravi Sample", signatory_title: "Partner", contact_email: "ravi@example.com",
}
const deal = { ...party, hash_signatory_name: "Asha", hash_signatory_title: "Director", start_date: "2027-01-10", notice_days: "15" }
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
    expect(valueProblems(cloud, normalizeValues(cloud, { ...deal, minimum_guarantee: "Yes" }))).toEqual(["Monthly minimum (₹)"])
    expect(valueProblems(general, normalizeValues(general, { ...deal, purpose: "a", partner_provides: "b", hash_provides: "c", payment_model: "No payment" }))).toEqual([])
  })
  it("leaves no open item in a signed copy", () => {
    for (const mode of ["No", "Yes"]) {
      const out = html(cloud, { ...deal, minimum_guarantee: mode, minimum_amount: "10000", volume_step: mode, volume_hours: "20000", volume_rate: "5.5", uptime: mode === "Yes" ? "99" : "" })
      expect(out).not.toMatch(/class="ph">|\{\{|not applicable/)
    }
  })
})

describe("form answers in the text", () => {
  it("formats money, dates and the end date", () => {
    const out = text(html(cloud, deal))
    expect(out).toContain("₹6 for each completed and paid streaming hour")
    expect(out).toContain("for 90 days, from 10 January 2027 to 9 April 2027")
  })
  it("swaps clauses with the answers and keeps the numbering in order", () => {
    expect(text(html(cloud, deal))).toContain("There is no fixed monthly minimum")
    const out = text(html(cloud, { ...deal, minimum_guarantee: "Yes", minimum_amount: "150000" }))
    expect(out).toContain("below ₹1,50,000, Hash pays ₹1,50,000")
    expect(out).not.toContain("There is no fixed monthly minimum")
    const numbers = [...html(cloud, deal).matchAll(/class="n">(\d+)\.(\d+)</g)].map(m => [+m[1], +m[2]])
    numbers.forEach(([s, c], i) => { if (i) expect(c === numbers[i - 1][1] + 1 && s === numbers[i - 1][0] || c === 1 && s === numbers[i - 1][0] + 1).toBe(true) })
  })
  it("drops the answer of a question that is hidden again", () => {
    expect(html(cloud, { ...deal, no_direct_sale: "No", no_direct_months: "12" })).not.toContain("12 months after this agreement ends")
  })
  it("highlights what is still open in a draft", () => { expect(html(cloud, { trading_name: "AnyGame" }, "draft")).toContain('<span class="ph">[PAN]</span>') })
  it("escapes answers", () => { expect(html(cloud, { ...deal, pilot_cafes: "<script>alert(1)</script>" })).not.toContain("<script>") })
  it("rejects answers of the wrong kind", () => {
    expect(valueProblems(cloud, normalizeValues(cloud, { ...deal, hourly_rate: "six", start_date: "2027-02-30", contact_email: "a@x.com, b@x.com" }))).toEqual([
      "Signatory email (contract and code go here) (enter one valid email)", "Start date (enter a date)", "Technology Partner’s rate per streamed hour (₹) (enter a number)",
    ])
  })
  it("leaves unfinished key terms out of the email", () => {
    expect(keyTerms(cloud, normalizeValues(cloud, {}))).toEqual(["Rate: ₹6 per streamed hour", "Monthly minimum: none"])
  })
})

describe("editing the form and clauses", () => {
  const edit = (change: (b: AgreementBody) => void) => { const b = JSON.parse(JSON.stringify(cloud)); change(b); return bodyProblems(b) }
  it("explains broken edits", () => {
    expect(edit(b => { b.sections[0].clauses[0].text = "Pay {{bonus}}" })[0]).toContain("{{bonus}}, which is not on the form")
    expect(edit(b => { b.groups[0].fields.push({ key: "pan", label: "PAN again", type: "text" }) })[0]).toContain("already used by a built-in field")
    expect(edit(b => { b.groups[0].fields.push({ key: "hourly_rate", label: "Rate", type: "money" }) })[0]).toContain("Two fields use the code hourly_rate")
    expect(edit(b => { b.groups[0].fields = b.groups[0].fields.filter(f => f.key !== "start_date") }).join()).toContain("{{end_date}}")
    expect(edit(b => { b.groups[0].fields.push({ key: "constructor", label: "Odd", type: "text" }) })).toHaveLength(1)
  })
  it("a new field reaches the contract", () => {
    const b = JSON.parse(JSON.stringify(cloud)) as AgreementBody
    b.groups[0].fields.push({ key: "city", label: "City", type: "text" })
    b.sections[1].clauses.push({ text: "The pilot city is {{city}}." })
    expect(bodyProblems(b)).toEqual([])
    expect(html(b, { ...deal, city: "Mumbai" })).toContain("The pilot city is Mumbai.")
  })
})

describe("agreement PDF", () => {
  it.each([["draft", {}], ["final", deal]] as const)("keeps every word of the %s", (mode, values) => {
    const h = html(cloud, values, mode)
    expect(squash(nodeText(contractPdfDefinition(h, "HFG/1").content))).toBe(visible(h))
  })
  it("produces a PDF", async () => { expect((await contractPdf(html(cloud, deal), "HFG/1", cloud.title)).subarray(0, 5).toString()).toBe("%PDF-") })
})
