import config from '../config.js'
import { tenant } from '../config/tenant.config.js'
import { ApiError } from '../lib/errors.js'
import { resolveProvidedName } from './suresendName.js'
import { submissionIdForLead } from './suresendSubmissionId.js'
import {
  CHATGPT_VISIT_NOTE_LINE,
  firstTouchUtmSourceFromLead,
  isChatGptUtmSource,
  preserveExistingCrmSourceForChatGptVisit,
  resolveSureSendPersonSource,
  SURESEND_SOURCE_CHATGPT,
} from './suresendCrmSource.js'
import {
  applyWebsitePageFieldPolicy,
  WEBSITE_LANDING_PAGE_FIELD,
} from './suresendWebsitePageFields.js'
import {
  mergeLeadRoutingFields,
  openHouseRouting,
  readPersonLeadRoutingState,
  shouldEnrollBuyerAutomation,
  type OpenHouseRouting,
  type PersonLeadRoutingState,
} from './suresendLeadDefaults.js'
import { DEFAULT_SITE_CONFIG, fallbackAgentEmail } from './siteConfig.js'
import { resolveReferralAgent } from './referralAgents.js'
import {
  personHasEmail,
  primaryEmail,
  readRelationships,
  phonesForUpdate,
  readPersonPhones,
  readTagNames,
  type PersonPhone,
} from './suresendPersonMatch.js'
import {
  enrichListing,
  listingEventMessage,
  listingFacts,
  sureSendProperty,
  type ListingSummary,
} from './suresendEventDetails.js'

const BASE_URL = 'https://api.suresend.ai/api/partner'
/** Wall clock per SureSend HTTP call — avoids hanging lead submits on a stuck socket. */
const SURESEND_REQUEST_TIMEOUT_MS = 8_000

export type SureSendUser = {
  id: string
  firstName: string
  lastName: string
  email?: string
  phone?: string
  role?: string
  roleType?: { id: string; name: string }
}

export type ViewedListing = {
  mlsNumber?: string
  address?: string
  price?: number
  propertyType?: string
  viewedAt?: string
}

export type SureSendLeadInput = {
  name?: string
  firstName?: string
  lastName?: string
  email: string
  phone?: string
  message?: string
  formType?: string
  source?: string
  tags?: string[]
  assignedUserId?: string
  /**
   * Open house host (SureSend user id). New contacts and contacts in a pond or
   * with no agent go to the host; a contact another agent already has stays
   * with that agent (see openHouseRouting).
   */
  hostAgentUserId?: string
  /** Team member slug from an agent referral link (?ref=). */
  referralAgent?: string
  /** Admin > Lead Tags agent for the page the form was on (new/unassigned leads only). */
  pageAgentUserId?: string
  propertyAddress?: string
  mlsNumber?: string
  customFields?: Record<string, string | number | boolean>
  consentText?: string
  consentPolicyDate?: string
  intent?: 'lead' | 'identify'
  trafficType?: string
  utm?: {
    source?: string
    medium?: string
    campaign?: string
    content?: string
    term?: string
  }
  /** Google Ads click IDs (90-day first-party cookie) for offline conversions. */
  gclid?: string
  gbraid?: string
  wbraid?: string
  viewedListings?: ViewedListing[]
  /** CRM note body — subject is always "Website session". */
  websiteSessionNote?: string
}

const TAG_MAP: Record<string, string[]> = {
  tour_request: ['website_lead', 'tour_request', 'high_intent', 'Website Tour Requested'],
  contact: ['website_lead', 'contact_form'],
  contact_request: ['website_lead', 'contact_form', 'Website General Inquiry'],
  documents_request: ['website_lead', 'Website Documents Requested'],
  history_request: ['website_lead', 'Website Property History Requested'],
  cma_request: ['website_lead', 'Website CMA Requested'],
  prequalification_request: ['website_lead', 'Website Prequalification Requested'],
  hoa_request: ['website_lead', 'Website HOA Information Requested'],
  pricing_request: ['website_lead', 'Website Pricing Question'],
  // Lender follow-up only. `website_lead` starts the standard buyer drip.
  financing_request: ['Website Financing Requested', 'Requested Financing'],
  insurance_request: ['website_lead', 'Website Insurance Quote Requested'],
  // Andy 2026-12-17: the open house tags that already exist in SureSend.
  open_house: ['website_lead', 'Open House Attendee', 'Open house', 'in_person'],
  offer: ['website_lead', 'offer_interest', 'hot_lead'],
  offer_request: ['website_lead', 'offer_interest', 'hot_lead', 'Website Start An Offer'],
  estimate: ['website_lead', 'home_value_estimate', 'Requested Home Value'],
  notification: ['website_lead', 'notification_alert'],
  registration: ['website_lead', 'site_registration'],
}

const PARTIAL_TAG = 'incomplete-registration'
/** Existing SureSend tag for a visitor who already has an agent. */
export const OPEN_HOUSE_HAS_AGENT_TAG = 'Working With An Agent'
/** Existing SureSend lead source for open house sign-ins (new contacts only). */
export const OPEN_HOUSE_SOURCE = 'Open House'

// SureSend's built-in event types (developers.suresend.ai/docs/events-guide).
// Built-in types get SureSend's own labels and property-activity handling
// (e.g. the propertyInquiry trigger); formType stays in metadata.
const PROPERTY_INQUIRY_FORMS = new Set([
  'tour_request', 'contact', 'contact_request', 'documents_request', 'history_request',
  'cma_request', 'prequalification_request', 'hoa_request', 'pricing_request',
  'financing_request', 'offer', 'offer_request',
])
const SEARCH_ALERT_SOURCES = new Set([
  'site_save_search', 'city_page_alerts', 'neighborhood_alert', 'neighborhood_monthly_snapshot',
])

/** SureSend event type for a lead form. Exported for unit tests. */
export function leadEventType(input: SureSendLeadInput): string {
  const formType = input.formType || ''
  const source = input.source || ''
  if (formType === 'registration') return 'registration'
  if (formType === 'open_house') return 'visited_open_house'
  if (formType === 'estimate' || source === 'sell_page') return 'seller_inquiry'
  if (formType === 'notification') {
    return SEARCH_ALERT_SOURCES.has(source) ? 'saved_property_search' : 'form_submission'
  }
  if (PROPERTY_INQUIRY_FORMS.has(formType)) {
    return input.mlsNumber || input.propertyAddress ? 'property_inquiry' : 'general_inquiry'
  }
  return 'form_submission'
}


const CLICK_TAGS = new Set(['Website Call Clicked', 'Website Text Clicked'])

