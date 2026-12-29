import { randomBytes } from "crypto"

// Medusa rejects handles with a leading, trailing or doubled dash, so trim them after cutting the title to length.
export function productHandle(title: string) {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60).replace(/^-|-$/g, "")
  return `${base || "product"}-${randomBytes(4).toString("hex")}`
}
