/**
 * GUARD (Andy, 2026-12-16): commercial listings never show on the site.
 * Do not weaken, skip or delete these tests to get a build green; fix the
 * cause. See CLAUDE.md "Protected: no commercial listings".
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  applyExcludedPropertyTypes,
  EXCLUDED_PROPERTY_TYPES,
  isCommercialListing,
  isExcludedPropertyType,
  scrubExcludedPropertyTypes,
} from './excludedPropertyTypes.js'

const src = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('lists the MLS commercial property types', () => {
  assert.deepEqual([...EXCLUDED_PROPERTY_TYPES], [
    'Commercial Sale',
    'Commercial Lease',
    'Business Opportunity',
  ])
})

test('detects commercial types case-insensitively; homes and land pass', () => {
  assert.equal(isExcludedPropertyType('Commercial Sale'), true)
  assert.equal(isExcludedPropertyType(['commercial lease']), true)
  assert.equal(isExcludedPropertyType('Business Opportunity'), true)
  for (const t of ['Residential', 'Residential Lease', 'Residential Income', 'Land']) {
    assert.equal(isExcludedPropertyType(t), false, t)
  }
  assert.equal(isExcludedPropertyType(undefined), false)
  assert.equal(isCommercialListing({ details: { propertyType: 'Commercial Sale' } }), true)
  assert.equal(isCommercialListing({ details: { propertyType: 'Residential' } }), false)
  assert.equal(isCommercialListing(null), false)
})

test('adds not: exclusions and keeps positive values (so commercial-only asks return 0)', () => {
  const none: Record<string, unknown> = {}
  applyExcludedPropertyTypes(none)
  assert.deepEqual(none['propertyType'], [
    'not:Commercial Sale',
    'not:Commercial Lease',
    'not:Business Opportunity',
  ])

  const rent: Record<string, unknown> = { propertyType: 'Residential Lease' }
  applyExcludedPropertyTypes(rent)
  assert.deepEqual(rent['propertyType'], [
    'Residential Lease',
    'not:Commercial Sale',
    'not:Commercial Lease',
    'not:Business Opportunity',
  ])

  const commercialOnly: Record<string, unknown> = { propertyType: ['Commercial Sale'] }
  applyExcludedPropertyTypes(commercialOnly)
  assert.ok((commercialOnly['propertyType'] as string[]).includes('not:Commercial Sale'))

  // Idempotent.
  applyExcludedPropertyTypes(none)
  assert.equal((none['propertyType'] as string[]).length, 3)
})

test('scrubs commercial rows and propertyType aggregate buckets', () => {
  const body = {
    aggregates: {
      details: {
        propertyType: { Residential: 10, Land: 2, 'Commercial Sale': 3, 'Business Opportunity': 1 },
      },
    },
    listings: [
      { mlsNumber: 'A', details: { propertyType: 'Residential' } },
      { mlsNumber: 'B', details: { propertyType: 'Commercial Lease' } },
      { mlsNumber: 'C', details: { propertyType: 'Land' } },
    ],
  }
  scrubExcludedPropertyTypes(body)
  assert.deepEqual(body.aggregates.details.propertyType, { Residential: 10, Land: 2 })
  assert.deepEqual(body.listings.map((l) => l.mlsNumber), ['A', 'C'])
})

test('wiring: every Repliers /listings search adds the rule and scrubs the response', () => {
  const s = src('services/repliers/listings.ts')
  assert.match(s, /applyExcludedPropertyTypes\(rewritten\)/)
  assert.match(s, /scrubExcludedPropertyTypes\(response\)/)
})

test('wiring: listing page 404s and similar homes drop commercial', () => {
  const s = src('services/listings.ts')
  assert.match(s, /if \(isCommercialListing\(listing\)\) \{[\s\S]{0,200}throw new ApiError\('Not found'/)
  assert.match(s, /if \(isCommercialListing\(item\)\) return false/)
})

test('wiring: Elasticsearch copy never stores or returns commercial', () => {
  const s = src('services/elasticsearch/listings.ts')
  assert.match(s, /COMMERCIAL_MUST_NOT = \{\s*terms: \{ 'details\.propertyType': \[\.\.\.EXCLUDED_PROPERTY_TYPES\] \}/)
  // Sitemap slugs, sitemap rows, slug lookup, and the shared search query
  // (list, map pins, price histogram, typeahead).
  assert.equal((s.match(/^\s*COMMERCIAL_MUST_NOT,$/gm) ?? []).length, 4)
  // upsertListing + bulkUpsert delete commercial rows.
  assert.equal((s.match(/isCommercialListing\(listing\)/g) ?? []).length, 2)
})

test('wiring: webhook listing alerts skip commercial', () => {
  const s = src('services/listingAlerts.ts')
  assert.match(s, /if \(isCommercialListing\(listing\)\) return/)
})

test('wiring: the sold sitemap index purges commercial rows saved before the rule', () => {
  const s = src('services/soldListingIndex.ts')
  assert.match(s, /const commercialPurged = await purgeCommercialRows\(state\)/)
  assert.match(s, /SoldListingIndexModel\.deleteMany\(\{ _id: \{ \$in: ids \} \}\)/)
  const r = src('services/repliers/listings.ts')
  // The lookup returns MLS numbers only, never listing rows.
  assert.match(r, /fields: 'mlsNumber',/)
  assert.match(r, /return new Set\(\(response\.listings \?\? \[\]\)\.map\(\(l\) => l\.mlsNumber\)\)/)
})