function token(): string {
  const value = config.suresend.apiToken
  if (!value) {
    throw new ApiError('SureSend is not configured on the backend', {
      status: 503,
    })
  }
  return value
}

// One short retry only. SureSend's Retry-After is usually tens of seconds
// (docs default: 60s); sleeping that long inside a lead submit outlives the
// frontend's 10s timeout, so the frontend queues the lead while this call
// still writes it, and the queued retry then duplicates notes/events.
// Anything longer fails fast and the frontend queue retries later.
const MAX_RATE_LIMIT_RETRIES = 1
const MAX_RATE_LIMIT_WAIT_MS = 2_000

async function request<T>(
  path: string,
  options: RequestInit = {},
  rateLimitAttempt = 0,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': 'floridaclub-backend-suresend/1.0',
    Authorization: `Bearer ${token()}`,
    ...(options.headers as Record<string, string> | undefined),
  }
  if (config.suresend.systemId) {
    headers['X-System-Id'] = config.suresend.systemId
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
    signal: AbortSignal.timeout(SURESEND_REQUEST_TIMEOUT_MS),
  })
  if (response.status === 429) {
    if (rateLimitAttempt >= MAX_RATE_LIMIT_RETRIES) {
      throw new ApiError(
        `SureSend API error: 429 Too Many Requests — exceeded ${MAX_RATE_LIMIT_RETRIES} retries`,
        { status: 502 },
      )
    }
    const retryAfter = parseInt(response.headers.get('Retry-After') || '', 10)
    const waitMs = Number.isFinite(retryAfter) ? retryAfter * 1000 : 60_000
    if (waitMs > MAX_RATE_LIMIT_WAIT_MS) {
      throw new ApiError(
        `SureSend API error: 429 Too Many Requests (${response.headers.get('X-Throttle-Reason') || 'rate_limit'}), retry after ${Math.round(waitMs / 1000)}s`,
        { status: 502 },
      )
    }
    await new Promise((resolve) => setTimeout(resolve, waitMs))
    return request<T>(path, options, rateLimitAttempt + 1)
  }
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new ApiError(
      `SureSend API error: ${response.status} ${response.statusText} — ${body}`,
      { status: 502 },
    )
  }
  if (response.status === 204) return {} as T
  return (await response.json()) as T
}

function personIdFrom(raw: any): string {
  return String(raw?.data?.id || raw?.person?.id || raw?.id || '')
}

function clubSlugFromPublicPath(clubPath: string): string {
  const segment = clubPath.replace(/\/$/, '').split('/').filter(Boolean).pop()
  return segment?.trim().toLowerCase() ?? ''
}

function clubIntentTags(intent: unknown): string[] {
  if (intent === 'buying') return ['buyer']
  if (intent === 'selling') return ['seller']
  if (intent === 'both') return ['buyer', 'seller']
  return []
}

function applyClubLeadTags(
  tags: Set<string>,
  input: SureSendLeadInput,
  source: string,
): void {
  const isClubLead =
    source === 'club_page' ||
    source === 'club_docs' ||
    input.formType === 'club_document_unlock'
  if (!isClubLead) return

  const fields = input.customFields
  if (!fields) return

  const slugRaw = fields.club_slug ?? fields.clubSlug
  const slug =
    typeof slugRaw === 'string' && slugRaw.trim()
      ? slugRaw.trim().toLowerCase()
      : typeof fields.clubPath === 'string'
        ? clubSlugFromPublicPath(fields.clubPath)
        : ''
  if (slug) tags.add(`club:${slug}`)

  const intent = fields.buyer_intent ?? fields.intent
  for (const tag of clubIntentTags(intent)) tags.add(tag)
}

/** Exported for unit tests (formType → tag mapping, incl. Zillow-parity tags). */
export function resolveTags(input: SureSendLeadInput): string[] {
  const tags = new Set<string>(TAG_MAP[input.formType || ''] || ['website_lead'])
  const source = input.source || ''
  if (source === 'site_registration_partial') {
    tags.add(PARTIAL_TAG)
    tags.add('site_registration_partial')
  }
  if (source === 'site_registration') tags.add('site_registration')
  if (source === 'site_login') tags.add('site_login')
  if (source.startsWith('notification_')) tags.add('notification_alert')
  for (const tag of input.tags || []) {
    if (tag) tags.add(tag)
  }
  applyClubLeadTags(tags, input, source)
  if (input.formType === 'financing_request') {
    tags.delete('website_lead')
    tags.delete('Website Prequalification Requested')
    tags.delete('contact_form')
    tags.add('Website Financing Requested')
  }
  // An open house visitor who has an agent (they must name the agent): tag it
  // and keep them out of the buyer drip (website_lead starts it).
  if (openHouseVisitorHasAgent(input)) {
    tags.delete('website_lead')
    tags.add(OPEN_HOUSE_HAS_AGENT_TAG)
  }
  return Array.from(tags)
}

/** Open house visitor who said they have an agent AND named them (Andy 2026-12-17). */
export function openHouseVisitorHasAgent(input: Pick<SureSendLeadInput, 'formType' | 'customFields'>): boolean {
  return (
    input.formType === 'open_house' &&
    input.customFields?.working_with_agent === 'yes' &&
    Boolean(String(input.customFields?.buyer_agent_name ?? '').trim())
  )
}

const BUYER_DRIP_TAGS = new Set([
  'website_lead',
  'Website Prequalification Requested',
  'contact_form',
])

async function loadMortgagePartner(): Promise<{
  companyName: string
  nmlsNumber: string
  crmUserId: string
}> {
  const empty = { companyName: '', nmlsNumber: '', crmUserId: '' }
  try {
    const { adminSettingsService } = await import('./instances.js')
    const setting = await adminSettingsService.getSetting('cta_settings')
    const partner = (setting?.value as { mortgagePartner?: Record<string, unknown> } | undefined)
      ?.mortgagePartner
    return {
      companyName: typeof partner?.companyName === 'string' ? partner.companyName.trim() : '',
      nmlsNumber: typeof partner?.nmlsNumber === 'string' ? partner.nmlsNumber.trim() : '',
      crmUserId: typeof partner?.crmUserId === 'string' ? partner.crmUserId.trim() : '',
    }
  } catch (err) {
    console.error('[SureSend] Failed to load mortgage partner for financing lead:', err)
    return empty
  }
}

