import type { Logger } from 'pino'
import type { AppConfig } from '../config.js'
import {
  RepliersWebhookEventModel,
  RepliersWebhookSubscriptionModel,
} from '../models/RepliersWebhook.js'
import type SendGridService from './sendgrid.js'
import type RepliersClients from './repliers/clients.js'
import { generateUnsubscribeToken } from '../lib/unsubscribeToken.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { openPixelTag, trackedListingUrl } from './emailEngagement.js'
import { isCommercialListing } from '../config/excludedPropertyTypes.js'

// ── Payload shape emitted by Repliers for listing.updated events ─────────────
interface ListingUpdatedPayload {
  event?: string
  mlsNumber?: string
  clientId?: number
  searchId?: number
  listing?: {
    mlsNumber?: string
    listPrice?: number
    soldPrice?: number
    lastStatus?: string
    status?: string
    address?: {
      streetNumber?: string
      streetName?: string
      streetSuffix?: string
      unitNum?: string
      city?: string
      state?: string
      zip?: string
    }
    details?: {
      numBedrooms?: number | string
      numBathrooms?: number | string
      sqft?: number | string
      propertyType?: string
    }
    images?: Array<{ smallUrl?: string; largeUrl?: string }>
    map?: { latitude?: number; longitude?: number }
    updatedOn?: string
    boardId?: number | string
  }
}

export interface ProcessResult {
  processed: number
  failed: number
  skipped: number
}

export interface RegisterWebhookResult {
  webhookId: number
  subscriptionId: string
}

export class ListingAlertsService {
  constructor(
    private logger: Logger,
    private config: AppConfig,
    private sendgrid: SendGridService,
    private repliersClients: RepliersClients,
  ) {}

  // ── Queue drain ────────────────────────────────────────────────────────────

  /**
   * Pull a batch of `received` events and process each one. Marks events as
   * `processed`, `skipped`, or `failed` after attempting dispatch.
   */
  async processWebhookEvents(batchSize = 50): Promise<ProcessResult> {
    const result: ProcessResult = { processed: 0, failed: 0, skipped: 0 }

    // Atomically claim a batch: flip status to 'processing' so concurrent
    // runs don't double-deliver.
    const events = await RepliersWebhookEventModel.find({
      status: 'received',
    })
      .sort({ createdAt: 1 })
      .limit(batchSize)
      .lean()

    if (events.length === 0) return result

    // Claim them all at once before doing async work.
    const ids = events.map((e) => e._id)
    await RepliersWebhookEventModel.updateMany(
      { _id: { $in: ids }, status: 'received' },
      { $set: { status: 'processing' } },
    )

    for (const event of events) {
      try {
        const handled = await this.dispatchEvent(
          event.event,
          event.payload as Record<string, unknown>,
        )
        const nextStatus = handled ? 'processed' : 'skipped'
        await RepliersWebhookEventModel.updateOne(
          { _id: event._id },
          { $set: { status: nextStatus, processedAt: new Date() } },
        )
        if (handled) result.processed++
        else result.skipped++
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        this.logger.error(
          { err, data: { eventId: String(event._id), event: event.event } },
          '[ListingAlertsService] failed to process event',
        )
        await RepliersWebhookEventModel.updateOne(
          { _id: event._id },
          { $set: { status: 'failed', error: msg, processedAt: new Date() } },
        )
        result.failed++
      }
    }

    return result
  }

  // ── Event dispatcher ───────────────────────────────────────────────────────

  private async dispatchEvent(
    eventName: string,
    payload: Record<string, unknown>,
  ): Promise<boolean> {
    if (eventName === 'listing.updated' || eventName === 'listing.new') {
      await this.handleListingUpdated(payload as ListingUpdatedPayload)
      return true
    }
    this.logger.debug(
      { data: { event: eventName } },
      '[ListingAlertsService] no handler for event — skipping',
    )
    return false
  }

  // ── listing.updated / listing.new handler ──────────────────────────────────

