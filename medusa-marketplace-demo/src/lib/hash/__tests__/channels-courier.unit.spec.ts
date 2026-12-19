import { audiences, channelMode, visibleTo, isBasePrice, businessPrice, withBusinessPrice, validateBusinessPrice, requestAudience } from "../channels"
import { courierCommand, trackingLink, assertHashCourier, COURIER_TERMS_VERSION } from "../courier"
import { orderEmail, notificationCommand } from "../notifications"

describe("sales channels", () => {
 it("maps listing modes to audiences", () => {
  expect(audiences("b2c")).toEqual(["b2c"])
  expect(audiences("b2b")).toEqual(["b2b"])
  expect(audiences("b2b2c")).toEqual(["b2c", "b2b"])
  expect(channelMode(["b2b", "b2c"])).toBe("b2b2c")
  expect(channelMode(null)).toBe("b2c")
 })
 it("keeps existing listings consumer-only", () => {
  expect(visibleTo(undefined, "b2c")).toBe(true)
  expect(visibleTo(undefined, "b2b")).toBe(false)
  expect(visibleTo(["b2b"], "b2c")).toBe(false)
 })
 it("adds a business price with a sales channel rule and reads it back", () => {
  const prices = withBusinessPrice([{ currency_code: "inr", amount: 1000 }], 850, "sc_b2b", "b2b2c")
  expect(prices).toEqual([{ currency_code: "inr", amount: 1000 }, { currency_code: "inr", amount: 850, rules: { sales_channel_id: "sc_b2b" } }])
  expect(withBusinessPrice([{ currency_code: "inr", amount: 1000 }], 850, "sc_b2b", "b2c")).toHaveLength(1)
  const stored = [{ currency_code: "inr", amount: 1000, rules_count: 0, price_rules: [] }, { currency_code: "inr", amount: 850, rules_count: 1, price_rules: [{ attribute: "sales_channel_id", value: "sc_b2b" }] }]
  expect(stored.filter(isBasePrice).map(p => p.amount)).toEqual([1000])
  expect(businessPrice(stored, "sc_b2b")).toBe(850)
  expect(businessPrice(stored, "sc_other")).toBeUndefined()
 })
 it("rejects business prices that do not fit the channel", () => {
  expect(() => validateBusinessPrice("b2c", 1000, 900)).toThrow()
  expect(() => validateBusinessPrice("b2b2c", 1000, 1200)).toThrow()
  expect(() => validateBusinessPrice("b2b2c", 1000, 900)).not.toThrow()
  expect(() => validateBusinessPrice("b2b", 1000, 1200)).not.toThrow()
 })
 it("detects the audience from the publishable key", () => {
  expect(requestAudience({ publishable_key_context: { sales_channel_ids: ["sc_b2b"] } }, "sc_b2b")).toBe("b2b")
  expect(requestAudience({ publishable_key_context: { sales_channel_ids: ["sc_b2c"] } }, "sc_b2b")).toBe("b2c")
  expect(requestAudience({}, null)).toBe("b2c")
 })
})

describe("own courier", () => {
 it("requires an HTTPS tracking template with {awb}", () => {
  const base = { action: "courier_settings", vendor_id: "v", revision: 0, mode: "own" }
  expect(courierCommand.safeParse({ ...base, tracking_url_template: "https://track.example.com/{awb}" }).success).toBe(true)
  expect(courierCommand.safeParse({ ...base, tracking_url_template: "http://track.example.com/{awb}" }).success).toBe(false)
  expect(courierCommand.safeParse({ ...base, tracking_url_template: "https://track.example.com/" }).success).toBe(false)
  expect(trackingLink("https://t.example/{awb}", "AB 12")).toBe("https://t.example/AB%2012")
 })
 it("blocks Delhivery booking for own-courier orders", () => {
  expect(() => assertHashCourier({ courier_mode: "own" })).toThrow()
  expect(() => assertHashCourier({ courier_mode: "hash" })).not.toThrow()
  expect(COURIER_TERMS_VERSION).toMatch(/own-courier/)
 })
})

describe("order email", () => {
 it("escapes content and states the next step for own-courier orders", () => {
  const mail = orderEmail({ order_id: "order_1", total_paise: 129900, net_paise: 110000, sales_channel: "b2b", courier_mode: "own", delivery_kind: "product" }, [{ title: "<b>Mouse</b>", quantity: 2 }], { name: "Acme", courier_details: { courier_name: "DTDC", dispatch_days: 1 } })
  expect(mail.subject).toContain("order_1")
  expect(mail.html).toContain("&lt;b&gt;Mouse&lt;/b&gt;")
  expect(mail.html).not.toContain("<b>Mouse</b>")
  expect(mail.text).toContain("DTDC")
  expect(mail.text).toContain("B2B")
 })
 it("limits notification emails to five valid addresses", () => {
  expect(notificationCommand.safeParse({ action: "notification_settings", vendor_id: "v", emails: ["a@b.co"] }).success).toBe(true)
  expect(notificationCommand.safeParse({ action: "notification_settings", vendor_id: "v", emails: ["nope"] }).success).toBe(false)
  expect(notificationCommand.safeParse({ action: "notification_settings", vendor_id: "v", emails: Array(6).fill("a@b.co") }).success).toBe(false)
 })
})
