import mongoose from 'mongoose'

import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { dayKeyET } from './repeatView.js'
import { emitLeadEvent } from './leadEvents.js'
import { listingLink } from './suresendEventDetails.js'

/**
 * Listing-view event store (Zillow-parity foundation).
 *
 * Every logged-in property view is appended here with MLS, zip, sale/rental
 * flag and timestamp. All view-based rules (repeat views, Specific Home
 * Interest, Browsing New Area, Viewing Rentals) read from this one log.
 */

export const DAY_MS = 24 * 60 * 60 * 1000

export async function recordViewEvent(input: {
  userId: string
  email: string
  mlsNumber: string
  zip?: string
  forRent?: boolean
  label?: string
  condition?: string
  viewedAt?: Date
}): Promise<void> {
  const viewedAt = input.viewedAt ?? new Date()
  await LeadViewEventModel.create({
    userId: new mongoose.Types.ObjectId(input.userId),
    email: input.email.trim().toLowerCase(),
    mlsNumber: input.mlsNumber,
    ...(input.zip ? { zip: input.zip } : {}),
    forRent: input.forRent === true,
    ...(input.label ? { label: input.label } : {}),
    ...(input.condition ? { condition: input.condition } : {}),
    day: dayKeyET(viewedAt),
    viewedAt,
  })
  void emitLeadEvent({
    kind: 'lead.property_view',
    email: input.email,
    property: { mlsNumber: input.mlsNumber, address: input.label, url: listingLink(input.mlsNumber) },
    data: { forRent: input.forRent === true, ...(input.zip ? { zip: input.zip } : {}) },
  })
}

/** Views of one listing by one lead since `since` (inclusive). */
export async function countViewsSince(input: {
  userId: string
  mlsNumber: string
  since: Date
}): Promise<number> {
  return LeadViewEventModel.countDocuments({
    userId: new mongoose.Types.ObjectId(input.userId),
    mlsNumber: input.mlsNumber,
    viewedAt: { $gte: input.since },
  })
}

/** Views of one listing by one lead on one ET day. */
export async function countViewsOnDay(input: {
  userId: string
  mlsNumber: string
  day: string
}): Promise<number> {
  return LeadViewEventModel.countDocuments({
    userId: new mongoose.Types.ObjectId(input.userId),
    mlsNumber: input.mlsNumber,
    day: input.day,
  })
}

/** Distinct listings a lead viewed in one zip since `since`. */
export async function countDistinctListingsInZipSince(input: {
  userId: string
  zip: string
  since: Date
}): Promise<number> {
  const mlsNumbers = await LeadViewEventModel.distinct('mlsNumber', {
    userId: new mongoose.Types.ObjectId(input.userId),
    zip: input.zip,
    viewedAt: { $gte: input.since },
  })
  return mlsNumbers.length
}

/** True when the lead has any recorded view in this zip before `before`. */
export async function hasViewsInZipBefore(input: {
  userId: string
  zip: string
  before: Date
}): Promise<boolean> {
  const existing = await LeadViewEventModel.exists({
    userId: new mongoose.Types.ObjectId(input.userId),
    zip: input.zip,
    viewedAt: { $lt: input.before },
  })
  return existing != null
}

/** Distinct listings with one of these conditions a lead viewed since `since`, newest first. */
export async function listingsViewedWithConditionSince(input: {
  userId: string
  conditions: readonly string[]
  since: Date
}): Promise<Array<{ mlsNumber: string; label?: string }>> {
  const rows = await LeadViewEventModel.aggregate<{ _id: string; label?: string; last: Date }>([
    {
      $match: {
        userId: new mongoose.Types.ObjectId(input.userId),
        condition: { $in: [...input.conditions] },
        forRent: { $ne: true },
        viewedAt: { $gte: input.since },
      },
    },
    { $group: { _id: '$mlsNumber', label: { $last: '$label' }, last: { $max: '$viewedAt' } } },
    { $sort: { last: -1 } },
    { $limit: 20 },
  ])
  return rows.map((r) => ({ mlsNumber: r._id, ...(r.label ? { label: r.label } : {}) }))
}
