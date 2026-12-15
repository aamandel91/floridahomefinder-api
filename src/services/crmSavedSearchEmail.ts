import type { Logger } from 'pino'
import type { AppConfig } from '../config.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { SiteUserModel } from '../models/SiteUser.js'
import type MagicLinkService from './magicLink.js'
import type SendGridService from './sendgrid.js'
import type SearchesService from './searches.js'
import { openPixelTag, trackedListingUrl } from './emailEngagement.js'
import { brandEmail, button, esc, homeCard, paragraph, sectionTitle } from './emailLayout.js'

export type CrmListingPreview = {
  mlsNumber: string
  listPrice?: number
  addressLine: string
  cityLine: string
  beds?: string | number
  baths?: string | number
  sqft?: string | number
  imageUrl?: string
  urlPath: string
  /** "Move-In Ready" / "Updated Kitchen" / "Updated Bathrooms" (Repliers AI). */
  condition?: string
}

export type CrmSavedSearchNotifyInput = {
  email: string
  firstName?: string
  lastName?: string
  fullName?: string
  phone?: string
  repliersClientId: number
  searchId: number
  searchName: string
  /** Optional previews from the caller; otherwise we load matches from Repliers. */
  listings?: CrmListingPreview[]
}

const MAGIC_TTL_DAYS = 30

function formatPrice(n?: number): string | null {
  if (n == null || n <= 0) return null
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(n)
}

function listingFromMatch(raw: Record<string, unknown>): CrmListingPreview | null {
  const listing =
    (raw['listing'] as Record<string, unknown> | undefined) || raw
  const mlsNumber = String(listing['mlsNumber'] || '')
  if (!mlsNumber) return null

  const address = (listing['address'] || {}) as Record<string, unknown>
  const streetParts = [
    address['streetNumber'],
    address['streetDirectionPrefix'] || address['streetDirection'],
    address['streetName'],
    address['streetSuffix'],
  ]
    .filter(Boolean)
    .map(String)
  if (address['unitNumber'] || address['unitNum']) {
    streetParts.push(`#${address['unitNumber'] || address['unitNum']}`)
  }
  const addressLine = streetParts.join(' ') || 'Address on file'
  const cityLine = [address['city'], address['state'], address['zip']]
    .filter(Boolean)
    .map(String)
    .join(', ')

  const details = (listing['details'] || {}) as Record<string, unknown>
  const images = listing['images']
  let imageUrl: string | undefined
  if (Array.isArray(images) && images.length) {
    const first = images[0]
    if (typeof first === 'string') {
      imageUrl = first.startsWith('http')
        ? first
        : `https://cdn.repliers.io/${first}?class=medium`
    } else if (first && typeof first === 'object') {
      const obj = first as Record<string, unknown>
      imageUrl =
        (obj['largeUrl'] as string) ||
        (obj['mediumUrl'] as string) ||
        (obj['smallUrl'] as string) ||
        undefined
    }
  }

  return {
    mlsNumber,
    listPrice:
      typeof listing['listPrice'] === 'number'
        ? (listing['listPrice'] as number)
        : undefined,
    addressLine,
    cityLine,
    beds: (details['numBedrooms'] as string | number) ?? undefined,
    baths: (details['numBathrooms'] as string | number) ?? undefined,
    sqft: (details['sqft'] as string | number) ?? undefined,
    imageUrl,
    urlPath: `/listing/${mlsNumber}`,
  }
}

/**
 * CRM-created saved search → lead email (magic link + listing preview).
 * Lives on the backend next to Repliers webhook listing alerts / SendGrid.
 */
export class CrmSavedSearchEmailService {
  constructor(
    private logger: Logger,
    private config: AppConfig,
    private sendgrid: SendGridService,
    private magicLink: MagicLinkService,
    private searches: SearchesService,
  ) {}

  async notify(input: CrmSavedSearchNotifyInput): Promise<{
    sent: boolean
    skipped?: string
    viewUrl?: string
    listingCount: number
  }> {
    const email = input.email.trim().toLowerCase()
    if (!email) {
      return { sent: false, skipped: 'missing-email', listingCount: 0 }
    }

    const user = await this.findOrCreateSiteUser(input)
    const { url: viewUrl } = await this.magicLink.generate({
      userId: String(user._id),
      purpose: 'crm_saved_search',
      destinationPath: '/account/saved-searches',
      ttlDays: MAGIC_TTL_DAYS,
    })

    let listings = input.listings?.filter((l) => l.mlsNumber) || []
    if (!listings.length && input.searchId) {
      listings = await this.loadMatches(input.searchId)
    }

    const { subject, html, text } = this.buildEmail({
      email,
      firstName:
        input.firstName ||
        input.fullName?.split(/\s+/)[0] ||
        undefined,
      searchName: input.searchName || 'Your saved search',
      searchId: input.searchId,
      viewUrl,
      listings,
    })

    const result = await this.sendgrid.send({
      to: { email, name: input.fullName || input.firstName },
      fromName: backendTenant.brand.teamName,
      subject,
      html,
      text,
    })

    if (result.skipped === 'sendgrid-disabled') {
      this.logger.warn(
        { data: { email, searchId: input.searchId } },
        '[CrmSavedSearchEmail] SENDGRID_API_KEY unset — email skipped',
      )
      return {
        sent: false,
        skipped: 'sendgrid-disabled',
        viewUrl,
        listingCount: listings.length,
      }
    }

    this.logger.info(
      {
        data: {
          email,
          searchId: input.searchId,
          listingCount: listings.length,
          messageId: result.messageId,
        },
      },
      '[CrmSavedSearchEmail] saved-search email sent',
    )

    return {
      sent: true,
      viewUrl,
      listingCount: listings.length,
    }
  }