  private async handleListingUpdated(payload: ListingUpdatedPayload): Promise<void> {
    const clientId = payload.clientId
    const listing = payload.listing ?? {}
    const mlsNumber = listing.mlsNumber ?? payload.mlsNumber

    // Commercial listings never go out in alerts (Andy, 2026-12-16).
    if (isCommercialListing(listing)) return

    if (!clientId) {
      this.logger.warn(
        { data: { mlsNumber } },
        '[ListingAlertsService] listing.updated has no clientId — cannot notify',
      )
      return
    }

    // Fetch client from Repliers to get email + prefs.
    let client: Awaited<ReturnType<RepliersClients['get']>>['client'] | null = null
    try {
      const resp = await this.repliersClients.get(clientId)
      client = resp.client as typeof client
    } catch (err) {
      this.logger.error(
        { err, data: { clientId } },
        '[ListingAlertsService] failed to fetch client for listing alert',
      )
      return
    }

    const email = (client as Record<string, unknown>)?.['email'] as string | undefined
    const fname = (client as Record<string, unknown>)?.['fname'] as string | undefined
    const emailPref = (client as Record<string, unknown>)?.['preferences'] as
      | { email?: boolean; unsubscribe?: boolean }
      | undefined

    if (!email) {
      this.logger.warn(
        { data: { clientId } },
        '[ListingAlertsService] client has no email — skipping alert',
      )
      return
    }

    // Respect opt-out.
    if (emailPref?.email === false || emailPref?.unsubscribe === true) {
      this.logger.info(
        { data: { clientId, email } },
        '[ListingAlertsService] client opted out of email — skipping alert',
      )
      return
    }

    const unsubUrl = this.buildUnsubscribeUrl(email)
    const listingUrl = this.buildListingUrl(mlsNumber, listing.boardId, email)
    const { subject, html, text } = this.buildEmailContent({
      email,
      fname,
      listing,
      listingUrl,
      unsubUrl,
    })

    await this.sendgrid.send({
      to: { email, name: fname },
      fromName: backendTenant.brand.teamName,
      subject,
      html,
      text,
    })

    this.logger.info(
      { data: { clientId, email, mlsNumber, event: 'listing.updated' } },
      '[ListingAlertsService] listing alert sent',
    )
  }

  // ── Webhook registration ───────────────────────────────────────────────────

  /**
   * Register a new webhook subscription with Repliers for `event` and store it
   * locally so the handshake receiver can match it.
   */
  async registerWebhook(
    event: string,
    targetUrl: string,
  ): Promise<RegisterWebhookResult> {
    const repliersUrl = `${this.config.repliers.base_url}/webhooks`

    const resp = await fetch(repliersUrl, {
      method: 'POST',
      headers: {
        'REPLIERS-API-KEY': this.config.repliers.api_key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ event, targetUrl }),
    })

    if (!resp.ok) {
      const body = await resp.text()
      throw new Error(
        `Repliers webhook registration failed: ${resp.status} ${body}`,
      )
    }

    const data = (await resp.json()) as Record<string, unknown>
    const webhookId = Number(data['webhookId'] ?? data['id'] ?? 0)
    if (!webhookId) {
      throw new Error('Repliers did not return a webhookId')
    }

    // Persist locally so the POST / handshake receiver can match by webhookId.
    const sub = await RepliersWebhookSubscriptionModel.create({
      webhookId,
      event,
      targetUrl,
      hookSecret: '',
      active: false, // becomes true after handshake
    })

    this.logger.info(
      { data: { webhookId, event, targetUrl } },
      '[ListingAlertsService] webhook registered — awaiting handshake',
    )

    return { webhookId, subscriptionId: sub.id as string }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private buildUnsubscribeUrl(email: string): string {
    const secret = this.config.unsubscribe.hmac_secret
    const token = generateUnsubscribeToken(email, secret)
    const params = new URLSearchParams({ email, token })
    const base = backendTenant.brand.siteUrl
    return `${base}/unsubscribe?${params.toString()}`
  }

  private buildListingUrl(
    mlsNumber: string | undefined,
    boardId: string | number | undefined,
    email?: string,
  ): string {
    if (!mlsNumber) return backendTenant.brand.siteUrl
    const template = this.config.eventsCollection.propertyUrl
    const base = template
      .replace('[MLS_NUMBER]', mlsNumber)
      .replace('[BOARD_ID]', String(boardId ?? ''))
      .replace(/\?boardId=$/, '') // strip empty boardId param
    if (!email) return base
    // Bind the recipient so a click identifies the lead (Ruuster parity).
    return trackedListingUrl(base, { email, mlsNumber, campaign: 'listing_alert' })
  }

