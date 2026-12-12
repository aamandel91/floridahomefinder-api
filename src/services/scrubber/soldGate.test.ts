/**
 * Unit tests for sold listing helpers + inquiry caps.
 * Run: node --import tsx/esm --test src/services/scrubber/soldGate.test.ts
 */
import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  capInquiryResponse,
  clampInquiryPagination,
  CURRENT_INQUIRY_MAX_RESULTS,
  applySoldGateToListing,
  applySoldPriceGateToHistory,
  clampSoldInquiryPagination,
  filterGuestSoldListings,
  isOwnListing,
  isSoldListing,
  resetOwnAgentIdsCache,
  SOLD_INQUIRY_MAX_RESULTS,
  stripSoldAdvertising,
} from './soldGate.js'

describe('soldGate', () => {
  beforeEach(() => {
    resetOwnAgentIdsCache()
    process.env['OWN_LISTING_AGENT_IDS'] = '111,222'
    process.env['REPLIERS_AGENT_ID'] = '0'
  })

  it('detects closed / sold listings', () => {
    assert.equal(isSoldListing({ standardStatus: 'Closed' }), true)
    assert.equal(isSoldListing({ lastStatus: 'Sld', status: 'U' }), true)
    assert.equal(isSoldListing({ status: 'A', standardStatus: 'Active' }), false)
  })

  it('detects own listings by agent id', () => {
    resetOwnAgentIdsCache()
    assert.equal(
      isOwnListing({ agents: [{ agentId: 111 }] }),
      true
    )
    assert.equal(
      isOwnListing({ agents: [{ agentId: 999 }] }),
      false
    )
  })

  it('stripSoldAdvertising is a no-op after gate removal', () => {
    const listing = stripSoldAdvertising({
      standardStatus: 'Closed',
      soldPrice: '750000',
      soldDate: '2024-06-01',
      listPrice: '775000',
      images: ['a.jpg', 'b.jpg'],
      address: {
        streetNumber: '123',
        streetName: 'Main',
        city: 'Boca Raton',
        state: 'FL',
        zip: '33432',
      },
      agents: [{ agentId: 999 }],
      map: { latitude: '26.3', longitude: '-80.1', point: 'x' },
    } as any)
    assert.equal(listing.soldPrice, '750000')
    assert.equal(listing.soldDate, '2024-06-01')
    assert.deepEqual(listing.images, ['a.jpg', 'b.jpg'])
    assert.equal(listing.address?.streetNumber, '123')
    assert.equal(listing.soldOwnershipRestricted, undefined)
  })

  it('keeps own sold prices public for guests', () => {
    resetOwnAgentIdsCache()
    const listing = applySoldGateToListing(
      {
        standardStatus: 'Closed',
        soldPrice: '750000',
        soldDate: '2024-06-01',
        daysOnMarket: '18',
        images: ['a.jpg'],
        agents: [{ agentId: '111' }],
        address: { streetNumber: '123', city: 'Boca Raton' },
      } as any,
      false
    )
    assert.equal(listing.soldPrice, '750000')
    assert.equal(listing.soldDate, '2024-06-01')
    assert.equal(listing.daysOnMarket, '18')
    assert.deepEqual(listing.images, ['a.jpg'])
    assert.equal(listing.soldRequiresRegistration, undefined)
  })

  it('does not filter non-own solds from guest search arrays', () => {
    resetOwnAgentIdsCache()
    const { listings, soldRequiresRegistration, removed } =
      filterGuestSoldListings(
        [
          {
            standardStatus: 'Closed',
            soldOwnershipRestricted: true,
            soldPrice: '!scrubbed!',
          },
          {
            standardStatus: 'Closed',
            soldPrice: '100',
            agents: [{ agentId: 111 }],
          },
          { standardStatus: 'Active', listPrice: '200' },
        ],
        false
      )
    assert.equal(removed, 0)
    assert.equal(soldRequiresRegistration, false)
    assert.equal(listings.length, 3)
  })

  it('keeps non-own solds for registered users', () => {
    const result = filterGuestSoldListings(
      [
        {
          standardStatus: 'Closed',
          soldPrice: '100',
          agents: [{ agentId: 999 }],
        },
        {
          standardStatus: 'Closed',
          soldPrice: '200',
          agents: [{ agentId: 111 }],
        },
      ],
      true
    )
    assert.equal(result.removed, 0)
    assert.equal(result.listings.length, 2)
  })

  it('leaves history sold prices intact', () => {
    const item = applySoldPriceGateToHistory(
      {
        lastStatus: 'Sld',
        soldPrice: 450000,
        soldDate: '2024-05-01',
        daysOnMarket: '31',
      } as {
        lastStatus: string
        soldPrice: number
        soldDate: string
        daysOnMarket: string
        soldRequiresRegistration?: boolean
      },
      false
    )
    assert.equal(item.soldPrice, 450000)
    assert.equal(item.soldDate, '2024-05-01')
    assert.equal(item.daysOnMarket, '31')
    assert.equal(item.soldRequiresRegistration, undefined)
  })

  it('clamps sold inquiry pagination to 500 total', () => {
    assert.deepEqual(
      clampSoldInquiryPagination({ pageNum: 1, resultsPerPage: 48 }),
      { pageNum: 1, resultsPerPage: 48 }
    )
    assert.deepEqual(
      clampSoldInquiryPagination({ pageNum: 11, resultsPerPage: 48 }),
      { pageNum: 11, resultsPerPage: 20 }
    )
    assert.equal(
      clampSoldInquiryPagination({ pageNum: 12, resultsPerPage: 48 }),
      null
    )
    assert.equal(SOLD_INQUIRY_MAX_RESULTS, 500)
  })

  it('truncates current inquiries at 2,500 without serving later pages', () => {
    assert.deepEqual(
      clampInquiryPagination({ pageNum: 5, resultsPerPage: 500 }, CURRENT_INQUIRY_MAX_RESULTS),
      { pageNum: 5, resultsPerPage: 500 },
    )
    assert.equal(
      clampInquiryPagination({ pageNum: 6, resultsPerPage: 500 }, CURRENT_INQUIRY_MAX_RESULTS),
      null,
    )
  })

  it('keeps the aggregate count and caps pages at the inquiry limit', () => {
    assert.deepEqual(
      capInquiryResponse(
        { count: 9000, numPages: 18, pageSize: 500 },
        CURRENT_INQUIRY_MAX_RESULTS,
      ),
      { count: 9000, numPages: 5, pageSize: 500 },
    )
  })

  it('registered users see own sold prices', () => {
    const listing = applySoldGateToListing(
      {
        standardStatus: 'Closed',
        soldPrice: '750000',
        agents: [{ agentId: 111 }],
        images: ['a.jpg'],
      },
      true
    )
    assert.equal(listing.soldPrice, '750000')
    assert.deepEqual(listing.images, ['a.jpg'])
  })

  it('guests can browse another participant sold listing', () => {
    const listing = applySoldGateToListing(
      {
        standardStatus: 'Closed',
        soldPrice: '750000',
        agents: [{ agentId: 999 }],
      } as {
        standardStatus: string
        soldPrice: string
        agents: { agentId: number }[]
        soldOwnershipRestricted?: boolean
      },
      false
    )
    assert.equal(listing.soldPrice, '750000')
    assert.equal(listing.soldOwnershipRestricted, undefined)
  })
})
