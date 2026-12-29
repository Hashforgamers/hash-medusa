import { isValidHandle } from "@medusajs/framework/utils"
import { productHandle } from "../product-handle"

test.each([
  ["Headshot Energy Drink", /^headshot-energy-drink-[0-9a-f]{8}$/],
  ["Headshot Energy Drink (", /^headshot-energy-drink-[0-9a-f]{8}$/],
  ["(New) Headshot - Energy Drink!", /^new-headshot-energy-drink-[0-9a-f]{8}$/],
  ["a".repeat(59) + " drink", /^a{59}-[0-9a-f]{8}$/],
  ["हेडशॉट", /^product-[0-9a-f]{8}$/],
])("%s gets a handle Medusa accepts", (title, expected) => {
  const handle = productHandle(title)
  expect(handle).toMatch(expected)
  expect(isValidHandle(handle)).toBe(true)
})