/** Assign Get Pre Approved to the admin lender and the lender follow-up. */
async function withLenderFollowUp(input: SureSendLeadInput): Promise<SureSendLeadInput> {
  const partner = await loadMortgagePartner()
  const tags = (input.tags || []).filter((tag) => tag && !BUYER_DRIP_TAGS.has(tag))
  if (!tags.includes('Website Financing Requested')) {
    tags.push('Website Financing Requested')
  }
  return {
    ...input,
    tags,
    ...(partner.crmUserId ? { assignedUserId: partner.crmUserId } : {}),
    customFields: {
      ...(input.customFields || {}),
      lead_profile: 'lender_follow_up',
      ...(partner.companyName ? { lender_company: partner.companyName } : {}),
      ...(partner.nmlsNumber ? { lender_nmls: partner.nmlsNumber } : {}),
    },
  }
}

function readCustomFieldsRecord(
  value: unknown,
): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

function buildCustomFields(
  input: SureSendLeadInput,
  existingCustomFields?: Record<string, unknown>,
): {
  customFields: Record<string, string | number | boolean> | undefined
  formSubmitPage?: string
} {
  const fields: Record<string, string | number | boolean> = {
    ...(input.customFields || {}),
  }
  const legacyLanding = fields[WEBSITE_LANDING_PAGE_FIELD]
  if (legacyLanding != null && fields.landing_page == null) {
    fields.landing_page = legacyLanding
  }
  delete fields[WEBSITE_LANDING_PAGE_FIELD]
  // Always stamp the CRM site from the active tenant (never trust client alone).
  fields.site = tenant.crmSite
  if (input.mlsNumber) fields.interested_mls = input.mlsNumber
  if (input.propertyAddress) fields.interested_address = input.propertyAddress
  if (input.source) fields.lead_source_page = input.source
  if (input.trafficType) fields.traffic_type = input.trafficType
  if (input.utm?.source) fields.utm_source = input.utm.source
  if (input.utm?.medium) fields.utm_medium = input.utm.medium
  if (input.utm?.campaign) fields.utm_campaign = input.utm.campaign
  if (input.utm?.content) fields.utm_content = input.utm.content
  if (input.utm?.term) fields.utm_term = input.utm.term
  if (input.gclid) fields.gclid = input.gclid
  if (input.gbraid) fields.gbraid = input.gbraid
  if (input.wbraid) fields.wbraid = input.wbraid
  if (input.consentText) fields.tcpa_consent_text = input.consentText
  if (input.consentPolicyDate) {
    fields.tcpa_consent_policy_date = input.consentPolicyDate
  }
  const views = input.viewedListings || []
  if (views.length) {
    fields.viewed_listings_count = views.length
    fields.viewed_listings = views
      .map((view) => view.mlsNumber)
      .filter(Boolean)
      .slice(0, 20)
      .join(', ')
  }

  const merged = applyWebsitePageFieldPolicy(fields, {
    existing: existingCustomFields,
    source: input.source,
  })
  const customFields = Object.keys(merged.customFields).length
    ? merged.customFields
    : undefined
  return {
    customFields,
    ...(merged.formSubmitPage ? { formSubmitPage: merged.formSubmitPage } : {}),
  }
}

function personBody(input: {
  firstName?: string
  lastName?: string
  email?: string
  phone?: string
  source?: string
  /** When false, omit `source` so a PUT does not overwrite the CRM source. */
  includeSource?: boolean
  assignedUserId?: string
  stage?: string
  customFields?: Record<string, string | number | boolean>
  /** Full phone list for PUT (replaces all phones on the person). */
  phones?: PersonPhone[]
}): Record<string, unknown> {
  // Omit name fields entirely when not provided, so a PUT update leaves the
  // contact's existing first/last name untouched (S-40).
  const body: Record<string, unknown> = {}
  if (input.includeSource !== false) {
    body.source = input.source || 'website'
  }
  if (input.firstName !== undefined) body.firstName = input.firstName
  if (input.lastName !== undefined) body.lastName = input.lastName
  if (input.assignedUserId) body.assignedUserId = input.assignedUserId
  if (input.stage) body.stage = input.stage
  if (input.customFields) body.customFields = input.customFields
  if (input.email) body.emails = [{ value: input.email, isPrimary: true }]
  if (input.phones) {
    body.phones = input.phones
  } else if (input.phone) {
    body.phones = [{ value: input.phone, type: 'mobile', isPrimary: true }]
  }
  return body
}

function noteSubject(input: SureSendLeadInput): string {
  const address = input.propertyAddress || 'Website'
  switch (input.formType) {
    case 'registration':
      return input.propertyAddress
        ? `Website Sign-Up — viewing ${input.propertyAddress}`
        : 'Website Sign-Up'
    case 'tour_request':
      return `Tour Request — ${address}`
    case 'open_house':
      return `Open House Sign-In — ${address}`
    case 'offer':
      return `Offer Interest — ${address}`
    case 'offer_request':
      return `Start An Offer — ${address}`
    case 'documents_request':
      return `Property Documents Request — ${address}`
    case 'history_request':
      return `Property History Request — ${address}`
    case 'cma_request':
      return `CMA Request — ${address}`
    case 'prequalification_request':
      return `Prequalification Request — ${address}`
    case 'financing_request':
      return `Financing Request — ${address}`
    case 'insurance_request':
      return `Insurance Quote Request — ${address}`
    case 'hoa_request':
      return `HOA Information Request — ${address}`
    case 'pricing_request':
      return `Pricing Question — ${address}`
    case 'estimate':
      return `Home Value Estimate — ${address}`
    default:
      return `Contact Form — ${address}`
  }
}

export function nextBusinessDay(): string {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  while (date.getDay() === 0 || date.getDay() === 6) {
    date.setDate(date.getDate() + 1)
  }
  date.setHours(9, 0, 0, 0)
  return date.toISOString()
}

type StageRow = { name?: string; position?: number; parentId?: string | null; id?: string; active?: boolean; subStages?: StageRow[] }

/**
 * Pure: person stage names in pipeline order (each root stage by position,
 * then its sub-stages by position). Takes the nested (subStages) or flat
 * (parentId) shape. Exported for tests.
 */
export function orderStageNames(rows: StageRow[]): string[] {
  const live = rows.filter((r) => r?.name && r.active !== false)
  const byPos = (a: StageRow, b: StageRow) => (a.position ?? 0) - (b.position ?? 0)
  const out: string[] = []
  for (const root of live.filter((r) => !r.parentId).sort(byPos)) {
    out.push(root.name as string)
    const kids = [...(root.subStages || []), ...live.filter((r) => r.parentId && r.parentId === root.id)]
    const seen = new Set<string>()
    for (const k of kids.filter((k) => k?.name && k.active !== false).sort(byPos)) {
      if (seen.has(k.name as string)) continue
      seen.add(k.name as string)
      out.push(k.name as string)
    }
  }
  return out
}

