import * as categories from '../../../api/hash-internal/categories/route'
import * as promotions from '../../../api/hash-internal/promotions/route'
import * as reviews from '../../../api/hash-internal/reviews/route'
import * as shipping from '../../../api/hash-internal/shipping/route'

const KEY = 'console-key-console-key-console-key'
const answer = () => { const r: any = { code: 200, body: null }; r.status = (c: number) => { r.code = c; return r }; r.json = (b: any) => { r.body = b; return r }; r.setHeader = () => r; return r }
const call = async (work: any, body: any, key = KEY) => { const res = answer(); await work({ headers: { 'x-hash-internal-key': key }, query: {}, body } as any, res); return res }

describe('marketplace pages of the super-admin console', () => {
  const before = process.env.HASH_INTERNAL_API_KEY
  beforeAll(() => { process.env.HASH_INTERNAL_API_KEY = KEY })
  afterAll(() => { if (before === undefined) delete process.env.HASH_INTERNAL_API_KEY; else process.env.HASH_INTERNAL_API_KEY = before })

  it('answers nobody without the internal key', async () => {
    for (const route of [categories, promotions, reviews, shipping]) for (const work of [route.GET, route.POST]) expect((await call(work, {}, 'wrong')).code).toBe(401)
  })
  it('leaves the courier token and bookings to the partner workspace', async () => {
    const token = await call(shipping.POST, { action: 'settings', token: 'a'.repeat(20), revision: 0 })
    expect([token.code, token.body.message]).toEqual([400, 'Do this in the partner workspace.'])
    expect((await call(shipping.POST, { action: 'book', order_id: 'o', revision: 1, confirmed: true })).code).toBe(400)
  })
  it('checks a change before it reaches the database', async () => {
    expect((await call(reviews.POST, { id: 'r', revision: 1, status: 'rejected', note: '' })).code).toBe(400)
    expect((await call(promotions.POST, { action: 'state', id: 'p', status: 'paused', updated_at: '' })).code).toBe(400)
    expect((await call(categories.POST, { name: 'x', handle: 'Not Valid' })).code).toBe(400)
  })
})