  private buildEmailContent(opts: {
    email: string
    fname?: string
    listing: ListingUpdatedPayload['listing']
    listingUrl: string
    unsubUrl: string
  }): { subject: string; html: string; text: string } {
    const { email, fname, listing = {}, listingUrl, unsubUrl } = opts
    const address = listing.address ?? {}
    const details = listing.details ?? {}
    const images = listing.images ?? []

    const streetParts = [
      address.streetNumber,
      address.streetName,
      address.streetSuffix,
    ].filter(Boolean)
    if (address.unitNum) streetParts.push(`#${address.unitNum}`)
    const streetLine = streetParts.join(' ') || 'Address on file'
    const cityLine = [address.city, address.state, address.zip]
      .filter(Boolean)
      .join(', ')
    const fullAddress = cityLine ? `${streetLine}, ${cityLine}` : streetLine

    const price = listing.listPrice
      ? `$${listing.listPrice.toLocaleString()}`
      : listing.soldPrice
        ? `Sold at $${listing.soldPrice.toLocaleString()}`
        : null

    const greeting = fname ? `Hi ${fname},` : 'Hi,'
    const subject = price
      ? `Listing update: ${streetLine} — ${price}`
      : `Listing update: ${streetLine}`

    const imgHtml =
      images[0]?.largeUrl || images[0]?.smallUrl
        ? `<img src="${images[0].largeUrl ?? images[0].smallUrl}" alt="${escapeHtml(streetLine)}"
            style="width:100%;max-width:600px;border-radius:8px;display:block;margin:0 auto 24px" />`
        : ''

    const bedsStr =
      details.numBedrooms != null ? `${details.numBedrooms} bed` : null
    const bathsStr =
      details.numBathrooms != null ? `${details.numBathrooms} bath` : null
    const sqftStr =
      details.sqft != null
        ? `${Number(details.sqft).toLocaleString()} sqft`
        : null
    const detailParts = [bedsStr, bathsStr, sqftStr].filter(Boolean)

    const teamColor = '#1d4ed8' // brand blue

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:32px 16px">
<tr><td>
  <table width="600" align="center" cellpadding="0" cellspacing="0"
    style="background:#ffffff;border-radius:12px;overflow:hidden;max-width:600px;margin:0 auto;box-shadow:0 1px 3px rgba(0,0,0,0.1)">

    <!-- Header -->
    <tr><td style="background:${teamColor};padding:24px 32px">
      <p style="margin:0;color:#ffffff;font-size:20px;font-weight:700;letter-spacing:-0.3px">
        ${escapeHtml(backendTenant.brand.teamName)}
      </p>
      <p style="margin:4px 0 0;color:rgba(255,255,255,0.8);font-size:13px">
        ${escapeHtml(backendTenant.brand.brokerage)}
      </p>
    </td></tr>

    <!-- Body -->
    <tr><td style="padding:32px">
      <p style="margin:0 0 16px;font-size:16px;color:#374151">${greeting}</p>
      <p style="margin:0 0 24px;font-size:16px;color:#374151;line-height:1.6">
        A listing in your saved search has been updated. Here are the latest details:
      </p>

      ${imgHtml}

      <!-- Listing card -->
      <table width="100%" cellpadding="0" cellspacing="0"
        style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;margin-bottom:24px">
        <tr><td style="padding:20px 24px">
          <p style="margin:0 0 4px;font-size:18px;font-weight:700;color:#111827">
            ${escapeHtml(streetLine)}
          </p>
          ${cityLine ? `<p style="margin:0 0 12px;font-size:14px;color:#6b7280">${escapeHtml(cityLine)}</p>` : ''}
          ${price ? `<p style="margin:0 0 12px;font-size:22px;font-weight:700;color:${teamColor}">${escapeHtml(price)}</p>` : ''}
          ${
            detailParts.length
              ? `<p style="margin:0;font-size:14px;color:#6b7280">${detailParts.map(escapeHtml).join(' &nbsp;·&nbsp; ')}</p>`
              : ''
          }
        </td></tr>
      </table>

      <!-- CTA -->
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px">
        <tr><td align="center">
          <a href="${listingUrl}"
            style="display:inline-block;background:${teamColor};color:#ffffff;text-decoration:none;
                   font-size:15px;font-weight:600;padding:14px 32px;border-radius:8px">
            View Listing &rarr;
          </a>
        </td></tr>
      </table>

      <p style="margin:0;font-size:14px;color:#6b7280;line-height:1.6">
        You're receiving this because you saved a property search on
        <a href="${backendTenant.brand.siteUrl}" style="color:${teamColor}">${backendTenant.brand.domainDisplay}</a>.
      </p>
    </td></tr>

    <!-- Footer -->
    <tr><td style="border-top:1px solid #e5e7eb;padding:20px 32px;background:#f9fafb;text-align:center">
      <p style="margin:0 0 8px;font-size:12px;color:#9ca3af">
        ${escapeHtml(backendTenant.brand.teamName)} &bull; ${escapeHtml(backendTenant.brand.brokerage)}
      </p>
      <p style="margin:0;font-size:12px;color:#9ca3af">
        <a href="${unsubUrl}" style="color:#9ca3af">Unsubscribe</a> from listing alerts
      </p>
    </td></tr>

  </table>
</td></tr>
</table>
${openPixelTag(backendTenant.brand.siteUrl, { email, campaign: 'listing_alert' })}
</body>
</html>`

    const text = [
      greeting,
      '',
      'A listing in your saved search has been updated:',
      '',
      fullAddress,
      price ?? '',
      detailParts.join(' · '),
      '',
      `View listing: ${listingUrl}`,
      '',
      `Unsubscribe: ${unsubUrl}`,
    ]
      .filter((l) => l !== null)
      .join('\n')

    return { subject, html, text }
  }
}

function escapeHtml(s: string | undefined | null): string {
  if (!s) return ''
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
