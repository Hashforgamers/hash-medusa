import { effectiveMinQty, minQtyIssues, minQtyItems, minQtyMissing } from "../min-quantity"

const listing = { product_id: "p1", kind: "product", channels: ["b2c", "b2b"], min_order_qty: 5 }

describe("minimum order quantity", () => {
 it("applies to consumers buying physical products only", () => {
  expect(effectiveMinQty(listing, "b2c")).toBe(5)
  expect(effectiveMinQty(listing, "b2b")).toBe(1)
  expect(effectiveMinQty({ ...listing, kind: "service" }, "b2c")).toBe(1)
  expect(effectiveMinQty({ ...listing, min_order_qty: null }, "b2c")).toBe(1)
 })
 it("treats only an unanswered consumer product as missing", () => {
  expect(minQtyMissing({ ...listing, min_order_qty: null })).toBe(true)
  expect(minQtyMissing({ ...listing, min_order_qty: 1 })).toBe(false)
  expect(minQtyMissing({ ...listing, min_order_qty: null, channels: ["b2b"] })).toBe(false)
  expect(minQtyMissing({ ...listing, min_order_qty: null, kind: "service" })).toBe(false)
 })
 it("counts all variants of a product together", () => {
  const items = (a: number, b: number) => [{ product_id: "p1", title: "Mouse", quantity: a }, { product_id: "p1", title: "Mouse", quantity: b }]
  expect(minQtyIssues(items(2, 3), [listing], "b2c")).toEqual([])
  expect(minQtyIssues(items(2, 2), [listing], "b2c")).toEqual([{ product_id: "p1", title: "Mouse", quantity: 4, min_order_qty: 5 }])
  expect(minQtyIssues(items(1, 1), [listing], "b2b")).toEqual([])
 })
 it("rejects invalid quantities and duplicate products", () => {
  expect(minQtyItems.safeParse([{ product_id: "p1", min_order_qty: 0 }]).success).toBe(false)
  expect(minQtyItems.safeParse([{ product_id: "p1", min_order_qty: 1.5 }]).success).toBe(false)
  expect(minQtyItems.safeParse([{ product_id: "p1", min_order_qty: 1001 }]).success).toBe(false)
  expect(minQtyItems.safeParse([{ product_id: "p1", min_order_qty: 2 }, { product_id: "p1", min_order_qty: 3 }]).success).toBe(false)
  expect(minQtyItems.safeParse([{ product_id: "p1", min_order_qty: 2 }]).success).toBe(true)
 })
})
