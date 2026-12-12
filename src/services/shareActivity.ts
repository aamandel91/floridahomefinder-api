import { listingUrl, type LeadActivity } from './leadActivity.js'

/**
 * Ruuster parity — "share".
 *
 * Logged-in leads sharing a listing (native share sheet or copy-link) are a
 * strong intent signal: the event lands on the SureSend timeline with the
 * listing and the share method.
 */

export const SHARE_METHODS = ['share_sheet', 'copy_link'] as const
export type ShareMethod = (typeof SHARE_METHODS)[number]

export function isShareMethod(value: unknown): value is ShareMethod {
  return (
    typeof value === 'string' &&
    (SHARE_METHODS as readonly string[]).includes(value)
  )
}

export function buildShareActivity(input: {
  email: string
  mlsNumber: string
  method: ShareMethod
  address?: string
  price?: number
}): LeadActivity {
  return {
    email: input.email,
    eventType: 'share',
    ruusterEvent: 'lead.share',
    property: {
      mlsNumber: input.mlsNumber,
      ...(input.address ? { address: input.address } : {}),
      ...(input.price ? { price: input.price } : {}),
      url: listingUrl(input.mlsNumber),
    },
    metadata: {
      method: input.method,
    },
  }
}
