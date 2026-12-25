import { db } from './db'
import { fail, own } from './access'
import { delhiveryConfig, delhiveryRequest, estimatePaise } from './delhivery'

const MODES = [['Surface', 'S'], ['Express', 'E']] as const
const DIVISOR = 5000 // cm3 per kg, the Delhivery volumetric rule
const GST = 0.18

export function chargeableWeight(p: any) {
  const volumetric_g = Math.round(p.length_cm * p.width_cm * p.height_cm / DIVISOR * 1000)
  return { package_g: p.weight_g, volumetric_g, chargeable_g: Math.max(p.weight_g, volumetric_g), basis: volumetric_g > p.weight_g ? 'volumetric' : 'package' }
}

/** Splits the carrier total into charge and GST. The total always wins, so the two lines add up to what is billed. */
export function priceBreakup(body: any) {
  const total_paise = estimatePaise(body), row = body[0]
  const gst = Object.values(row.tax_data || {}).reduce((n: number, v: any) => n + (Number(v) || 0), 0) as number
  const gst_paise = gst > 0 && gst * 100 < total_paise ? Math.round(gst * 100) : Math.round(total_paise - total_paise / (1 + GST))
  const charged = Number(row.charged_weight)
  return { total_paise, gst_paise, shipping_paise: total_paise - gst_paise, carrier_charged_g: charged > 0 ? Math.round(charged) : null }
}

export async function rateQuote(a: any, b: any) {
  const vendor = a.superAdmin ? b.vendor_id || null : a.vendor_id
  if (vendor) own(a, vendor)
  const origin = b.origin_pin || (vendor && (await db().query('SELECT pincode FROM hash_shipping_pickup WHERE vendor_id=$1', [vendor])).rows[0]?.pincode)
  if (!origin) fail('Enter the pickup pincode, or ask Hash to assign your pickup location')
  const weights = chargeableWeight(b), cfg = await delhiveryConfig(), cod = b.cod_paise > 0
  const service = await delhiveryRequest(cfg.token, '/c/api/pin-codes/json/?' + new URLSearchParams({ filter_codes: b.destination_pin }))
  const pin = service.delivery_codes?.find((p: any) => String(p.postal_code?.pin) === b.destination_pin)?.postal_code
  if (!pin || pin.remarks || pin[cod ? 'cod' : 'pre_paid'] !== 'Y') fail(`Delhivery ${cod ? 'cash on delivery' : 'delivery'} is not available for pincode ${b.destination_pin}`)

  const options = await Promise.all(MODES.map(async ([mode, md]) => {
    const [price, transit] = await Promise.allSettled([
      delhiveryRequest(cfg.token, '/api/kinko/v1/invoice/charges/.json?' + new URLSearchParams({
        md, ss: 'Delivered', d_pin: b.destination_pin, o_pin: origin, cgm: String(b.weight_g), pt: cod ? 'COD' : 'Pre-paid', ...(cod ? { cod: String(b.cod_paise / 100) } : {}),
        l: String(b.length_cm), b: String(b.width_cm), h: String(b.height_cm), ipkg_type: 'box',
      })).then(priceBreakup),
      delhiveryRequest(cfg.token, '/api/dc/expected_tat?' + new URLSearchParams({ origin_pin: origin, destination_pin: b.destination_pin, mot: md, pdt: 'B2C' })),
    ])
    if (price.status === 'rejected') return { mode, available: false as const, message: 'No price from Delhivery for this service right now' }
    const days = transit.status === 'fulfilled' ? Number(transit.value?.data?.tat) : NaN
    // Delivery days are extra information. A quote without them is still a quote.
    return { mode, available: true as const, delivery_days: days > 0 && days < 60 ? days : null, ...price.value }
  }))
  if (!options.some(o => o.available)) fail('Delhivery did not return a price. Check the pincodes and try again')
  return {
    origin_pin: origin, destination_pin: b.destination_pin, destination_city: [pin.city || pin.district, pin.state_code].filter(Boolean).join(', ') || null, cod_paise: b.cod_paise,
    parcel: { weight_g: b.weight_g, length_cm: b.length_cm, width_cm: b.width_cm, height_cm: b.height_cm }, ...weights, options, quoted_at: new Date().toISOString(),
  }
}