/** Person stage names in pipeline order (GET /stages). */
export async function listStageNames(): Promise<string[]> {
  const raw = await request<{ stages?: StageRow[] }>('/stages?entityType=person')
  return orderStageNames(Array.isArray(raw.stages) ? raw.stages : [])
}

export async function listUsers(): Promise<SureSendUser[]> {
  const users: SureSendUser[] = []
  let offset = 0
  let hasMore = true
  while (hasMore) {
    const raw = await request<{
      users?: any[]
      hasMore?: boolean
      nextOffset?: number | null
    }>(`/users?limit=100&offset=${offset}`)
    const rows = Array.isArray(raw.users) ? raw.users : []
    for (const row of rows) {
      if (!row?.id) continue
      users.push({
        id: String(row.id),
        firstName: row.firstName || '',
        lastName: row.lastName || '',
        email: row.email || undefined,
        phone: row.phone || undefined,
        role: row.role || undefined,
        roleType:
          row.roleType && typeof row.roleType === 'object'
            ? { id: String(row.roleType.id || ''), name: row.roleType.name || '' }
            : undefined,
      })
    }
    hasMore = Boolean(raw.hasMore) && rows.length > 0
    offset = raw.nextOffset ?? offset + rows.length
    if (rows.length === 0) break
  }
  return users
}

/**
 * Every tag name in the SureSend account (Admin > Lead Tags only lets admins
 * pick these, so a typo can't make a new tag). Handles offset or page paging.
 */
export async function listTagNames(): Promise<string[]> {
  const names = new Map<string, string>()
  let offset = 0
  let page = 1
  for (let guard = 0; guard < 500; guard++) {
    const raw = await request<{
      tags?: Array<{ name?: unknown } | string>
      hasMore?: boolean
      nextOffset?: number | null
      meta?: { current_page?: number; total_pages?: number }
    }>(`/tags?limit=100&offset=${offset}&page=${page}`)
    const rows = Array.isArray(raw.tags) ? raw.tags : []
    for (const row of rows) {
      const name = typeof row === 'string' ? row : typeof row?.name === 'string' ? row.name : ''
      const clean = name.trim()
      if (clean && !names.has(clean.toLowerCase())) names.set(clean.toLowerCase(), clean)
    }
    if (rows.length === 0) break
    if (raw.hasMore) {
      offset = raw.nextOffset ?? offset + rows.length
      continue
    }
    const totalPages = raw.meta?.total_pages ?? 0
    const current = raw.meta?.current_page ?? page
    if (totalPages > current) {
      page = current + 1
      continue
    }
    break
  }
  return Array.from(names.values()).sort((a, b) => a.localeCompare(b))
}

type PersonSearchHit = PersonLeadRoutingState & {
  id: string
  phones?: PersonPhone[]
  source?: string
  customFields?: Record<string, unknown>
  tags?: string[]
  /** SureSend pond the person sits in (assignedPondId), if any. */
  pondId?: string
}

/** SureSend user id per "no agent" email (Admin > Settings > Business Info). '' = no CRM user with that email. */
const assignedUserIdByEmail = new Map<string, string>()

async function userIdForEmail(email: string): Promise<string> {
  const cached = assignedUserIdByEmail.get(email)
  if (cached !== undefined) return cached
  try {
    const users = await listUsers()
    const id = users.find((user) => user.email?.trim().toLowerCase() === email)?.id || ''
    assignedUserIdByEmail.set(email, id)
    if (!id) console.warn(`[SureSend] No CRM user for fallback agent email ${email}; set SURESEND_DEFAULT_ASSIGNED_USER_ID`)
    return id
  } catch (err) {
    console.error('[SureSend] Failed to resolve default assigned user:', err)
    return ''
  }
}

async function resolveDefaultAssignedUserId(): Promise<string | undefined> {
  const email = (await fallbackAgentEmail()).trim().toLowerCase()
  const fromEnv = config.suresend.defaultAssignedUserId.trim()
  // An email changed in admin beats the env id; otherwise the env id keeps priority.
  const changedInAdmin = email !== DEFAULT_SITE_CONFIG.leadRouting.fallbackAgentEmail.trim().toLowerCase()
  if (fromEnv && !changedInAdmin) return fromEnv
  const id = email ? await userIdForEmail(email) : ''
  return id || fromEnv || undefined
}

async function fetchPersonLeadRoutingState(
  personId: string,
): Promise<PersonLeadRoutingState> {
  try {
    const raw = await request<Record<string, unknown>>(`/people/${personId}`)
    return readPersonLeadRoutingState(raw)
  } catch (err) {
    console.error('[SureSend] Failed to load person stage/assignee:', err)
    return {}
  }
}

async function enrollBuyerAutomation(
  personId: string,
  tags: string[],
): Promise<void> {
  const automationId = config.suresend.leadAutomationId.trim()
  if (!shouldEnrollBuyerAutomation(tags, automationId)) return
  try {
    await request(`/automations/${automationId}/enrollments`, {
      method: 'POST',
      body: JSON.stringify({ personId }),
    })
  } catch (err) {
    console.error('[SureSend] Failed to enroll buyer automation:', err)
  }
}

async function searchByEmail(email: string): Promise<PersonSearchHit[]> {
  const params = new URLSearchParams({ email, limit: '25' })
  const raw = await request<{ people?: any[]; data?: any[] }>(
    `/people?${params.toString()}`,
  )
  const rows = raw.people || raw.data || []
  // The email filter is a partial match: "jo@gmail.com" also returns
  // "bojo@gmail.com". Only an exact match is the same person.
  return rows
    .filter((row) => personHasEmail(row, email))
    .map((row) => ({
      ...readPersonLeadRoutingState(row as Record<string, unknown>),
      id: String(row?.id || ''),
      phones: Array.isArray(row?.phones) ? readPersonPhones(row) : undefined,
      source: typeof row?.source === 'string' ? row.source : undefined,
      customFields: readCustomFieldsRecord(row?.customFields),
      tags: readTagNames(row?.tags),
      pondId: row?.assignedPondId != null && row.assignedPondId !== '' ? String(row.assignedPondId) : undefined,
    }))
    .filter((row) => row.id)
}

/** Existing phones, or null when they could not be read (then leave phones alone). */
async function fetchPersonPhones(personId: string): Promise<PersonPhone[] | null> {
  try {
    const raw = await request<Record<string, unknown>>(`/people/${personId}`)
    return readPersonPhones(raw)
  } catch (err) {
    console.error('[SureSend] Failed to load person phones:', err)
    return null
  }
}

