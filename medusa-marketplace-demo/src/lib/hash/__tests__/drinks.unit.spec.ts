import { approvalIssues, drinkIssues, fssaiStatus, isDrink, mrpIssues, withDrinkCaution } from '../drinks'
import { packedEstimate } from '../checkout-shipping'
import { businessSchema } from '../vendor-profile'
import { definitions, validateSpecs } from '../specifications'
import catalog from '../data/category-catalog.json'

const now = Date.parse('2026-12-25T20:00:00Z') // already 26 Dec in India
const specs = { brand: 'Hash Fuel', container: 'Can', volume_ml: 250, caffeine_mg_per_100ml: 30, veg_mark: 'Vegetarian', ingredients: 'Water, sugar, caffeine. '.repeat(20), nutrition: 'Energy 45 kcal', mrp_inr: 125, best_before: '2027-06-30', country_of_origin: 'India', manufacturer: 'Maker, Pune', product_fssai_license: '10012345678901' }
const licence = { fssai_license: '10012345678901', fssai_expiry: '2027-12-31' }
const category: any = (catalog as any[]).find(c => c.handle === 'energy-drinks')

describe('energy drink listings', () => {
  test('the category template is valid and accepts a complete drink with pack and flavour options', () => {
    expect(() => definitions.parse(category.specifications)).not.toThrow()
    expect(isDrink([category])).toBe(true)
    expect(isDrink([(catalog as any[])[0]])).toBe(false)
    const rows: any = [{ sku: 'HF-1', options: { flavour: 'Berry', pack_size: 'Single' }, price_inr: 125, stock: 5 }, { sku: 'HF-24', options: { flavour: 'Berry', pack_size: 'Pack of 24' }, price_inr: 2800, stock: 5 }]
    expect(() => validateSpecs([category], specs, rows)).not.toThrow()
    expect(mrpIssues(specs, rows)).toEqual([])
  })
  test('caffeine must stay inside the FSSAI limits', () => {
    expect(drinkIssues(specs, now)).toEqual([])
    expect(drinkIssues({ ...specs, caffeine_mg_per_100ml: 32 }, now)[0]).toMatch(/Caffeine must be between/)
    expect(drinkIssues({ ...specs, caffeine_mg_per_100ml: 10 }, now)).toHaveLength(1)
  })
  test('needs 45 days of shelf life, counted in India time', () => {
    expect(drinkIssues({ ...specs, best_before: '2027-02-09' }, now)).toEqual([])
    expect(drinkIssues({ ...specs, best_before: '2027-02-08' }, now)[0]).toMatch(/45 days/)
    expect(drinkIssues({ ...specs, best_before: '2027-02-30' }, now)[0]).toMatch(/YYYY-MM-DD/)
  })
  test('price cannot pass the MRP of the cans in the pack', () => {
    expect(mrpIssues(specs, [{ price_inr: 126 }])).toHaveLength(1)
    expect(mrpIssues(specs, [{ options: { pack_size: 'Pack of 4' }, price_inr: 500 }])).toEqual([])
    expect(mrpIssues(specs, [{ options: { pack_size: 'Pack of 4' }, price_inr: 501 }])).toHaveLength(1)
  })
  test('approval waits for a current FSSAI licence', () => {
    expect(approvalIssues(specs, licence, now)).toEqual([])
    expect(approvalIssues(specs, {}, now)[0]).toMatch(/FSSAI licence number/)
    expect(fssaiStatus({ ...licence, fssai_expiry: '2026-12-26' }, now)).toBe('valid')
    expect(fssaiStatus({ ...licence, fssai_expiry: '2026-12-25' }, now)).toBe('expired')
    expect(businessSchema.safeParse({ fssai_license: '123' }).success).toBe(false)
    expect(businessSchema.parse({}).fssai_license).toBe('')
  })
  test('the caution is added once and follows the caffeine value', () => {
    const once = withDrinkCaution('Crisp berry.', specs)
    expect(once).toMatch(/^Crisp berry\.\n\nHigh caffeine \(75 mg per 250 ml\)\./)
    const again = withDrinkCaution(once, { ...specs, caffeine_mg_per_100ml: 20.5, volume_ml: 300 })
    expect(again.match(/High caffeine/g)).toHaveLength(1)
    expect(again).toContain('61.5 mg per 300 ml')
  })
})

describe('packing many cans', () => {
  const can = [{ product_id: 'can', kind: 'product', shipping_package: { weight_g: 280, length_cm: 6, width_cm: 6, height_cm: 14 } }]
  test('a case that is too tall to stack is packed side by side', () => {
    const box = packedEstimate([{ product_id: 'can', quantity: 24 }], can)
    expect(box.weight_g).toBe(6720)
    expect(Math.max(box.length_cm, box.width_cm, box.height_cm)).toBeLessThanOrEqual(150)
    expect(box.length_cm * box.width_cm * box.height_cm).toBe(24 * 6 * 6 * 14)
  })
  test('small orders keep the simple stack and heavy ones still stop', () => {
    expect(packedEstimate([{ product_id: 'can', quantity: 2 }], can)).toEqual({ weight_g: 560, length_cm: 6, width_cm: 6, height_cm: 28 })
    expect(() => packedEstimate([{ product_id: 'can', quantity: 120 }], can)).toThrow()
  })
})
