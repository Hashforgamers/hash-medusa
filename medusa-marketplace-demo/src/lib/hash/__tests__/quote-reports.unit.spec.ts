const query = jest.fn()
jest.mock('../db', () => ({ db: () => ({ query }), transaction: jest.fn(), audit: jest.fn() }))
const request = jest.fn()
jest.mock('../delhivery', () => ({ ...jest.requireActual('../delhivery'), delhiveryConfig: async () => ({ token: 't' }), delhiveryRequest: (...a: any[]) => request(...a) }))
import { chargeableWeight, priceBreakup, rateQuote } from '../rate-quote'
import { accounts } from '../accounts'

const parcel = { weight_g: 7000, length_cm: 32, width_cm: 22, height_cm: 14 }
const partner = { id: 'u', vendor_id: 'v1', role: 'owner' }
const carrier = (overrides: any = {}) => async (_t: string, path: string) => {
  if (path.includes('pin-codes')) return { delivery_codes: overrides.codes || [{ postal_code: { pin: 560001, pre_paid: 'Y', cod: 'N', city: 'Bengaluru', state_code: 'KA' } }] }
  if (path.includes('expected_tat')) { if (overrides.noTat) throw Error('404'); return { data: { tat: path.includes('mot=E') ? 2 : 4 } } }
  if (overrides.noExpress && path.includes('md=E')) throw Error('500')
  return [{ total_amount: 30, gross_amount: 25.42, tax_data: { IGST: 4.58, CGST: 0 }, charged_weight: 7000 }]
}
beforeEach(() => { query.mockReset(); request.mockReset(); query.mockResolvedValue({ rows: [{ pincode: '411001' }] }) })

describe('get quotation', () => {
  test('bills the higher of package and volumetric weight', () => {
    expect(chargeableWeight(parcel)).toEqual({ package_g: 7000, volumetric_g: 1971, chargeable_g: 7000, basis: 'package' })
    expect(chargeableWeight({ ...parcel, weight_g: 500 })).toMatchObject({ chargeable_g: 1971, basis: 'volumetric' })
  })
  test('charge and GST always add up to the total', () => {
    expect(priceBreakup([{ total_amount: 30, tax_data: { IGST: 4.58 } }])).toMatchObject({ total_paise: 3000, gst_paise: 458, shipping_paise: 2542 })
    expect(priceBreakup([{ total_amount: 118 }])).toMatchObject({ gst_paise: 1800, shipping_paise: 10000 })
    expect(() => priceBreakup([])).toThrow()
  })
  test('returns Surface and Express from the saved pickup', async () => {
    request.mockImplementation(carrier())
    const q = await rateQuote(partner, { ...parcel, destination_pin: '560001', cod_paise: 0, vendor_id: 'someone-else' })
    expect(query.mock.calls[0][1]).toEqual(['v1'])
    expect(q).toMatchObject({ origin_pin: '411001', destination_city: 'Bengaluru, KA' })
    expect(q.options).toMatchObject([{ mode: 'Surface', delivery_days: 4, total_paise: 3000 }, { mode: 'Express', delivery_days: 2 }])
  })
  test('one failing service or missing delivery days does not lose the quote', async () => {
    request.mockImplementation(carrier({ noExpress: true, noTat: true }))
    const q = await rateQuote(partner, { ...parcel, destination_pin: '560001', cod_paise: 0 })
    expect(q.options).toMatchObject([{ mode: 'Surface', available: true, delivery_days: null }, { mode: 'Express', available: false }])
  })
  test('refuses COD and pincodes Delhivery does not serve', async () => {
    request.mockImplementation(carrier())
    await expect(rateQuote(partner, { ...parcel, destination_pin: '560001', cod_paise: 100 })).rejects.toThrow(/cash on delivery/)
    request.mockImplementation(carrier({ codes: [] }))
    await expect(rateQuote(partner, { ...parcel, destination_pin: '999999', cod_paise: 0 })).rejects.toThrow(/not available/)
  })
})

describe('transaction and settlement reports', () => {
  const order = (id: string, sales_channel: string, extra: any = {}) => ({ order_id: id, display_id: 1, sales_channel, vendor_id: 'v1', vendor_name: 'V', currency_code: 'inr', payment_mode: 'hash_collects', paid_at: '2026-12-01', total_paise: 10000, net_paise: 9500, captured_paise: 10000, refunded_paise: 0, courier_final: true, ...extra })
  const orders = [order('o1', 'b2b'), order('o2', 'b2c'), order('o3', 'b2c', { hold_reason: 'Check' })]
  const instalment = (id: string, order_id: string, extra: any = {}) => ({ id, order_id, milestone: 'payment', amount_paise: 4750, due_at: '2026-12-02', status: 'scheduled', ...extra })
  test('splits totals by B2B and B2C and filters the rows', async () => {
    query.mockResolvedValue({ rows: orders })
    const all = await accounts(partner, { view: 'transactions' })
    expect(all.channels).toMatchObject([{ channel: 'b2b', orders: 1, customer_paid_minor: 10000, commission_minor: 500 }, { channel: 'b2c', orders: 2 }])
    const b2b = await accounts(partner, { view: 'transactions', channel: 'b2b' })
    expect(b2b.orders!.map(o => o.order_id)).toEqual(['o1'])
    expect(b2b.count).toBe(1)
  })
  test('settlement statuses, totals and the status filter agree', async () => {
    const rows = [instalment('s1', 'o1', { status: 'paid', reference: 'UTR1', paid_at: '2026-12-03' }), instalment('s2', 'o2'), instalment('s3', 'o3'), instalment('s4', 'o2', { due_at: '2099-01-01' })]
    query.mockImplementation(async (sql: string) => ({ rows: sql.includes('FROM hash_order') ? orders : rows }))
    const r: any = await accounts(partner, { view: 'payouts' })
    expect(r.payouts.map((p: any) => p.status)).toEqual(['Paid', 'Ready for payout', 'On hold', 'Scheduled'])
    expect(r.settlement_totals.find((t: any) => t.state === 'paid')).toEqual({ state: 'paid', count: 1, amount_minor: 4750 })
    const paid: any = await accounts(partner, { view: 'payouts', status: 'paid' })
    expect(paid).toMatchObject({ count: 1, payouts: [{ reference: 'UTR1', sales_channel: 'b2b' }] })
  })
  test('dates are India days, the last day is included, and a paid-date report does not drop older orders', async () => {
    query.mockResolvedValue({ rows: [] })
    await accounts(partner, { from: '2026-12-01', through: '2026-12-25' })
    expect(query.mock.calls[0][1].slice(1).map((d: Date) => d.toISOString())).toEqual(['2026-11-30T18:30:00.000Z', '2026-12-25T18:30:00.000Z'])
    query.mockClear()
    await accounts(partner, { view: 'payouts', date_basis: 'paid', from: '2026-12-01', through: '2026-12-25' })
    expect(query.mock.calls[0][1]).toEqual(['v1', null, null])
    expect(query.mock.calls[1][0]).toContain('paid_at>=$2')
    await expect(accounts(partner, { channel: 'x' })).rejects.toThrow(/B2B or B2C/)
  })
})