async function fetchPersonCustomFields(
  personId: string,
): Promise<Record<string, unknown> | undefined> {
  try {
    const raw = await request<Record<string, unknown>>(`/people/${personId}`)
    return readCustomFieldsRecord(raw.customFields)
  } catch (err) {
    console.error('[SureSend] Failed to load person customFields:', err)
    return undefined
  }
}

async function resolveExistingPersonSource(
  hit: PersonSearchHit | undefined,
): Promise<string | undefined> {
  if (!hit) return undefined
  const fromSearch = hit.source?.trim()
  if (fromSearch) return fromSearch
  try {
    const raw = await request<Record<string, unknown>>(`/people/${hit.id}`)
    const value = raw.source
    return typeof value === 'string' && value.trim() ? value.trim() : undefined
  } catch (err) {
    console.error('[SureSend] Failed to load person source:', err)
    return undefined
  }
}

async function resolveExistingCustomFields(
  hit: PersonSearchHit | undefined,
): Promise<Record<string, unknown> | undefined> {
  if (!hit) return undefined
  const fromSearch = hit.customFields
  if (fromSearch && Object.keys(fromSearch).length > 0) return fromSearch
  return fetchPersonCustomFields(hit.id)
}

async function attachViewedListings(
  personId: string,
  listings: ViewedListing[] | undefined,
) {
  if (!listings?.length) return
  const seen = new Set<string>()
  for (const listing of listings) {
    if (!listing.mlsNumber || seen.has(listing.mlsNumber)) continue
    seen.add(listing.mlsNumber)
    try {
      const home = await enrichListing({
        mlsNumber: listing.mlsNumber,
        ...(listing.address ? { address: listing.address } : {}),
        ...(listing.price ? { price: listing.price } : {}),
        ...(listing.propertyType ? { propertyType: listing.propertyType } : {}),
      })
      await request('/events', {
        method: 'POST',
        body: JSON.stringify({
          type: 'property_view',
          personId,
          message: listingEventMessage('property_view', home),
          ...(listing.viewedAt ? { occurredAt: listing.viewedAt } : {}),
          property: sureSendProperty(home),
          metadata: {
            source: 'pre_signup_buffer',
            viewedAt: listing.viewedAt || '',
          },
        }),
      })
    } catch (err) {
      console.error(
        `[SureSend] Failed to attach property_view for ${listing.mlsNumber}:`,
        err,
      )
    }
  }
}

/** Apply one click tag to an existing person. Does not create or rename anyone. */
export async function applyClickTag(
  email: string,
  tag: string,
): Promise<{ applied: boolean }> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !CLICK_TAGS.has(tag)) {
    throw new ApiError('email and a click tag are required', { status: 400 })
  }
  const existing = await searchByEmail(normalized)
  const personId = existing[0]?.id
  if (!personId) return { applied: false }
  await request(`/people/${personId}/tags/apply`, {
    method: 'POST',
    body: JSON.stringify({ tags: [tag] }),
  })
  return { applied: true }
}

// ─── Generic activity primitives ─────────────────────────────
// Used by lead-activity tracking (return visits, favorites, repeat views,
// shares, saved-search updates, email engagement). Verified against the live
// API (2026-10-26): POST /events accepts ANY type string and stores it
// verbatim as `canonicalEventType`, so custom Ruuster-parity types like
// 'login', 'share' and 'saved_search_update' are safe.

/** Find a person's SureSend id by email. Null when no match. */
export async function findPersonIdByEmail(email: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return null
  const existing = await searchByEmail(normalized)
  return existing[0]?.id || null
}

/** A person's id, stage, assigned agent and pond by exact email. Null when no match. */
export async function findPersonRoutingByEmail(
  email: string,
): Promise<{ id: string; stage?: string; assignedUserId?: string; pondId?: string; phone?: string } | null> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return null
  const hit = (await searchByEmail(normalized))[0]
  if (!hit) return null
  const phone = (hit.phones?.find((p) => p.isPrimary) || hit.phones?.[0])?.value
  return { id: hit.id, stage: hit.stage, assignedUserId: hit.assignedUserId, pondId: hit.pondId, ...(phone ? { phone } : {}) }
}

let relationshipsLogged = false

/**
 * The lead's spouse / partner in SureSend (contact relationships), with
 * emails. Empty when SureSend is not configured, the lead is not found, or
 * the API returns no relationships. Logs once whether the field came back.
 */
export async function findHouseholdContactsByEmail(
  email: string,
): Promise<Array<{ email: string; name?: string }>> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !config.suresend.apiToken) return []
  const hit = (await searchByEmail(normalized))[0]
  if (!hit) return []
  const raw = await request<Record<string, unknown>>(`/people/${hit.id}`)
  const { present, list } = readRelationships(raw)
  if (!relationshipsLogged) {
    relationshipsLogged = true
    console.info(`[SureSend] person record ${present ? 'includes' : 'has no'} relationships field`)
  }
  const out: Array<{ email: string; name?: string }> = []
  for (const rel of list.slice(0, 3)) {
    let relEmail = rel.emails[0]
    if (!relEmail && rel.personId) {
      try {
        relEmail = primaryEmail(await request<Record<string, unknown>>(`/people/${rel.personId}`))
      } catch (err) {
        console.error('[SureSend] Failed to load related person:', err)
      }
    }
    if (relEmail) out.push({ email: relEmail, ...(rel.name ? { name: rel.name } : {}) })
  }
  return out
}

/**
 * Email and name of the SureSend user assigned to the person with this exact
 * email, or null (no match, no agent, agent has no email, not configured).
 */
let usersCache: { at: number; users: SureSendUser[] } | null = null

/**
 * Email, name and phone of the SureSend user assigned to the person with this
 * exact email, or null (no match, no agent, agent has no email, not configured).
 */
export async function findAssignedAgentByEmail(
  email: string,
): Promise<{ email: string; name?: string; phone?: string } | null> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !config.suresend.apiToken) return null
  const userId = (await searchByEmail(normalized))[0]?.assignedUserId
  if (!userId) return null
  if (!usersCache || Date.now() - usersCache.at > 10 * 60_000) {
    usersCache = { at: Date.now(), users: await listUsers() }
  }
  const user = usersCache.users.find((u) => u.id === String(userId))
  if (!user?.email) return null
  const name = `${user.firstName} ${user.lastName}`.trim()
  return { email: user.email, ...(name ? { name } : {}), ...(user.phone ? { phone: user.phone } : {}) }
}

/** Source and custom fields of the person with this exact email (null = no match / not configured). */
export async function findPersonOriginByEmail(
  email: string,
): Promise<{ source?: string; customFields?: Record<string, unknown> } | null> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !config.suresend.apiToken) return null
  const hit = (await searchByEmail(normalized))[0]
  return hit ? { source: hit.source, customFields: hit.customFields } : null
}

