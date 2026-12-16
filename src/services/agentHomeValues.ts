/**
 * Home value alerts an agent sets up for a lead from the SureSend widget:
 * the lead gets the home value email now and, if chosen, an update every
 * two weeks (the same emails as a sign-up on the website's home value page).
 */
import mongoose from 'mongoose'
import {
  HomeValueSubscriptionModel,
  type IHomeValueAddress,
  type IHomeValueDetails,
  type IHomeValueSubscription,
} from '../models/HomeValueSubscription.js'
import { subscribeHomeValue } from './homeValueSubscription.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import { findPersonIdByEmail } from './suresend.js'
import { logger } from './instances.js'
import { ApiError } from '../lib/errors.js'
import type { AgentContext } from './agentSearches.js'
import { addressLine, splitStreetLine } from './homeValueAddress.js'

export type AgentHomeValueRow = {
  id: string
  address: string
  value: number | null
  low: number | null
  high: number | null
  biweekly: boolean
  lastSentAt?: Date
  nextSendAt?: Date
  createdAt?: Date
}

const normEmail = (v: string) => v.trim().toLowerCase()
const text = (v: unknown, max = 120) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined
const num = (v: unknown) => {
  const n = Number(v)
  return v != null && v !== '' && Number.isFinite(n) && n > 0 ? n : undefined
}

const coord = (v: unknown) => {
  const n = Number(v)
  return v != null && v !== '' && Number.isFinite(n) && n !== 0 ? n : undefined
}

function toRow(sub: IHomeValueSubscription): AgentHomeValueRow {
  const biweekly = sub.biweeklyOptIn === true
  return {
    id: String(sub._id),
    address: addressLine(sub.address),
    value: sub.lastValue ?? null,
    low: sub.lastLow ?? null,
    high: sub.lastHigh ?? null,
    biweekly,
    lastSentAt: sub.lastSentAt,
    ...(biweekly ? { nextSendAt: sub.nextSendAt } : {}),
    createdAt: sub.createdAt,
  }
}

/** The lead's active home value alerts, newest first. */
export async function listAgentHomeValues(email: string): Promise<AgentHomeValueRow[]> {
  const docs = await HomeValueSubscriptionModel.find({ email: normEmail(email), status: 'active' })
    .sort({ createdAt: -1 })
    .limit(50)
  return docs.map(toRow)
}

export async function createAgentHomeValue(
  ctx: AgentContext,
  body: Record<string, unknown>,
): Promise<AgentHomeValueRow> {
  const email = normEmail(ctx.email)
  const line = text(body['address'])
  if (!line) throw new ApiError('Pick the home address first', { status: 400 })
  const address: IHomeValueAddress = {
    ...splitStreetLine(line),
    unitNumber: text(body['unit'], 20),
    city: text(body['city'], 60),
    zip: text(body['zip'], 10),
    state: 'FL',
    fullText: text(body['fullAddress'], 200) || line,
  }
  const details: IHomeValueDetails = {
    numBedrooms: num(body['beds']),
    numBathrooms: num(body['baths']),
    sqft: num(body['sqft']),
    yearBuilt: num(body['yearBuilt']),
  }
  const biweekly = body['biweekly'] !== false
  const personId = await findPersonIdByEmail(email).catch(() => null)

  let subscriptionId: string
  try {
    ;({ subscriptionId } = await subscribeHomeValue({
      email,
      name: ctx.fullName,
      phone: ctx.phone,
      address,
      details,
      lat: coord(body['lat']),
      long: coord(body['long']),
      suresendLeadId: personId || undefined,
      sendInitialEmail: true,
      biweeklyOptIn: biweekly,
    }))
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (msg === 'NO_COMPS') throw new ApiError('Not enough recent sales nearby to value this home.', { status: 422 })
    if (msg === 'GEOCODE_FAILED') throw new ApiError('Could not find this address on the map.', { status: 422 })
    if (msg === 'INVALID_ADDRESS') throw new ApiError('Pick the home address first', { status: 400 })
    throw err
  }

  const sub = await HomeValueSubscriptionModel.findById(subscriptionId)
  if (!sub) throw new Error('Home value alert was not saved')
  const row = toRow(sub)
  const value = row.value ? `$${Math.round(row.value).toLocaleString('en-US')}` : 'an estimate'
  await trackLeadActivitySafe({
    // Note only: the lead did not do anything, so no lead event.
    email,
    ruusterEvent: 'lead.home_value_created',
    note: {
      subject: `Home value alerts set up by ${ctx.agentName || 'an agent'}: ${row.address}`,
      body: `${ctx.agentName || 'An agent'} emailed this lead a home value report for ${row.address} (${value})${
        biweekly ? ', with an update every two weeks' : ', one time only'
      }.`,
    },
    metadata: { subscriptionId, createdBy: 'agent' },
  })
  return row
}

/** Stop a lead's home value alert. Only rows with the lead's email. */
export async function stopAgentHomeValue(ctx: AgentContext, id: string): Promise<boolean> {
  if (!mongoose.isValidObjectId(id)) return false
  const sub = await HomeValueSubscriptionModel.findOne({ _id: id, email: normEmail(ctx.email) })
  if (!sub) return false
  if (sub.status === 'active') {
    sub.status = 'unsubscribed'
    sub.unsubscribedAt = new Date()
    await sub.save()
    logger.info({ data: { id, agent: ctx.agentName } }, '[AgentHomeValues] stopped by agent')
  }
  return true
}
