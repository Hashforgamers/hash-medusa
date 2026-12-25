import { Modules } from '@medusajs/framework/utils'
import { fail } from './access'
import { audit, db, transaction } from './db'
import catalog from './data/category-catalog.json'

// Rules for energy / caffeinated drinks. FSSAI standard 2.10.6 allows 145-300 mg caffeine per litre, needs a
// "High caffeine" statement and the caution below, and limits the advice to 500 ml a day.
export const DRINK_HANDLE = 'energy-drinks'
export const CAFFEINE_MG_PER_100ML = { min: 14.5, max: 30 }
export const MIN_SHELF_LIFE_DAYS = 45
const DAY = 86400000
const CAUTION = 'Not recommended for children, pregnant or lactating women, or people sensitive to caffeine. Do not consume more than 500 ml per day.'
const cautionBlock = /\s*High caffeine \([\d.]+ mg per [\d.]+ ml\)\. Not recommended for children[^\n]*per day\./g

/** A category that asks for caffeine is a drinks category, even after Operations renames it. */
export const isDrinkCategory = (c: any) => (c.specifications || c.metadata?.hash_specs || []).some((d: any) => d.key === 'caffeine_mg_per_100ml')
export const isDrink = (categories: any[]) => (categories || []).some(isDrinkCategory)

const round1 = (n: number) => Math.round(n * 10) / 10
export function drinkCaution(specs: any) {
  return `High caffeine (${round1(specs.caffeine_mg_per_100ml * specs.volume_ml / 100)} mg per ${specs.volume_ml} ml). ${CAUTION}`
}
/** Adds the caution once, and refreshes it when the caffeine or can size changes. */
export function withDrinkCaution(description: string, specs: any) {
  return [(description || '').replace(cautionBlock, '').trim(), drinkCaution(specs)].filter(Boolean).join('\n\n')
}

/** Indian calendar day as a UTC midnight, so a date typed by a partner means the same day for everyone. */
const today = (now: number) => Date.parse(new Date(now + 5.5 * 3600000).toISOString().slice(0, 10))
export function validDate(value: any) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}
export function shelfLifeDays(value: string, now = Date.now()) { return Math.round((Date.parse(value) - today(now)) / DAY) }

export function drinkIssues(specs: any, now = Date.now()): string[] {
  const issues: string[] = [], caffeine = Number(specs.caffeine_mg_per_100ml)
  if (!(caffeine >= CAFFEINE_MG_PER_100ML.min && caffeine <= CAFFEINE_MG_PER_100ML.max)) issues.push(`Caffeine must be between ${CAFFEINE_MG_PER_100ML.min} and ${CAFFEINE_MG_PER_100ML.max} mg per 100 ml, the FSSAI limit for caffeinated drinks`)
  if (!(Number(specs.volume_ml) > 0 && Number(specs.volume_ml) <= 5000)) issues.push('Enter the volume of one can or bottle in ml')
  if (!(Number(specs.mrp_inr) > 0)) issues.push('Enter the MRP printed on one can or bottle')
  if (!/^\d{14}$/.test(String(specs.product_fssai_license || ''))) issues.push('The FSSAI licence number on the pack has 14 digits')
  if (!validDate(specs.best_before)) issues.push('Enter the best before date as YYYY-MM-DD')
  else if (shelfLifeDays(specs.best_before, now) < MIN_SHELF_LIFE_DAYS) issues.push(`Stock needs at least ${MIN_SHELF_LIFE_DAYS} days left before its best before date`)
  return issues
}

export const packUnits = (pack?: string) => pack ? Number(pack.match(/\d+/)?.[0] || 1) : 1
/** Selling above MRP is not allowed. A pack is compared with the MRP of the cans inside it. */
export function mrpIssues(specs: any, rows: { options?: any, price_inr: number }[]) {
  return rows.flatMap(r => {
    const pack = r.options?.pack_size || specs.pack_size, limit = Number(specs.mrp_inr) * packUnits(pack)
    return Number(r.price_inr) > limit + 0.001 ? [`The price ₹${r.price_inr} is above the MRP of ₹${limit}${pack ? ` for ${pack}` : ''}`] : []
  })
}

export type FssaiStatus = 'missing' | 'expired' | 'valid'
export function fssaiStatus(business: any, now = Date.now()): FssaiStatus {
  if (!/^\d{14}$/.test(business?.fssai_license || '') || !validDate(business?.fssai_expiry)) return 'missing'
  return shelfLifeDays(business.fssai_expiry, now) < 0 ? 'expired' : 'valid'
}

/** Everything that stops a drink going live, checked again at approval because dates move on. */
export function approvalIssues(specs: any, business: any, now = Date.now()) {
  const licence = fssaiStatus(business, now)
  return [
    ...(licence === 'missing' ? ['Add the partner\'s FSSAI licence number and expiry date in Partners first'] : licence === 'expired' ? ['The partner\'s FSSAI licence has expired. Update it in Partners first'] : []),
    ...drinkIssues(specs, now),
  ]
}

/** Stops payment for stock past its best before date. Runs before a payment is created, never after capture. */
export async function validateDrinkCart(container: any, cart: any, now = Date.now()) {
  const ids = [...new Set((cart.items || []).map((i: any) => i.product_id || i.variant?.product_id || i.product?.id).filter(Boolean))]
  if (!ids.length) return
  const products = await container.resolve(Modules.PRODUCT).listProducts({ id: ids }, { select: ['id', 'title', 'metadata'], take: ids.length })
  for (const p of products) {
    const date = p.metadata?.hash_specs?.caffeine_mg_per_100ml != null && p.metadata.hash_specs.best_before
    if (date && validDate(date) && shelfLifeDays(date, now) < 0) fail(`${p.title} is past its best before date. Remove it to continue`)
  }
}

/** Creates the category once. After that Operations owns it: renaming, hiding or deleting it is kept. */
export async function ensureDrinkCategory(container: any) {
  if ((await db().query("SELECT 1 FROM hash_migration WHERE id='energy_drinks_category'")).rowCount) return false
  const template: any = (catalog as any[]).find(c => c.handle === DRINK_HANDLE)
  return transaction('hash:categories', async c => {
    const service = container.resolve(Modules.PRODUCT)
    const [existing] = await service.listProductCategories({ handle: DRINK_HANDLE })
    if (!existing) {
      const category = await service.createProductCategories({ name: template.name, handle: template.handle, description: template.description, is_active: true, is_internal: false, rank: 100, metadata: { hash_specs: template.specifications } })
      await audit(c, 'system', 'category_saved', category.id, { name: template.name, is_active: true })
    }
    await c.query("INSERT INTO hash_migration(id,detail) VALUES('energy_drinks_category',$1) ON CONFLICT DO NOTHING", [JSON.stringify({ created: !existing })])
    return !existing
  })
}
