/**
 * Open house sign-in follow-ups (Andy 2026-12-17).
 *
 * - A contact another agent already has stays with that agent: a SureSend
 *   note @mentions that agent, and they get a text that their lead walked
 *   into the open house.
 * - A contact from the Do Not Contact pond goes to the host like any pond
 *   (signing the sheet is their consent again); a note records why.
 * - The visitor gets a thank-you email from their agent: the home they
 *   toured, a private-showing link and similar homes (price drops called
 *   out). The home is saved to their site account, so the saved-home alerts
 *   email them if its price drops or it goes under contract.
 *   Admin switch: openHouseThankYou.
 */
import { tenant as backendTenant } from '../config/tenant.config.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { RplStatus } from '../types/repliers.js'
import type { RplListingsSearchDto } from '../validate/listings.js'
import { emailEnabled } from './emailSwitches.js'
import { unsubscribeAllUrl } from './emailUnsubscribe.js'
import { agentForRecipient } from './emailAgent.js'
import { brandEmail, button, esc, homeCard, paragraph, sectionTitle } from './emailLayout.js'
import { listingsService, logger, sendgridService } from './instances.js'
import { savedHomesStopUrl } from './savedHomeAlerts.js'
import { sendSms } from './sms.js'
import {
  createNoteForPerson,
  mentionHtml,
  openHouseVisitorHasAgent,
  type SureSendLeadInput,
  type SureSendUser,
} from './suresend.js'
import type { OpenHouseRouting } from './suresendLeadDefaults.js'
import { agentPhoneFor, sureSendUsers } from './tourRequestText.js'

const SIMILAR_MAX = 4

