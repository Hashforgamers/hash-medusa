import { timingSafeEqual, createHash } from "crypto"
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContractError } from "./contracts"

// Server-to-server auth for the Hash super-admin console (vendor-Onboard).
// Header `x-hash-internal-key` must equal env HASH_INTERNAL_API_KEY (32+ chars). Never call from a browser.
const digest = (s: string) => createHash("sha256").update(s).digest()

export function internalAuthorized(req: MedusaRequest, res: MedusaResponse) {
  const expected = process.env.HASH_INTERNAL_API_KEY || ""
  if (expected.length < 32) { res.status(503).json({ message: "Set HASH_INTERNAL_API_KEY (32+ characters) on the marketplace backend to link the super-admin console." }); return false }
  const given = String(req.headers["x-hash-internal-key"] || "")
  if (!given || !timingSafeEqual(digest(given), digest(expected))) { res.status(401).json({ message: "Invalid internal key" }); return false }
  return true
}

/** Console member who made the call, for audit trails. */
export function consoleActor(req: MedusaRequest) {
  const by = String(req.headers["x-hash-admin-actor"] || "").replace(/[^\w.@+-]/g, "").slice(0, 120)
  return { id: `super-admin-console${by ? `:${by}` : ""}`, superAdmin: true, by: by || "super-admin-console" }
}

/** Public origin of this backend, for links in emails. */
export function publicBase(req: MedusaRequest) {
  const configured = (process.env.HASH_CONTRACT_BASE_URL || "").replace(/\/$/, "")
  if (configured) return configured
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim()
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim()
  return `${proto === "http" && !/^(localhost|127\.)/.test(host) ? "https" : proto}://${host}`
}

export function clientIp(req: MedusaRequest) {
  return String(req.headers["x-forwarded-for"] || (req as any).ip || "").split(",")[0].trim().slice(0, 64)
}

/** Maps ContractError to a JSON error response; rethrows anything else. */
export async function handle(res: MedusaResponse, work: () => Promise<unknown>) {
  try { await work() } catch (e: any) {
    if (e instanceof ContractError) return res.status(e.status).json({ message: e.message, code: e.code })
    if (e?.code === "mail_not_configured") return res.status(503).json({ message: e.message, code: e.code })
    throw e
  }
}
