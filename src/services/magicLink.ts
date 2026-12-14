import crypto from 'node:crypto'
import type { Logger } from 'pino'
import { MagicLinkModel } from '../models/MagicLink.js'
import { tenant as backendTenant } from '../config/tenant.config.js'

export interface MagicLinkGenerateOpts {
  userId: string
  purpose: string
  destinationPath?: string
  ttlDays?: number
  /** Reusable until expiry (one token shared by every link in an email). */
  reusable?: boolean
}

export interface MagicLinkRedeemResult {
  userId: string
  destinationPath: string | null
  purpose: string
}

const DEFAULT_TTL_DAYS = 30

/** Same-site path only: "/x", never "//host" or a full URL. */
export function isSafeSitePath(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') && value.length <= 1000
}

export default class MagicLinkService {
  constructor(private logger: Logger) {}

  async generate(
    opts: MagicLinkGenerateOpts,
  ): Promise<{ token: string; url: string; expiresAt: Date }> {
    const token = crypto.randomUUID()
    const ttlDays = opts.ttlDays ?? DEFAULT_TTL_DAYS
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000)

    await MagicLinkModel.create({
      token,
      userId: opts.userId,
      purpose: opts.purpose,
      destinationPath: opts.destinationPath ?? undefined,
      expiresAt,
      ...(opts.reusable ? { reusable: true } : {}),
    })

    const siteUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
    const url = `${siteUrl}/api/auth/magic-link?token=${encodeURIComponent(token)}`

    return { token, url, expiresAt }
  }

  /**
   * nextPath: where a reusable email link should land (each link in the
   * email carries its own). Ignored for single-use links.
   */
  async redeem(token: string, nextPath?: string): Promise<MagicLinkRedeemResult | null> {
    const row = await MagicLinkModel.findOne({
      token,
      usedAt: { $exists: false },
      invalidatedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    }).lean()

    if (!row) {
      this.logger.warn(
        { data: { token: token.slice(0, 8) + '…' } },
        '[MagicLinkService.redeem]: token missing/expired/used',
      )
      return null
    }

    if (!row.reusable) {
      await MagicLinkModel.updateOne(
        { _id: row._id },
        { $set: { usedAt: new Date() } },
      )
    }

    this.logger.info(
      { data: { userId: row.userId, purpose: row.purpose } },
      '[MagicLinkService.redeem]: token redeemed',
    )

    return {
      userId: String(row.userId),
      destinationPath:
        row.reusable && isSafeSitePath(nextPath) ? nextPath : (row.destinationPath ?? null),
      purpose: row.purpose,
    }
  }

  async invalidateAllForUser(userId: string, reason: string): Promise<void> {
    const result = await MagicLinkModel.updateMany(
      {
        userId,
        usedAt: { $exists: false },
        invalidatedAt: { $exists: false },
      },
      { $set: { invalidatedAt: new Date() } },
    )

    this.logger.info(
      { data: { userId, reason, count: result.modifiedCount } },
      '[MagicLinkService.invalidateAllForUser]: invalidated active magic links',
    )
  }
}
