import type { Logger } from 'pino'
import type { AppConfig } from '../config.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { SiteUserModel } from '../models/SiteUser.js'
import type MagicLinkService from './magicLink.js'
import type SendGridService from './sendgrid.js'
import type SearchesService from './searches.js'
import { openPixelTag, trackedListingUrl } from './emailEngagement.js'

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

const GOLD = '#7d6824'
const NAVY = '#0F1621'
const MAGIC_TTL_DAYS = 30

function escapeHtml(s: string | undefined | null): string {
  if (!s) return ''
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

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

    const cards = opts.listings.length
      ? opts.listings
          .map((l) => {
            const price = formatPrice(l.listPrice)
            const details = [
              l.beds != null ? `${l.beds} bed` : null,
              l.baths != null ? `${l.baths} bath` : null,
              l.sqft != null
                ? `${Number(l.sqft).toLocaleString()} sqft`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')
            const href = trackedListingUrl(
              `${baseUrl}${l.urlPath.startsWith('/') ? l.urlPath : `/${l.urlPath}`}`,
              { ...engagement, mlsNumber: l.mlsNumber },
            )
            const img = l.imageUrl
              ? `<img src="${escapeHtml(l.imageUrl)}" alt="" width="120" height="90"
                  style="width:120px;height:90px;object-fit:cover;border-radius:8px;display:block" />`
              : `<div style="width:120px;height:90px;background:#e5e7eb;border-radius:8px"></div>`

            return `<tr>
              <td style="padding:12px 0;border-bottom:1px solid #f3f4f6">
                <table width="100%" cellpadding="0" cellspacing="0"><tr>
                  <td width="132" valign="top">${img}</td>
                  <td valign="top" style="padding-left:14px">
                    <a href="${escapeHtml(href)}" style="text-decoration:none;color:#111827">
                      <p style="margin:0 0 4px;font-size:15px;font-weight:700;color:#111827">${escapeHtml(l.addressLine)}</p>
                    </a>
                    ${l.cityLine ? `<p style="margin:0 0 6px;font-size:13px;color:#6b7280">${escapeHtml(l.cityLine)}</p>` : ''}
                    ${price ? `<p style="margin:0 0 6px;font-size:16px;font-weight:700;color:${GOLD}">${escapeHtml(price)}</p>` : ''}
                    ${details ? `<p style="margin:0;font-size:13px;color:#6b7280">${escapeHtml(details)}</p>` : ''}
                  </td>
                </tr></table>
              </td>
            </tr>`
          })
          .join('')
      : ''

    const listingsBlock = opts.listings.length
      ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px">${cards}</table>`
      : `<p style="margin:0 0 24px;font-size:15px;color:#6b7280;line-height:1.6">
          Your search is ready — open it anytime to browse matching homes.
        </p>`

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:32px 16px"><tr><td>
  <table width="600" align="center" cellpadding="0" cellspacing="0"
    style="background:#ffffff;border-radius:12px;overflow:hidden;max-width:600px;margin:0 auto;box-shadow:0 1px 3px rgba(0,0,0,0.08)">
    <tr><td style="background:${NAVY};padding:24px 32px">
      <p style="margin:0;color:#ffffff;font-size:20px;font-weight:700">${escapeHtml(team)}</p>
      <p style="margin:4px 0 0;color:rgba(255,255,255,0.75);font-size:13px">${escapeHtml(backendTenant.brand.brokerage)}</p>
    </td></tr>
    <tr><td style="padding:32px">
      <p style="margin:0 0 16px;font-size:16px;color:#374151">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 8px;font-size:16px;color:#374151;line-height:1.6">
        ${escapeHtml(team)} added a new saved search for you:
      </p>
      <p style="margin:0 0 24px;font-size:18px;font-weight:700;color:#111827">
        ${escapeHtml(opts.searchName)}
      </p>
      <p style="margin:0 0 12px;font-size:14px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em">
        Matching homes
      </p>
      ${listingsBlock}
      <table width="100%" cellpadding="0" cellspacing="0" style="margin:28px 0 16px"><tr><td align="center">
        <a href="${escapeHtml(opts.viewUrl)}"
          style="display:inline-block;background:${GOLD};color:#ffffff;text-decoration:none;
                 font-size:15px;font-weight:600;padding:14px 32px;border-radius:8px">
          View your saved search &rarr;
        </a>
      </td></tr></table>
      <p style="margin:0;font-size:13px;color:#9ca3af;line-height:1.6;text-align:center">
        This secure link signs you in automatically. It expires in ${MAGIC_TTL_DAYS} days.
      </p>
    </td></tr>
    <tr><td style="padding:16px 32px 28px;border-top:1px solid #f3f4f6">
      <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5;text-align:center">
        ${escapeHtml(team)} · ${escapeHtml(backendTenant.brand.domainDisplay)}
      </p>
    </td></tr>
  </table>
</td></tr></table>
${openPixelTag(baseUrl, engagement)}
</body></html>`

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