  private async findOrCreateSiteUser(input: CrmSavedSearchNotifyInput) {
    const email = input.email.trim().toLowerCase()
    const existing = await SiteUserModel.findOne({ email })
    if (existing) {
      const updates: Record<string, unknown> = {}
      if (!existing.repliersClientId && input.repliersClientId) {
        updates['repliersClientId'] = input.repliersClientId
      }
      if (!existing.name && input.fullName) updates['name'] = input.fullName
      if (!existing.phone && input.phone) updates['phone'] = input.phone
      if (Object.keys(updates).length) {
        await SiteUserModel.updateOne({ _id: existing._id }, { $set: updates })
      }
      return existing
    }

    return SiteUserModel.create({
      email,
      name: input.fullName || undefined,
      phone: input.phone || undefined,
      repliersClientId: input.repliersClientId,
      favorites: [],
      searchHistory: [],
    })
  }

  private async loadMatches(searchId: number): Promise<CrmListingPreview[]> {
    try {
      const resp = await this.searches.getMatches({
        searchId,
        resultsPerPage: 6,
        status: 'A',
        sortBy: 'updatedOnDesc',
      })
      return (resp.matches || [])
        .map((m) => listingFromMatch(m as Record<string, unknown>))
        .filter((x): x is CrmListingPreview => Boolean(x))
    } catch (err) {
      this.logger.warn(
        { err, data: { searchId } },
        '[CrmSavedSearchEmail] failed to load search matches',
      )
      return []
    }
  }

  private buildEmail(opts: {
    email: string
    firstName?: string
    searchName: string
    searchId?: number
    viewUrl: string
    listings: CrmListingPreview[]
  }): { subject: string; html: string; text: string } {
    const team = backendTenant.brand.teamName
    const baseUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
    const engagement = {
      email: opts.email,
      campaign: `welcome:${opts.searchId ?? 'manual'}`,
    }
    const greeting = opts.firstName ? `Hi ${opts.firstName},` : 'Hi,'
    const subject = `${team} added a new saved search for you`

    const cards = opts.listings
      .map((l) => {
        const details = [
          l.beds != null ? `${l.beds} bd` : null,
          l.baths != null ? `${l.baths} ba` : null,
          l.sqft != null ? `${Number(l.sqft).toLocaleString('en-US')} sqft` : null,
        ]
          .filter(Boolean)
          .join(' · ')
        const href = trackedListingUrl(
          `${baseUrl}${l.urlPath.startsWith('/') ? l.urlPath : `/${l.urlPath}`}`,
          { ...engagement, mlsNumber: l.mlsNumber },
        )
        return homeCard({
          url: href,
          imageUrl: l.imageUrl,
          headline: formatPrice(l.listPrice) || 'Price on request',
          details,
          addressLine: l.addressLine,
          cityLine: l.cityLine,
        })
      })
      .join('')

    const body = [
      paragraph(`${esc(greeting)} we set up a home search for you: <strong>${esc(opts.searchName)}</strong>. You’ll get an email when new homes match.`),
      opts.listings.length ? sectionTitle('Homes that match today') + cards : paragraph('Your search is ready. Open it anytime to browse matching homes.'),
      button('See my search', opts.viewUrl),
    ].join('')
    const html = brandEmail({
      headline: 'We set up a home search for you',
      body: body + openPixelTag(baseUrl, engagement),
      why: `You get this because ${team} set up this search for you on ${backendTenant.brand.domainDisplay}.`,
    })

    const text = [
      greeting,
      '',
      `${team} added a new saved search for you: ${opts.searchName}`,
      '',
      opts.listings.length
        ? `Matching homes:\n${opts.listings
            .map(
              (l) =>
                `- ${l.addressLine}${l.cityLine ? `, ${l.cityLine}` : ''}${
                  l.listPrice ? ` — ${formatPrice(l.listPrice)}` : ''
                }`,
            )
            .join('\n')}`
        : 'Open the link below to browse matching homes.',
      '',
      `View your saved search: ${opts.viewUrl}`,
    ].join('\n')

    return { subject, html, text }
  }
}