export type VisitorHome = {
  mlsNumber: string
  boardId?: number
  price?: number
  originalPrice?: number
  addressLine: string
  cityLine: string
  details: string
  imageUrl?: string
  status?: string
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** Pure: the card facts for a Repliers listing. Exported for tests. */
export function toVisitorHome(raw: Record<string, unknown>): VisitorHome | null {
  const mlsNumber = String(raw['mlsNumber'] || '')
  if (!mlsNumber) return null
  const a = (raw['address'] || {}) as Record<string, unknown>
  const street = [a['streetNumber'], a['streetDirectionPrefix'] || a['streetDirection'], a['streetName'], a['streetSuffix']]
    .filter(Boolean)
    .map(String)
  const unit = a['unitNumber'] || a['unitNum']
  if (unit) street.push(`#${unit}`)
  const d = (raw['details'] || {}) as Record<string, unknown>
  const plural = (n: unknown, one: string, many: string) => `${n} ${Number(n) === 1 ? one : many}`
  const sqft = num(d['sqft'])
  const first = Array.isArray(raw['images']) ? raw['images'][0] : undefined
  return {
    mlsNumber,
    boardId: num(raw['boardId']),
    price: num(raw['listPrice']),
    originalPrice: num(raw['originalPrice']),
    addressLine: street.join(' ') || `Listing ${mlsNumber}`,
    cityLine: [[a['city'], a['state']].filter(Boolean).map(String).join(', '), a['zip']].filter(Boolean).map(String).join(' '),
    details: [
      d['numBedrooms'] ? plural(d['numBedrooms'], 'Bed', 'Beds') : '',
      d['numBathrooms'] ? plural(d['numBathrooms'], 'Bath', 'Baths') : '',
      sqft ? `${sqft.toLocaleString('en-US')} Sq Ft` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    imageUrl:
      typeof first === 'string' ? (first.startsWith('http') ? first : `https://cdn.repliers.io/${first}?class=medium`) : undefined,
    status: typeof raw['standardStatus'] === 'string' ? (raw['standardStatus'] as string) : undefined,
  }
}

const money = (n?: number) => (n ? `$${Math.round(n).toLocaleString('en-US')}` : '')

/** "Price dropped $30,000" when the list price is below the original. */
export function priceDropLine(home: Pick<VisitorHome, 'price' | 'originalPrice'>): string | undefined {
  if (!home.price || !home.originalPrice || home.originalPrice <= home.price) return undefined
  return `Price dropped ${money(home.originalPrice - home.price)}`
}

function visitorName(input: SureSendLeadInput): string {
  return (
    input.name?.trim() ||
    [input.firstName, input.lastName].filter((s) => s?.trim()).join(' ').trim() ||
    input.email
  )
}

function userName(u: SureSendUser | undefined, fallback: string): string {
  return u ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || fallback : fallback
}

/** Pure: the note + text for the agent who already has the contact. Exported for tests. */
export function buildKeptAgentAlert(opts: {
  visitor: string
  phone?: string
  email: string
  home: string
  hostName: string
  agent: { id: string; email?: string; name: string }
}) {
  const subject = `Open house visit — ${opts.home}`
  const html = [
    `<p>${mentionHtml(opts.agent)} your lead ${esc(opts.visitor)} signed in at the open house at ${esc(opts.home)}, hosted by ${esc(opts.hostName)}.</p>`,
    `<p>They stay assigned to you.</p>`,
  ].join('')
  const text = [
    `Heads up: your lead ${opts.visitor} just signed in at the open house at ${opts.home}, hosted by ${opts.hostName}.`,
    [opts.phone?.trim(), opts.email].filter(Boolean).join(' · '),
    'They stay assigned to you.',
  ]
    .filter(Boolean)
    .join('\n')
  return { subject, html, text }
}

async function notifyAgents(
  input: SureSendLeadInput,
  personId: string,
  routing: OpenHouseRouting,
): Promise<void> {
  if (!routing.keptAgentId && !routing.fromDncPond) return
  const users = await sureSendUsers().catch(() => [] as SureSendUser[])
  const host = users.find((u) => u.id === input.hostAgentUserId)
  const hostName = userName(host, 'a teammate')
  const home = input.propertyAddress?.trim() || (input.mlsNumber ? `MLS ${input.mlsNumber}` : 'a home')
  const visitor = visitorName(input)

  if (routing.keptAgentId) {
    const kept = users.find((u) => u.id === routing.keptAgentId)
    const alert = buildKeptAgentAlert({
      visitor,
      phone: input.phone,
      email: input.email,
      home,
      hostName,
      agent: { id: routing.keptAgentId, email: kept?.email, name: userName(kept, 'agent') },
    })
    await createNoteForPerson(personId, alert.subject, alert.html, true)
    const phone = await agentPhoneFor(routing.keptAgentId, { fallback: false })
    if (!phone) {
      logger.warn({ data: { agent: routing.keptAgentId } }, '[OpenHouse] lead owner has no phone; text skipped')
      return
    }
    const sent = await sendSms(phone, alert.text)
    if ('reason' in sent) logger.warn({ data: { reason: sent.reason } }, '[OpenHouse] lead owner text not sent')
    return
  }

  // Out of the Do Not Contact pond: record why they may be contacted again.
  await createNoteForPerson(
    personId,
    `Open house sign-in — out of the DNC pond`,
    `<p>${esc(visitor)} signed in at the open house at ${esc(home)} (host: ${esc(hostName)}) and agreed on the sign-in sheet to be called, texted and emailed. They were moved from the Do Not Contact pond to ${esc(hostName)}.</p>`,
    true,
  )
}

async function fetchListing(mlsNumber: string): Promise<Record<string, unknown> | null> {
  const result = (await listingsService.search({
    mlsNumber: [mlsNumber],
    status: [RplStatus.A, RplStatus.U],
    resultsPerPage: 1,
    listings: true,
  } as RplListingsSearchDto)) as { listings?: Record<string, unknown>[] }
  return result.listings?.[0] ?? null
}

async function similarHomes(home: VisitorHome): Promise<VisitorHome[]> {
  if (!home.boardId) return []
  try {
    const result = (await listingsService.similar({
      propertyId: home.mlsNumber,
      boardId: [home.boardId],
      app_state: { user: {} },
    } as never)) as { similar?: Record<string, unknown>[] }
    return (result.similar || [])
      .map(toVisitorHome)
      .filter((h): h is VisitorHome => !!h && h.mlsNumber !== home.mlsNumber && (!h.status || h.status === 'Active'))
      .slice(0, SIMILAR_MAX)
  } catch (err) {
    logger.warn({ err, data: { mlsNumber: home.mlsNumber } }, '[OpenHouse] similar homes failed')
    return []
  }
}

/** Save the toured home to the visitor's site account so price-drop alerts cover it. */
async function saveHomeForAlerts(input: SureSendLeadInput, home: VisitorHome): Promise<void> {
  const email = input.email.trim().toLowerCase()
  const existing = await SiteUserModel.findOne({ email }).select('favorites').lean()
  const favorite = {
    mlsNumber: home.mlsNumber,
    address: [home.addressLine, home.cityLine].filter(Boolean).join(', '),
    price: home.price,
    boardId: home.boardId,
    savedAt: new Date().toISOString(),
    alertPrice: home.price,
    alertStatus: home.status || 'Active',
    source: 'open_house',
  }
  if (!existing) {
    await SiteUserModel.create({
      email,
      name: visitorName(input) !== input.email ? visitorName(input) : undefined,
      phone: input.phone || undefined,
      favorites: [favorite],
      searchHistory: [],
    })
    return
  }
  const favs = (existing.favorites || []) as Array<{ mlsNumber?: string }>
  if (favs.some((f) => f?.mlsNumber === home.mlsNumber)) return
  await SiteUserModel.updateOne({ _id: existing._id }, { $push: { favorites: favorite } })
}

/** Pure: the thank-you email. Exported for tests and the sample render. */
export function buildThankYouEmail(opts: {
  firstName?: string
  home: VisitorHome
  similar: VisitorHome[]
  visitedOn: string
  siteUrl: string
  domainDisplay: string
  /** False for visitors with their own agent: no saved-home alerts (Andy 2026-12-17). */
  savedForAlerts?: boolean
}) {
  const site = opts.siteUrl.replace(/\/$/, '')
  const saved = opts.savedForAlerts !== false
  const url = (mls: string) => `${site}/listing/${encodeURIComponent(mls)}`
  const hi = opts.firstName ? `Hi ${esc(opts.firstName)},` : 'Hi,'
  const h = opts.home
  const cards = opts.similar
    .map((s) =>
      homeCard({
        url: url(s.mlsNumber),
        imageUrl: s.imageUrl,
        kicker: priceDropLine(s),
        headline: money(s.price) || s.addressLine,
        details: s.details,
        addressLine: s.addressLine,
        cityLine: s.cityLine,
      }),
    )
    .join('')
  const body = [
    paragraph(`${hi} thanks for stopping by the open house on ${esc(opts.visitedOn)}. Here’s the home you toured, all in one place.`),
    homeCard({
      url: url(h.mlsNumber),
      imageUrl: h.imageUrl,
      goldBadges: ['You visited'],
      kicker: priceDropLine(h),
      headline: money(h.price) || h.addressLine,
      details: h.details,
      addressLine: h.addressLine,
      cityLine: h.cityLine,
      buttonLabel: 'See photos and details',
    }),
    saved ? paragraph('We saved it for you. We’ll email you if the price drops or it goes under contract.') : '',
    `<div style="margin:6px 0 24px;">${button('Book a private showing', `${url(h.mlsNumber)}#contact-form`)}</div>`,
    cards ? sectionTitle('Similar homes you may like') + cards : '',
  ].join('')
  const text = [
    `${opts.firstName ? `Hi ${opts.firstName},` : 'Hi,'} thanks for stopping by the open house on ${opts.visitedOn}.`,
    `${h.addressLine}, ${h.cityLine}${h.price ? ` · ${money(h.price)}` : ''}${h.details ? ` · ${h.details}` : ''}`,
    url(h.mlsNumber),
    ...(saved ? ['We saved it for you. We’ll email you if the price drops or it goes under contract.'] : []),
    `Book a private showing: ${url(h.mlsNumber)}#contact-form`,
    ...(opts.similar.length
      ? ['Similar homes you may like:', ...opts.similar.map((s) => `${money(s.price)} ${s.addressLine}, ${s.cityLine}\n${url(s.mlsNumber)}`)]
      : []),
  ].join('\n\n')
  return {
    subject: `Thanks for visiting ${h.addressLine}`,
    headline: `Thanks for visiting ${h.addressLine}`,
    body,
    text,
    why: `You get this because you signed in at an open house on ${opts.domainDisplay}’s sign-in sheet.`,
  }
}

export async function sendOpenHouseThankYou(input: SureSendLeadInput, now = new Date()): Promise<void> {
  if (!input.mlsNumber) return
  if (!(await emailEnabled('openHouseThankYou'))) return
  const email = input.email.trim().toLowerCase()
  const user = await SiteUserModel.findOne({ email }).select('emailOptOut').lean()
  if (user?.emailOptOut) return

  const raw = await fetchListing(input.mlsNumber)
  const home = raw ? toVisitorHome(raw) : null
  if (!home) return
  // Visitors with their own agent get this one email, nothing ongoing.
  const savedForAlerts = !openHouseVisitorHasAgent(input)
  const [similar] = await Promise.all([
    similarHomes(home),
    savedForAlerts
      ? saveHomeForAlerts(input, home).catch((err) =>
          logger.error({ err, data: { mlsNumber: home.mlsNumber } }, '[OpenHouse] save home failed'),
        )
      : undefined,
  ])

  const { siteUrl, domainDisplay } = backendTenant.brand
  const firstName = input.firstName?.trim() || input.name?.trim().split(/\s+/)[0]
  const visitedOn = now.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' })
  const msg = buildThankYouEmail({ firstName, home, similar, visitedOn, siteUrl, domainDisplay, savedForAlerts })
  const agent = await agentForRecipient(email)
  const html = brandEmail({
    agent,
    headline: msg.headline,
    preheader: `${home.addressLine}, plus ${similar.length ? 'similar homes' : 'a private showing link'}`,
    body: msg.body,
    why: msg.why,
    ...(savedForAlerts ? { stop: { url: savedHomesStopUrl(email), label: 'Stop saved-home alerts' } } : {}),
    unsubscribeAll: unsubscribeAllUrl(email),
  })
  await sendgridService.send({
    to: { email, name: firstName },
    fromName: agent.name,
    subject: msg.subject,
    html,
    text: msg.text,
    customArgs: { alertType: 'open-house-thank-you' },
  })
}

/** Everything after an open house sign-in lands in SureSend. Never throws. */
export async function afterOpenHouseSignIn(
  input: SureSendLeadInput,
  result: { personId: string; openHouse?: OpenHouseRouting },
): Promise<void> {
  const jobs = [
    result.openHouse ? notifyAgents(input, result.personId, result.openHouse) : Promise.resolve(),
    sendOpenHouseThankYou(input),
  ]
  for (const r of await Promise.allSettled(jobs)) {
    if (r.status === 'rejected') logger.error({ err: r.reason }, '[OpenHouse] follow-up failed')
  }
}
