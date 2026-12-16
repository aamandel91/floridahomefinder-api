import assert from 'node:assert/strict'
import { buildRoomPremium, ppsfGroupFrom } from './roomPremiums.js'

const g = (count: number, medPricePerSqft: number) => ({ count, medPricePerSqft })

// Hollywood kitchen, live 2026-12-15 (size bands <1500, 1500-2199, 2200-2999, 3000+)
const hollywood = buildRoomPremium([
  { updated: g(11, 420), other: g(37, 368) },
  { updated: g(19, 444), other: g(18, 316) },
  { updated: g(8, 430), other: g(5, 271) },
  { updated: g(2, 505), other: g(1, 754) }, // too few: skipped
])
assert.deepEqual(hollywood, { pctMore: 35, updatedCount: 38, otherCount: 60 })

// Weston kitchen: only one band has 5+ in each group, 8 vs 13 sales -> too few
assert.equal(
  buildRoomPremium([
    { updated: g(2, 444), other: g(3, 408) },
    { updated: g(8, 422), other: g(13, 372) },
    { updated: g(14, 383), other: g(4, 350) },
    { updated: g(15, 424), other: g(1, 304) },
  ]),
  null,
)

// Missing stats are skipped
assert.equal(buildRoomPremium([{ updated: { count: 40 }, other: g(63, 353) }]), null)
assert.equal(buildRoomPremium([]), null)

// Parses the Repliers answer shape
assert.deepEqual(ppsfGroupFrom({ count: 21, statistics: { sqft: { medPriceLow: 379 } } }), { count: 21, medPricePerSqft: 379 })
assert.deepEqual(ppsfGroupFrom({}), { count: undefined, medPricePerSqft: undefined })

console.log('roomPremiums.test.ts: all assertions passed')
