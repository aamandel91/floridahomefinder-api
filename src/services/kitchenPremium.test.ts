import assert from 'node:assert/strict'
import { buildKitchenPremium, ppsfGroupFrom } from './kitchenPremium.js'

// Hollywood, live 2026-12-15: $440 (40 sales) vs $353 (63 sales)
assert.deepEqual(
  buildKitchenPremium({ count: 40, medPricePerSqft: 440 }, { count: 63, medPricePerSqft: 353 }),
  { updatedPricePerSqft: 440, updatedCount: 40, otherPricePerSqft: 353, otherCount: 63, pctMore: 25 },
)
// Too few rated sales in either group
assert.equal(buildKitchenPremium({ count: 14, medPricePerSqft: 440 }, { count: 63, medPricePerSqft: 353 }), null)
assert.equal(buildKitchenPremium({ count: 40, medPricePerSqft: 440 }, { count: 3, medPricePerSqft: 353 }), null)
// Missing stat
assert.equal(buildKitchenPremium({ count: 40 }, { count: 63, medPricePerSqft: 353 }), null)
// Parses the Repliers answer shape
assert.deepEqual(ppsfGroupFrom({ count: 21, statistics: { sqft: { medPriceLow: 379 } } }), { count: 21, medPricePerSqft: 379 })
assert.deepEqual(ppsfGroupFrom({}), { count: undefined, medPricePerSqft: undefined })

console.log('kitchenPremium.test.ts: all assertions passed')
