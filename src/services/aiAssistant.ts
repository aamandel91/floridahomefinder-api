import { ApiError } from '../lib/errors.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { repliersListings } from './instances.js'
import { ClubModel } from '../models/Club.js'
import {
  applyClubSlugToSearchParams,
  matchClubSlugInPrompt,
  type ClubPromptHint,
} from './aiAssistantClubMatch.js'
import {
  applyPromptFilters,
  describeAppliedFilters,
} from './aiAssistantPromptFilters.js'
import { looksSpanish, TRANSLATE_TO_ENGLISH_PROMPT } from './aiAssistantLanguage.js'
import { probeAssistantMatchCount } from './aiAssistantSearchProbe.js'
import { fallbackAssistantReply } from './aiAssistantFallback.js'
import { applyPromptCity } from './aiAssistantCity.js'

const OPENAI_API_KEY = process.env['OPENAI_API_KEY'] ?? ''
const OPENAI_MODEL = process.env['OPENAI_MODEL'] ?? 'gpt-4o-mini'

export type AssistantHistoryMessage = {
  role: 'user' | 'assistant'
  content: string
}

export type AssistantChatResult = {
  message: string
  nlpId?: string
  searchSummary?: string
  /** Repliers NLP → listings query params for the frontend search filters. */
  searchParams?: Record<string, string | string[]>
  viewAllPath?: string
  matchCount?: number | null
}

let cachedClubHints: ClubPromptHint[] | null = null
let clubHintsCachedAt = 0
const CLUB_HINTS_TTL_MS = 10 * 60 * 1000

async function publishedClubHints(): Promise<ClubPromptHint[]> {
  if (cachedClubHints && Date.now() - clubHintsCachedAt < CLUB_HINTS_TTL_MS) {
    return cachedClubHints
  }
  const rows = await ClubModel.find({ status: 'published' })
    .select('name slug')
    .sort({ orderIndex: 1, slug: 1 })
    .lean()
  cachedClubHints = rows.map((r) => ({
    name: String(r.name),
    slug: String(r.slug),
  }))
  clubHintsCachedAt = Date.now()
  return cachedClubHints
}

function buildViewAllPath(
  params: Record<string, unknown> | undefined,
): string | undefined {
  if (!params || !Object.keys(params).length) return undefined
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) {
      value.forEach((v) => qs.append(key, String(v)))
    } else {
      qs.append(key, String(value))
    }
  }
  const query = qs.toString()
  return query ? `/search/map?${query}` : '/search/map'
}

/** Parse Repliers NLP `request.url` query string (supports repeated keys). */
function parseNlpUrlQuery(url: string): Record<string, unknown> {
  const sp = new URL(url).searchParams
  const out: Record<string, unknown> = {}
  for (const key of new Set(sp.keys())) {
    const all = sp.getAll(key)
    out[key] = all.length > 1 ? all : all[0]!
  }
  return out
}

type NlpLocation = {
  locationId?: string
  name?: string
  type?: string
  address?: {
    city?: string
    neighborhood?: string
    area?: string
  }
}

type NlpPayload = {
  nlpId?: string
  request?: {
    url?: string
    summary?: string
    params?: Record<string, string>
    body?: Record<string, unknown> | null
    locations?: NlpLocation[]
  }
}

/**
 * Fold NLP `locations[]` into filter params the frontend search understands.
 * Repliers often resolves place names into locationId + boundary without putting
 * city= on the URL.
 */
function mergeNlpLocations(
  queryParams: Record<string, unknown>,
  locations: NlpLocation[] | undefined,
): Record<string, unknown> {
  if (!locations?.length) return queryParams

  const out = { ...queryParams }
  const ids = locations
    .map((l) => l.locationId)
    .filter((id): id is string => Boolean(id))

  if (ids.length) {
    out['locationId'] = ids.length === 1 ? ids[0] : ids
    const namePairs = locations
      .filter((l) => l.locationId && l.name)
      .map((l) => `${l.locationId}:${l.name}`)
    if (namePairs.length) {
      out['locationNames'] = namePairs.join('|')
    }
    return out
  }

  // Fallback to name filters when locationId is missing
  const cities = [
    ...new Set(
      locations
        .map((l) => l.address?.city || (l.type?.includes('city') ? l.name : undefined))
        .filter((c): c is string => Boolean(c)),
    ),
  ]
  const neighborhoods = [
    ...new Set(
      locations
        .map((l) =>
          l.address?.neighborhood ||
          (l.type === 'neighborhood' ? l.name : undefined),
        )
        .filter((n): n is string => Boolean(n)),
    ),
  ]
  if (cities.length && !out['city']) {
    out['city'] = cities.length === 1 ? cities[0] : cities
  }
  if (neighborhoods.length && !out['neighborhood']) {
    out['neighborhood'] =
      neighborhoods.length === 1 ? neighborhoods[0] : neighborhoods
  }
  return out
}