/** The person's SureSend stage by exact email, or undefined (no match / not configured). */
export async function findPersonStageByEmail(email: string): Promise<string | undefined> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !config.suresend.apiToken) return undefined
  const existing = await searchByEmail(normalized)
  return existing[0]?.stage || undefined
}

/**
 * Ids of the SureSend ponds named like "Do Not Contact" / "DNC" (Andy's is
 * "DNC Pond"). GET /ponds; people carry assignedPondId.
 */
export async function doNotContactPondIds(): Promise<Set<string>> {
  const raw = await request<{ ponds?: any[]; data?: any[] } | any[]>('/ponds')
  const rows = Array.isArray(raw) ? raw : raw.ponds || raw.data || []
  return new Set(
    rows
      .filter((p) => /do\s*not\s*contact|\bdnc\b/i.test(String(p?.name || '')))
      .map((p) => String(p.id)),
  )
}

/** Stage and pond of the person with this exact email ({} = no match). */
export async function findPersonStageAndPondByEmail(email: string): Promise<{ stage?: string; pondId?: string }> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !config.suresend.apiToken) return {}
  const hits = await searchByEmail(normalized)
  return {
    stage: hits[0]?.stage || undefined,
    pondId: hits.find((h) => h.pondId)?.pondId,
  }
}

/**
 * Whether the person with this exact email has the tag (case-insensitive).
 * undefined = SureSend not configured or no person found.
 */
export async function personHasTag(email: string, tag: string): Promise<boolean | undefined> {
  const normalized = email.trim().toLowerCase()
  if (!normalized || !config.suresend.apiToken) return undefined
  const existing = await searchByEmail(normalized)
  if (!existing.length) return undefined
  const want = tag.trim().toLowerCase()
  return existing.some((p) => (p.tags || []).some((t) => t.trim().toLowerCase() === want))
}

export type SureSendActivityProperty = Partial<Omit<ListingSummary, 'mlsNumber'>> & {
  mlsNumber?: string
}

