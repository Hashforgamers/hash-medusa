import { Modules } from "@medusajs/framework/utils"
import { createSalesChannelsWorkflow, createApiKeysWorkflow, linkSalesChannelsToApiKeyWorkflow, linkSalesChannelsToStockLocationWorkflow, linkProductsToSalesChannelWorkflow } from "@medusajs/medusa/core-flows"
import { z } from "zod"
import { transaction, db } from "./db"
import { fail } from "./access"

// Where a listing is sold.
//  b2c   : consumers on the Hash app and website (the existing "Hash Marketplace" channel)
//  b2b   : gaming cafes, shown in the HFG gaming apps (the "Hash Business" channel)
//  b2b2c : both, with an optional separate business price
export const listingChannel = z.enum(["b2c", "b2b", "b2b2c"])
export type ListingChannel = z.infer<typeof listingChannel>
export type Audience = "b2c" | "b2b"
export const B2C_CHANNEL = "Hash Marketplace"
export const B2B_CHANNEL = "Hash Business"
export const B2B_KEY_TITLE = "HFG Gaming"

export function audiences(mode: ListingChannel): Audience[] {
 return mode === "b2b2c" ? ["b2c", "b2b"] : [mode]
}
export function channelMode(stored: string[] | null | undefined): ListingChannel {
 const set = new Set(stored?.length ? stored : ["b2c"])
 return set.has("b2b") && set.has("b2c") ? "b2b2c" : set.has("b2b") ? "b2b" : "b2c"
}
export function visibleTo(stored: string[] | null | undefined, audience: Audience) {
 return (stored?.length ? stored : ["b2c"]).includes(audience)
}

// A business price is a normal Medusa price with a sales_channel_id rule. Medusa puts
// the cart's sales_channel_id in the pricing context, so carts created with the gaming
// publishable key are charged the business price and consumer carts never see it.
export function isBasePrice(p: any) {
 return !p.price_list_id && !p.min_quantity && !p.max_quantity && !Number(p.rules_count || 0) && !(p.price_rules || []).length
}
export function businessPrice(prices: any[] = [], b2bChannelId?: string | null) {
 if (!b2bChannelId) return undefined
 const p = prices.find(p => !p.price_list_id && p.currency_code === "inr" && (p.price_rules || []).length === 1 && p.price_rules[0].attribute === "sales_channel_id" && p.price_rules[0].value === b2bChannelId)
 return p ? Number(p.amount) : undefined
}
export function withBusinessPrice(base: { currency_code: string, amount: number }[], b2bInr: number | null | undefined, b2bChannelId: string | null, mode: ListingChannel) {
 const out: any[] = base.map(p => ({ currency_code: p.currency_code, amount: p.amount }))
 if (b2bInr && b2bChannelId && mode !== "b2c") out.push({ currency_code: "inr", amount: b2bInr, rules: { sales_channel_id: b2bChannelId } })
 return out
}
export function validateBusinessPrice(mode: ListingChannel, consumerInr: number | undefined, b2bInr: number | null | undefined) {
 if (!b2bInr) return
 if (mode === "b2c") fail("Business prices apply only to B2B or B2B2C listings")
 if (Math.abs(b2bInr * 100 - Math.round(b2bInr * 100)) > 0.000001) fail("Business price has too many decimal places")
 if (mode === "b2b2c" && consumerInr && b2bInr > consumerInr) fail("The business (B2B) price cannot be higher than the consumer price")
}

export async function salesChannels(container: any, create = false): Promise<{ b2c: string, b2b: string | null }> {
 const [store] = await container.resolve(Modules.STORE).listStores()
 if (!store?.default_sales_channel_id) fail("Run Hash setup before creating listings")
 const service = container.resolve(Modules.SALES_CHANNEL)
 let [b2b] = await service.listSalesChannels({ name: B2B_CHANNEL })
 if (!b2b && create) b2b = await transaction("hash:channels", async () => {
  const [existing] = await service.listSalesChannels({ name: B2B_CHANNEL })
  if (existing) return existing
  const { result: [channel] } = await createSalesChannelsWorkflow(container).run({ input: { salesChannelsData: [{ name: B2B_CHANNEL, description: "B2B listings for gaming cafes (HFG gaming apps)" }] } })
  const [location] = await container.resolve(Modules.STOCK_LOCATION).listStockLocations({ name: "Hash Fulfilment" })
  if (location) await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [channel.id] } })
  const { result: [key] } = await createApiKeysWorkflow(container).run({ input: { api_keys: [{ title: B2B_KEY_TITLE, type: "publishable", created_by: "" }] } })
  await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [channel.id] } })
  return channel
 })
 return { b2c: store.default_sales_channel_id, b2b: b2b?.id || null }
}

// The store routes get the sales channels of the publishable key the client sent.
export function requestAudience(req: any, b2bChannelId: string | null): Audience {
 const ids: string[] = req.publishable_key_context?.sales_channel_ids || []
 return b2bChannelId && ids.includes(b2bChannelId) ? "b2b" : "b2c"
}

export async function syncProductChannels(container: any, productId: string, mode: ListingChannel, ids: { b2c: string, b2b: string | null }, previous?: ListingChannel) {
 const want = audiences(mode), had = previous ? audiences(previous) : ["b2c"]
 for (const audience of ["b2c", "b2b"] as Audience[]) {
  const id = ids[audience]
  if (!id) { if (want.includes(audience)) fail("The B2B sales channel is not set up"); continue }
  if (want.includes(audience) && !had.includes(audience)) await linkProductsToSalesChannelWorkflow(container).run({ input: { id, add: [productId] } })
  if (!want.includes(audience) && had.includes(audience)) await linkProductsToSalesChannelWorkflow(container).run({ input: { id, remove: [productId] } })
 }
}

// One-time: every listing that existed before channels were introduced is sold to both
// cafes and customers (B2B2C) at its current price. Runs from hash-setup on deploy.
export async function migrateExistingToB2B2C(container: any) {
 const { rows: [done] } = await db().query("SELECT 1 FROM hash_migration WHERE id='listings_b2b2c_2026_12'")
 if (done) return 0
 const ids = await salesChannels(container, true)
 const { rows } = await db().query("SELECT product_id FROM hash_listing WHERE NOT ('b2b'=ANY(channels))")
 const productIds = rows.map((r: any) => r.product_id)
 for (let i = 0; i < productIds.length; i += 100) {
  const batch = productIds.slice(i, i + 100)
  await linkProductsToSalesChannelWorkflow(container).run({ input: { id: ids.b2b!, add: batch } })
  await db().query("UPDATE hash_listing SET channels=ARRAY['b2c','b2b'] WHERE product_id=ANY($1::text[])", [batch])
 }
 await db().query("INSERT INTO hash_migration(id,detail) VALUES('listings_b2b2c_2026_12',$1) ON CONFLICT(id) DO NOTHING", [JSON.stringify({ listings: productIds.length })])
 return productIds.length
}