/**
 * NLP without bundled listings — filters only. The site search page applies
 * these filters so the real list + map update (and fitBounds).
 */
async function nlpToSearchParams(
  prompt: string,
  nlpId?: string,
  /** Other texts to look for a city in, in order, when Repliers returns none. */
  cityFallbackPrompts: string[] = [],
): Promise<{
  nlpId?: string
  summary: string
  queryParams: Record<string, unknown>
  visualCriteriaDropped: boolean
}> {
  const nlpResult = (await repliersListings.nlp({
    prompt,
    nlpId,
    listings: false,
  })) as NlpPayload

  const summary =
    nlpResult.request?.summary ?? 'Here are homes that match your search.'

  const hadImageSearch =
    nlpResult.request?.body != null &&
    typeof nlpResult.request.body === 'object' &&
    'imageSearchItems' in (nlpResult.request.body as object)

  let queryParams: Record<string, unknown> = nlpResult.request?.url
    ? parseNlpUrlQuery(nlpResult.request.url)
    : { ...(nlpResult.request?.params ?? {}) }

  // Drop image-search body keys — account may not have that add-on
  queryParams = mergeNlpLocations(queryParams, nlpResult.request?.locations)

  // Normalize Repliers NLP bath field → site filter key
  if (queryParams['minBathrooms'] != null && queryParams['minBaths'] == null) {
    queryParams['minBaths'] = queryParams['minBathrooms']
    delete queryParams['minBathrooms']
  }

  // SR-74: pin every criterion named in the prompt to a real parameter.
  // NLP drops A-rated schools, sends only the condo class for a minimum
  // floor, and returns bare status=U for pending — the reply must never
  // claim a filter that is not in this final param set.
  queryParams = applyPromptFilters(prompt, queryParams)

  const clubs = await publishedClubHints()
  const club = matchClubSlugInPrompt(prompt, clubs)
  if (club) {
    queryParams = applyClubSlugToSearchParams(queryParams, club.slug)
  }

  queryParams = applyPromptCity(queryParams, [prompt, ...cityFallbackPrompts])

  return {
    nlpId: nlpResult.nlpId,
    summary,
    queryParams,
    visualCriteriaDropped: hadImageSearch,
  }
}

async function openAiChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
): Promise<string> {
  if (!OPENAI_API_KEY) {
    throw new ApiError(
      'AI assistant is not configured (missing OPENAI_API_KEY).',
      503,
    )
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      temperature: 0.4,
      max_tokens: 600,
      messages,
    }),
  })

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
    error?: { message?: string }
  }

  if (!res.ok) {
    throw new ApiError(
      data.error?.message || 'OpenAI request failed',
      res.status >= 500 ? 502 : 400,
    )
  }

  const text = data.choices?.[0]?.message?.content?.trim()
  if (!text) {
    throw new ApiError('Empty response from OpenAI', 502)
  }
  return text
}

