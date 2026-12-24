const sent: any[] = []
const row: any = {
  id: "hct_1", reference: "HFG/1", status: "awaiting_partner", sign_expires_at: new Date(Date.now() + 864e5), stakeholder_ids: ["htm_1"],
  final_html: "<body></body>", partner_emails: ["meera@example.com"], cc_emails: ["ops@example.com"], events: [],
  details: { trading_name: "Sample Snacks", signatory_name: "Ravi", contact_email: "ravi@example.com" },
}
const query = async (sql: string) => ({ rows: /FROM hash_team_member/.test(sql) ? [{ id: "htm_1", name: "Asha", email: "asha@example.com" }] : [row] })
jest.mock("../db", () => ({ db: () => ({ query }), transaction: (_key: string, work: any) => work({ query }) }))
jest.mock("../mailer", () => ({ mailConfigured: () => true, emailLayout: () => ({ html: "", text: "" }), sendMail: async (m: any) => { sent.push(m); return { to: m.to, cc: m.cc || [] } } }))
jest.mock("../contract-pdf", () => ({ contractPdf: async () => Buffer.from("%PDF-") }))
jest.mock("../marketplace", () => ({ onboard: jest.fn() }))

import { resendLink, sendDraft, sendOtp } from "../contracts"

describe("contract email recipients", () => {
  beforeEach(() => { sent.length = 0 })
  it("sends the draft to every partner email and CCs Hash employees", async () => {
    row.status = "draft"
    await sendDraft("admin", { id: row.id })
    row.status = "awaiting_partner"
    expect(sent[0]).toMatchObject({ to: ["ravi@example.com", "meera@example.com"], cc: ["asha@example.com", "ops@example.com"] })
  })
  it("attaches PDFs, never HTML", async () => {
    row.status = "draft"
    await sendDraft("admin", { id: row.id })
    row.status = "awaiting_partner"
    await resendLink("admin", { id: row.id, base_url: "https://example.com" })
    expect(sent.map(m => m.attachments.map((a: any) => [a.filename, a.contentType]))).toEqual([
      [["hash-pilot-agreement-sample-snacks-draft.pdf", "application/pdf"]], [["hash-pilot-agreement-sample-snacks-to-sign.pdf", "application/pdf"]],
    ])
  })
  it("sends the signing link to the same people", async () => {
    await resendLink("admin", { id: row.id, base_url: "https://example.com" })
    expect(sent[0]).toMatchObject({ to: ["ravi@example.com", "meera@example.com"], cc: ["asha@example.com", "ops@example.com"] })
  })
  it("sends the signing code only to the signatory", async () => {
    await sendOtp("t".repeat(43), "127.0.0.1")
    expect(sent[0].to).toEqual(["ravi@example.com"])
    expect(sent[0].cc).toBeUndefined()
  })
})