export async function createEventRaw(input: {
  type: string
  personId?: string
  /** Match-or-create by email when there is no personId. */
  person?: { emails: string[] }
  message?: string
  description?: string
  pageUrl?: string
  property?: Record<string, string | number>
  propertySearch?: Record<string, string | number | string[]>
  metadata?: Record<string, string | number | boolean>
}): Promise<unknown> {
  return request('/events', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function applyTagsToPerson(
  personId: string,
  tags: string[],
): Promise<void> {
  if (!tags.length) return
  await request(`/people/${personId}/tags/apply`, {
    method: 'POST',
    body: JSON.stringify({ tags }),
  })
}

export async function removeTagsFromPerson(
  personId: string,
  tags: string[],
): Promise<void> {
  if (!tags.length) return
  await request(`/people/${personId}/tags/delete`, {
    method: 'POST',
    body: JSON.stringify({ tags }),
  })
}

export async function createNoteForPerson(
  personId: string,
  subject: string,
  body: string,
  isHtml = false,
): Promise<void> {
  await request('/notes', {
    method: 'POST',
    body: JSON.stringify({ personId, subject, body, ...(isHtml ? { isHtml: true } : {}) }),
  })
}

/**
 * Send an email to a contact through the team's default SureSend email
 * provider, attributed to the agent (userId). POST /emailMessages?send=true.
 */
export async function sendEmailToPerson(input: {
  personId: string
  userId?: string
  subject: string
  body: string
}): Promise<void> {
  await request('/emailMessages?send=true', {
    method: 'POST',
    body: JSON.stringify({
      personId: input.personId,
      ...(input.userId ? { userId: input.userId } : {}),
      subject: input.subject,
      body: input.body,
    }),
  })
}

/**
 * HTML for an @mention in a SureSend note, in the shape the SureSend app
 * saves when an agent @mentions a teammate (checked 2026-12-15).
 */
export function mentionHtml(user: { id: string; email?: string; name: string }): string {
  const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  const email = user.email ? ` data-mention-email="${esc(user.email)}"` : ''
  return `<span class="mention" data-mention-id="${esc(user.id)}"${email}>@${esc(user.name)}</span>`
}

export type SureSendActivityTaskType = 'call' | 'email' | 'todo' | 'follow_up'

export async function createTaskForPerson(
  personId: string,
  name: string,
  type: SureSendActivityTaskType,
  dueDateTime?: string,
): Promise<void> {
  await request('/tasks', {
    method: 'POST',
    body: JSON.stringify({ personId, name, type, dueDateTime }),
  })
}

export async function syncLead(
  raw: SureSendLeadInput,
): Promise<{
  personId: string
  submissionId: string
  assignedUserId?: string
  openHouse?: OpenHouseRouting
}> {
  const input =
    raw.formType === 'financing_request' ? await withLenderFollowUp(raw) : raw
  const email = String(input.email || '').trim()
  if (!email) {
    throw new ApiError('email is required', { status: 400 })
  }

  const providedName = resolveProvidedName(input, email)
  const leadSourcePage = input.source || 'website'
  const intent = input.intent === 'identify' ? 'identify' : 'lead'

  const existing = await searchByEmail(email)
  let personId = existing[0]?.id
  const isNewPerson = !personId

  const chatGptVisit = isChatGptUtmSource(firstTouchUtmSourceFromLead(input))
  let personCrmSource =
    input.formType === 'open_house' ? OPEN_HOUSE_SOURCE : resolveSureSendPersonSource(input)
  let omitPersonSource = false
  let sessionNote = input.websiteSessionNote?.trim()
  // Keep an existing contact's original source (first touch, e.g. Zillow or
  // another website). Only new contacts get this site's source.
  if (personId && !chatGptVisit && (await resolveExistingPersonSource(existing[0]))) {
    omitPersonSource = true
  }
  // A nickname from the name, e.g. "Robert Smith (Bob)": note it once, when the
  // contact is created, instead of keeping it in the last name.
  if (isNewPerson && providedName?.nickname) {
    const line = `Goes by: ${providedName.nickname}`
    sessionNote = sessionNote ? `${sessionNote}\n\n${line}` : line
  }

  if (chatGptVisit) {
    if (!personId) {
      personCrmSource = SURESEND_SOURCE_CHATGPT
    } else {
      const existingCrmSource = await resolveExistingPersonSource(existing[0])
      if (preserveExistingCrmSourceForChatGptVisit(existingCrmSource)) {
        omitPersonSource = true
        sessionNote = sessionNote
          ? `${sessionNote}\n\n${CHATGPT_VISIT_NOTE_LINE}`
          : CHATGPT_VISIT_NOTE_LINE
      } else {
        personCrmSource = SURESEND_SOURCE_CHATGPT
      }
    }
  }

  const needsExistingAttribution = Boolean(
    input.customFields?.landing_page != null ||
      input.customFields?.website_registration_page != null ||
      input.customFields?.landing_referrer != null ||
      input.customFields?.[WEBSITE_LANDING_PAGE_FIELD] != null ||
      input.utm?.source ||
      input.utm?.medium ||
      input.utm?.campaign ||
      input.utm?.content ||
      input.utm?.term ||
      input.gclid ||
      input.gbraid ||
      input.wbraid,
  )
  const existingCustomFields =
    personId && needsExistingAttribution
      ? await resolveExistingCustomFields(existing[0])
      : undefined
  const { customFields, formSubmitPage } = buildCustomFields(
    input,
    existingCustomFields,
  )

  let existingRouting: PersonLeadRoutingState | undefined
  if (personId) {
    const fromSearch = existing[0]
      ? readPersonLeadRoutingState(existing[0] as Record<string, unknown>)
      : {}
    if (fromSearch.stage?.trim() || fromSearch.assignedUserId?.trim()) {
      existingRouting = fromSearch
    } else {
      existingRouting = await fetchPersonLeadRoutingState(personId)
    }
  }

  // Agent referral link: that agent replaces the default assignee, so it
  // never overrides an explicit assignee or an existing lead's agent.
  const referral = input.referralAgent
    ? await resolveReferralAgent(input.referralAgent).catch((err) => {
        console.error('[SureSend] referral agent lookup failed:', err)
        return null
      })
    : null
  if (referral) {
    const line = `Came through ${referral.name}'s referral link.`
    sessionNote = sessionNote ? `${sessionNote}\n\n${line}` : line
  }
  // Open house sign-in: host, or the agent who already has the contact.
  let openHouse: OpenHouseRouting | undefined
  if (input.hostAgentUserId?.trim()) {
    const pondId = existing[0]?.pondId
    const inDncPond = pondId
      ? (await doNotContactPondIds().catch(() => new Set<string>())).has(pondId)
      : false
    openHouse = openHouseRouting({
      hostUserId: input.hostAgentUserId,
      isNew: isNewPerson,
      assignedUserId: existingRouting?.assignedUserId,
      pondId,
      inDncPond,
    })
  }
  // Admin > Lead Tags can name an agent for a page; a referral link still wins.
  const defaultAssignedUserId =
    referral?.crmUserId ?? input.pageAgentUserId ?? (await resolveDefaultAssignedUserId())
  const routing = mergeLeadRoutingFields({
    isNew: isNewPerson,
    inputAssignedUserId: input.assignedUserId || openHouse?.assignTo,
    existing: existingRouting,
    defaultStage: config.suresend.defaultLeadStage,
    defaultAssignedUserId,
  })

  // PUT replaces ALL emails/phones on the person (People API guide), so for an
  // existing contact never send `emails` (we matched on it already) and send
  // phones only as the full existing list plus the new number.
  let updatePhones: PersonPhone[] | undefined
  if (personId && input.phone) {
    const knownPhones =
      existing[0]?.phones ?? (await fetchPersonPhones(personId))
    updatePhones = knownPhones ? phonesForUpdate(knownPhones, input.phone) : undefined
  }

  const body = personBody({
    // Existing contact: only send name fields when a real name was provided.
    // New contact: SureSend needs a first name, so use a neutral placeholder.
    firstName: personId ? providedName?.firstName : providedName?.firstName || 'Lead',
    lastName: personId ? providedName?.lastName : providedName?.lastName || '',
    email: personId ? undefined : email,
    phone: personId ? undefined : input.phone,
    phones: personId ? updatePhones : undefined,
    source: personCrmSource,
    includeSource: !omitPersonSource,
    assignedUserId: routing.assignedUserId,
    stage: routing.stage,
    customFields,
  })

  if (personId) {
    await request(`/people/${personId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    })
  } else {
    const created = await request<any>('/people', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    personId = personIdFrom(created)
  }

  if (!personId) {
    throw new ApiError('SureSend did not return a person id', { status: 502 })
  }

  const tags = resolveTags(input)
  if (tags.length) {
    await request(`/people/${personId}/tags/apply`, {
      method: 'POST',
      body: JSON.stringify({ tags }),
    })
  }

  void enrollBuyerAutomation(personId, tags)

  if (leadSourcePage === 'site_registration') {
    try {
      await request(`/people/${personId}/tags/delete`, {
        method: 'POST',
        body: JSON.stringify({ tags: [PARTIAL_TAG] }),
      })
    } catch (err) {
      console.error('[SureSend] Failed to remove incomplete-registration tag:', err)
    }
  }

  // Item 29 step 2: phone supplied — drop "phone-pending", keep "registered"
  // (already applied above via resolveTags from the caller's tags).
  if ((input.tags || []).includes('registered')) {
    try {
      await request(`/people/${personId}/tags/delete`, {
        method: 'POST',
        body: JSON.stringify({ tags: ['phone-pending', PARTIAL_TAG] }),
      })
    } catch (err) {
      console.error('[SureSend] Failed to remove phone-pending tag:', err)
    }
  }

  let submissionEvent: unknown
  if (intent !== 'identify') {
    const home = input.mlsNumber
      ? await enrichListing({
          mlsNumber: input.mlsNumber,
          ...(input.propertyAddress ? { address: input.propertyAddress } : {}),
        })
      : undefined
    const facts = home ? listingFacts(home) : ''
    submissionEvent = await request('/events', {
      method: 'POST',
      body: JSON.stringify({
        type: leadEventType(input),
        personId,
        message: [noteSubject({ ...input, propertyAddress: input.propertyAddress || home?.address }), facts].filter(Boolean).join(' — '),
        ...(input.message?.trim() ? { description: input.message.trim() } : {}),
        ...(formSubmitPage ? { pageUrl: formSubmitPage } : {}),
        ...(home
          ? { property: sureSendProperty(home) }
          : input.propertyAddress
            ? { property: { address: input.propertyAddress } }
            : {}),
        metadata: {
          formType: input.formType,
          source: leadSourcePage,
          ...(formSubmitPage ? { formSubmitPage } : {}),
          ...(input.trafficType ? { trafficType: input.trafficType } : {}),
          ...(input.utm?.source ? { utm_source: input.utm.source } : {}),
          ...(input.utm?.medium ? { utm_medium: input.utm.medium } : {}),
          ...(input.utm?.campaign ? { utm_campaign: input.utm.campaign } : {}),
          ...(input.utm?.content ? { utm_content: input.utm.content } : {}),
          ...(input.utm?.term ? { utm_term: input.utm.term } : {}),
          ...(input.gclid ? { gclid: input.gclid } : {}),
          ...(input.gbraid ? { gbraid: input.gbraid } : {}),
          ...(input.wbraid ? { wbraid: input.wbraid } : {}),
          ...(input.consentText ? { consentText: input.consentText } : {}),
          ...(input.consentPolicyDate
            ? { consentPolicyDate: input.consentPolicyDate }
            : {}),
        },
      }),
    })
  }

  // Lead is persisted once person + form_submission land — buffered views are
  // enrichment only and can be slow (up to 20 sequential CRM calls).
  void attachViewedListings(personId, input.viewedListings)

  if (input.formType === 'tour_request' && intent !== 'identify') {
    try {
      await request('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          personId,
          name: `Follow up: Tour request for ${input.propertyAddress || 'property'}`,
          type: 'call',
          dueDateTime: nextBusinessDay(),
        }),
      })
    } catch (err) {
      console.error('[SureSend] Failed to create task:', err)
    }
  }

  if (input.message && intent !== 'identify') {
    try {
      await request('/notes', {
        method: 'POST',
        body: JSON.stringify({
          personId,
          subject: noteSubject(input),
          body: input.message,
        }),
      })
    } catch (err) {
      console.error('[SureSend] Failed to create note:', err)
    }
  }

  if (sessionNote) {
    try {
      await createNoteForPerson(personId, 'Website session', sessionNote)
    } catch (err) {
      console.error('[SureSend] Failed to create website session note:', err)
    }
  }

  return {
    personId,
    submissionId: submissionIdForLead(submissionEvent, personId),
    // The lead's agent: a new assignee, else the one they already had.
    assignedUserId: routing.assignedUserId || existingRouting?.assignedUserId?.trim() || undefined,
    ...(openHouse ? { openHouse } : {}),
  }
}

// ─── "FHF | ..." lead-activity fields (services/suresendLeadFields.ts) ────

export type SureSendCustomFieldDef = { key: string; label: string; type?: string }

/** Account custom-field definitions (GET /customFields, every page). */
export async function listCustomFields(): Promise<SureSendCustomFieldDef[]> {
  const out: SureSendCustomFieldDef[] = []
  for (let page = 1; page <= 50; page++) {
    const raw = await request<{
      customFields?: Array<Record<string, unknown>>
      meta?: { total_pages?: number }
    }>(`/customFields?limit=100&page=${page}`)
    for (const row of raw.customFields ?? []) {
      const key = String(row['name'] ?? '')
      const label = String(row['label'] ?? '')
      if (!key || !label) continue
      out.push({
        key,
        label,
        ...(typeof row['fieldType'] === 'string' ? { type: row['fieldType'] } : {}),
      })
    }
    if (page >= (raw.meta?.total_pages ?? 1)) break
  }
  return out
}

/**
 * Update only custom fields on a person. The PUT carries nothing else, so
 * phones, emails, source and assignee are left untouched (PUT phones/emails
 * would replace all values).
 */
export async function updatePersonCustomFields(
  personId: string,
  customFields: Record<string, string | number>,
): Promise<void> {
  await request(`/people/${personId}`, {
    method: 'PUT',
    body: JSON.stringify({ customFields }),
  })
}

// ─── Who-to-call reads (services/whoToCall.ts) ───────────────────────────────

/** Every SureSend pond: id and name. */
export async function listPonds(): Promise<Array<{ id: string; name: string }>> {
  const raw = await request<{ ponds?: any[]; data?: any[] } | any[]>('/ponds')
  const rows = Array.isArray(raw) ? raw : raw.ponds || raw.data || []
  return rows
    .filter((p) => p?.id != null)
    .map((p) => ({ id: String(p.id), name: String(p.name || '') }))
}

export type PersonContactTouch = { at: string; by?: string }

/** The newest call, outbound text and agent email for one person (any may be absent). */
export type PersonContactHistory = {
  lastCall?: PersonContactTouch
  lastText?: PersonContactTouch
  lastEmail?: PersonContactTouch
}

function rowTime(row: any, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row?.[key]
    if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return value
  }
  return undefined
}

/** True when a text was sent by the team (not received from the lead). */
export function isOutboundText(row: any): boolean {
  if (typeof row?.isIncoming === 'boolean') return !row.isIncoming
  if (typeof row?.direction === 'string') return !/^in/i.test(row.direction)
  if (typeof row?.status === 'string' && /received/i.test(row.status)) return false
  return true
}

/** True when an email was sent to the lead by a team member (not received from them). */
export function isAgentEmail(row: any, personEmails: string[]): boolean {
  if (row?.dispatched === false && !row?.sentAt) return false
  const from = String(row?.fromEmail || '').trim().toLowerCase()
  if (from && personEmails.includes(from)) return false
  if (typeof row?.isIncoming === 'boolean') return !row.isIncoming
  return true
}

/**
 * SureSend calls (either direction), outbound texts and agent emails for one
 * person, newest of each. Three calls to the Partner API.
 */
export async function personContactHistory(
  personId: string,
  personEmails: string[] = [],
): Promise<PersonContactHistory> {
  const id = encodeURIComponent(personId)
  const emails = personEmails.map((e) => e.trim().toLowerCase())
  const [calls, texts, mails] = await Promise.all([
    request<{ calls?: any[] }>(`/calls?personId=${id}&limit=1`),
    request<{ textMessages?: any[]; data?: any[] }>(`/textMessages?personId=${id}&limit=10`),
    request<{ emailMessages?: any[] }>(`/emailMessages?personId=${id}&limit=10`),
  ])
  const out: PersonContactHistory = {}
  const call = (calls.calls || [])[0]
  const callAt = rowTime(call, ['occurredAt', 'createdAt'])
  if (callAt) out.lastCall = { at: callAt, ...(call?.userId ? { by: String(call.userId) } : {}) }
  const text = (texts.textMessages || texts.data || []).find(isOutboundText)
  const textAt = rowTime(text, ['sentAt', 'occurredAt', 'createdAt'])
  if (textAt) out.lastText = { at: textAt, ...(text?.userId ? { by: String(text.userId) } : {}) }
  const mail = (mails.emailMessages || []).find((row) => isAgentEmail(row, emails))
  const mailAt = rowTime(mail, ['sentAt', 'createdAt'])
  if (mailAt) out.lastEmail = { at: mailAt, ...(mail?.userId ? { by: String(mail.userId) } : {}) }
  return out
}