/** English version of a Spanish search; the original text if translation fails. */
async function translateToEnglish(text: string): Promise<string> {
  try {
    const english = await openAiChat([
      { role: 'system', content: TRANSLATE_TO_ENGLISH_PROMPT },
      { role: 'user', content: text },
    ])
    return english.replace(/^["']|["']$/g, '').trim() || text
  } catch {
    return text
  }
}

function systemPrompt(): string {
  const brand = backendTenant.brand
  return [
    `You are the AI home search assistant for ${brand.siteName}, a South Florida real estate website.`,
    `Team: ${brand.teamName} (${brand.brokerage}).`,
    'Answer clearly and concisely in plain language, in the same language as the user\'s latest message (Spanish or English).',
    'For buying or renting homes, encourage specific criteria (city, beds, budget, must-haves).',
    'When a search is applied and matchCount is greater than zero, say the map and listing list were updated to those filters.',
    'When matchCount is zero, say honestly that no homes currently match — do not imply listings were found.',
    'If you cannot run a property search for the question, answer general real-estate guidance and suggest example searches.',
    'Never claim to be a licensed agent; suggest contacting the team for showings and contracts.',
  ].join(' ')
}

function toSerializableParams(
  queryParams: Record<string, unknown>,
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {}
  for (const [k, v] of Object.entries(queryParams)) {
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) out[k] = v.map(String)
    else out[k] = String(v)
  }
  return out
}

export async function runAssistantChat(input: {
  message: string
  nlpId?: string
  history?: AssistantHistoryMessage[]
}): Promise<AssistantChatResult> {
  const trimmed = input.message.trim()
  if (!trimmed) {
    throw new ApiError('Message is required', 400)
  }

  const history = (input.history ?? []).slice(-8)
  const spanish = looksSpanish(trimmed)

  try {
    const searchPrompt = spanish ? await translateToEnglish(trimmed) : trimmed
    const { nlpId, summary, queryParams, visualCriteriaDropped } =
      await nlpToSearchParams(searchPrompt, input.nlpId, [
        trimmed,
        // Follow-up in the same Repliers session: keep the city named earlier.
        ...(input.nlpId
          ? history.filter((m) => m.role === 'user').map((m) => m.content).reverse()
          : []),
      ])

    const searchParams = toSerializableParams(queryParams)
    const hasFilters = Object.keys(searchParams).length > 0
    const appliedFilters = describeAppliedFilters(searchParams)
    const matchCount = hasFilters
      ? await probeAssistantMatchCount(searchParams)
      : null

    const openAiMessages: Array<{
      role: 'system' | 'user' | 'assistant'
      content: string
    }> = [
      { role: 'system', content: systemPrompt() },
      ...history.map((m) => ({ role: m.role, content: m.content })),
      {
        role: 'user',
        content: [
          `The user's latest message: "${trimmed}"`,
          `MLS search summary: ${summary}`,
          hasFilters
            ? 'Search filters were derived and sent to the site map and listing list.'
            : 'No structured filters were produced — acknowledge and suggest refining.',
          matchCount === 0
            ? 'matchCount: 0. Say no homes currently match these filters on the site. Do not say listings were found or that matches are showing.'
            : matchCount != null && matchCount > 0
              ? `matchCount: ${matchCount}. You may say the map and list now show homes matching these filters (do not invent addresses).`
              : 'matchCount unknown — say filters were applied but do not claim how many homes matched.',
          appliedFilters.length
            ? `Filters actually applied: ${appliedFilters.join(', ')}. Only claim these criteria were applied. If the user asked for a criterion that is not in this list, say it could not be applied rather than claiming it was.`
            : 'No filters were actually applied — do not claim any criterion (schools, floor, pool, pending, sold, beds, location) was filtered for.',
          visualCriteriaDropped
            ? 'Note: photo/visual preferences cannot be filtered on this account — results use standard MLS fields only; mention briefly if relevant.'
            : '',
          'Write a short, friendly assistant reply (2–4 sentences).',
          spanish ? 'The user wrote in Spanish: reply in Spanish.' : '',
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ]

    let message: string
    try {
      message = await openAiChat(openAiMessages)
    } catch (chatErr) {
      console.warn('[aiAssistant] chat model failed, using plain reply:', (chatErr as Error).message)
      message = fallbackAssistantReply({ spanish, hasFilters, matchCount })
    }

    return {
      message,
      nlpId,
      searchSummary: summary,
      searchParams: hasFilters ? searchParams : undefined,
      viewAllPath: buildViewAllPath(queryParams),
      matchCount,
    }
  } catch (err) {
    const isNlpRejected = err instanceof ApiError && err.status === 406

    if (!isNlpRejected) {
      throw err
    }

    const nlpPayload =
      err instanceof ApiError
        ? (err.opts as { request?: { error?: string } } | undefined)
        : undefined
    const nlpError = nlpPayload?.request?.error

    const openAiMessages: Array<{
      role: 'system' | 'user' | 'assistant'
      content: string
    }> = [
      { role: 'system', content: systemPrompt() },
      ...history.map((m) => ({ role: m.role, content: m.content })),
      {
        role: 'user',
        content: trimmed,
      },
    ]

    if (spanish) {
      openAiMessages.push({ role: 'system', content: 'Reply in Spanish.' })
    }

    if (nlpError) {
      openAiMessages.push({
        role: 'system',
        content: `Note: this message was not a direct MLS search (${nlpError}). Answer helpfully without fabricating listings.`,
      })
    }

    let message: string
    try {
      message = await openAiChat(openAiMessages)
    } catch (chatErr) {
      console.warn('[aiAssistant] chat model failed, using plain reply:', (chatErr as Error).message)
      message = fallbackAssistantReply({ spanish, hasFilters: false, matchCount: null })
    }

    return {
      message,
      nlpId: input.nlpId,
    }
  }
}
