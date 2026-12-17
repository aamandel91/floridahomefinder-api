import mongoose from 'mongoose'
import { AdminSettingModel } from '../models/AdminSetting.js'
import { tenant } from '../config/tenant.config.js'

/**
 * Site settings Andy edits in Admin > Settings > Business Info (and the
 * partner, homepage, sell page, lead routing and tracking boxes). Stored in
 * admin setting `site_config`; a blank field means the built-in value below.
 *
 * The website reads the public part from GET /public-settings/site-config.
 * Lead routing stays private (admin only).
 */
export const SITE_CONFIG_KEY = 'site_config'

export interface SiteConfig {
  business: {
    /** Shown as 954-280-5673 on the site, (954) 280-5673 in emails. */
    phone: string
    email: string
    street: string
    city: string
    state: string
    zip: string
    slogan: string
    social: { facebook: string; instagram: string; linkedin: string; youtube: string; zillow: string }
  }
  partners: {
    lenderName: string
    lenderUrl: string
    cashOfferName: string
    cashOfferUrl: string
  }
  homepage: {
    headline: string
    /** Blank = the built-in photo. */
    photoUrl: string
  }
  sellOffer: {
    cashCloseDays: number
    prepMaxAmount: number
    options: { title: string; description: string }[]
  }
  leadRouting: {
    /** Gets leads, replies and tour texts that no agent owns. */
    fallbackAgentEmail: string
  }
  tracking: {
    googleAnalyticsId: string
    googleAdsId: string
    metaPixelId: string
    sureSendPixelId: string
  }
}

export type PublicSiteConfig = Omit<SiteConfig, 'leadRouting'>

const FHF_ADDRESS = { street: '10101 W Sample Rd', city: 'Coral Springs', state: 'FL', zip: '33065' }

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  business: {
    phone: '954-280-5673',
    email: 'info@floridahomefinder.com',
    ...FHF_ADDRESS,
    slogan: 'The agent you work with matters.',
    social: {
      facebook: 'https://www.facebook.com/TheMandelTeam/',
      instagram: 'https://www.instagram.com/themandelteam/',
      linkedin: 'http://www.linkedin.com/in/andy-mandel-0a391a51/',
      youtube: 'https://www.youtube.com/user/themandelteam/',
      zillow: 'https://www.zillow.com/profile/Andy-Mandel/',
    },
  },
  partners: {
    lenderName: 'Cross Country Mortgage',
    lenderUrl: 'https://app.crosscountrymortgage.com/#/choose-loan-type',
    cashOfferName: 'HiFello',
    cashOfferUrl: 'https://mandelteam.hifello.com/lp/64233cdf7d0caf0019a96a13',
  },
  homepage: {
    headline: 'South Florida Homes for Sale',
    photoUrl: '',
  },
  sellOffer: {
    cashCloseDays: 10,
    prepMaxAmount: 50000,
    options: [
      {
        title: 'Cash Offer',
        description:
          'Get a competitive cash offer on your home with no repairs, no showings, and no hassle. Close on your timeline, as fast as {DAYS} days.',
      },
      {
        title: '7-Day Marketing Program',
        description:
          'We market your home aggressively for 7 days to drive maximum competition and the highest possible sale price, with no long-term commitment.',
      },
      {
        title: 'Prep Now, Pay at Closing',
        description:
          'Paint, flooring, landscaping and repairs with $0 upfront and no monthly payments. Qualified sellers can get up to {MAX} and repay it from the sale. Interest and fees apply, subject to lender approval.',
      },
      {
        title: 'Buy Before You Sell',
        description:
          'Move into your new home before selling your current one. We help you unlock your equity so you can make a strong, non-contingent offer on your next home.',
      },
    ],
  },
  leadRouting: {
    fallbackAgentEmail: process.env['LISTING_ALERTS_FALLBACK_EMAIL'] || tenant.contact.fallbackAgentEmail,
  },
  tracking: {
    googleAnalyticsId: 'G-1N7VH2VT09',
    googleAdsId: 'AW-972663349',
    metaPixelId: '642599062808452',
    sureSendPixelId: 'SS-UGWGMAAAPH',
  },
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const URL_RX = /^https?:\/\/\S+$/i

function str(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback
}

const pick = (v: string, fallback: string) => v || fallback

/** Ten US digits from any phone format, or '' when it isn't one. */
export function phoneDigits(raw: string): string {
  const d = raw.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return d.length === 10 ? d : ''
}

/** Problems that stop a save, in plain words. Blank fields are fine (built-in value). */
export function siteConfigProblems(raw: unknown): string[] {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const out: string[] = []
  const b = src['business'] ?? {}
  if (str(b.phone) && !phoneDigits(str(b.phone))) out.push('Phone must be a 10-digit US number.')
  if (str(b.email) && !EMAIL.test(str(b.email))) out.push('Business email is not a valid email address.')
  const lead = str(src['leadRouting']?.fallbackAgentEmail)
  if (lead && !EMAIL.test(lead)) out.push('The "no agent" email is not a valid email address.')
  const urls: [string, unknown][] = [
    ['Lender link', src['partners']?.lenderUrl],
    ['Cash offer link', src['partners']?.cashOfferUrl],
    ['Homepage photo', src['homepage']?.photoUrl],
    ...Object.entries(b.social ?? {}).map(([k, v]) => [`${k} link`, v] as [string, unknown]),
  ]
  for (const [label, v] of urls) if (str(v) && !URL_RX.test(str(v))) out.push(`${label} must start with https://`)
  const t = src['tracking'] ?? {}
  if (str(t.googleAnalyticsId) && !/^G-[A-Z0-9]+$/i.test(str(t.googleAnalyticsId))) out.push('Google Analytics ID looks like G-XXXXXXX.')
  if (str(t.googleAdsId) && !/^AW-\d+$/i.test(str(t.googleAdsId))) out.push('Google Ads ID looks like AW-123456789.')
  if (str(t.metaPixelId) && !/^\d+$/.test(str(t.metaPixelId))) out.push('Meta pixel ID is numbers only.')
  if (str(t.sureSendPixelId) && !/^[A-Z0-9-]+$/i.test(str(t.sureSendPixelId))) out.push('SureSend pixel ID looks like SS-XXXXXXX.')
  return out
}

/** Stored value -> full config: anything blank or invalid is the built-in value. */
export function normalizeSiteConfig(raw: unknown): SiteConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const d = DEFAULT_SITE_CONFIG
  const b = src['business'] ?? {}
  const social = b.social ?? {}
  const p = src['partners'] ?? {}
  const h = src['homepage'] ?? {}
  const s = src['sellOffer'] ?? {}
  const l = src['leadRouting'] ?? {}
  const t = src['tracking'] ?? {}
  const url = (v: unknown, fallback: string) => (URL_RX.test(str(v)) ? str(v) : fallback)
  const phone = phoneDigits(str(b.phone))
  const email = (v: unknown, fallback: string) => (EMAIL.test(str(v)) ? str(v).toLowerCase() : fallback)
  const rawOptions: unknown[] = Array.isArray(s.options) ? s.options : []
  return {
    business: {
      phone: phone ? `${phone.slice(0, 3)}-${phone.slice(3, 6)}-${phone.slice(6)}` : d.business.phone,
      email: email(b.email, d.business.email),
      street: pick(str(b.street, 120), d.business.street),
      city: pick(str(b.city, 80), d.business.city),
      state: pick(str(b.state, 2).toUpperCase(), d.business.state),
      zip: /^\d{5}$/.test(str(b.zip)) ? str(b.zip) : d.business.zip,
      slogan: pick(str(b.slogan, 200), d.business.slogan),
      social: {
        facebook: url(social.facebook, d.business.social.facebook),
        instagram: url(social.instagram, d.business.social.instagram),
        linkedin: url(social.linkedin, d.business.social.linkedin),
        youtube: url(social.youtube, d.business.social.youtube),
        zillow: url(social.zillow, d.business.social.zillow),
      },
    },
    partners: {
      lenderName: pick(str(p.lenderName, 120), d.partners.lenderName),
      lenderUrl: url(p.lenderUrl, d.partners.lenderUrl),
      cashOfferName: pick(str(p.cashOfferName, 120), d.partners.cashOfferName),
      cashOfferUrl: url(p.cashOfferUrl, d.partners.cashOfferUrl),
    },
    homepage: {
      headline: pick(str(h.headline, 120), d.homepage.headline),
      photoUrl: url(h.photoUrl, d.homepage.photoUrl),
    },
    sellOffer: {
      cashCloseDays: num(s.cashCloseDays, d.sellOffer.cashCloseDays, 1, 120),
      prepMaxAmount: num(s.prepMaxAmount, d.sellOffer.prepMaxAmount, 1000, 10_000_000),
      options: d.sellOffer.options.map((fallback, i) => {
        const o = (rawOptions[i] ?? {}) as Record<string, unknown>
        return {
          title: pick(str(o['title'], 80), fallback.title),
          description: pick(str(o['description'], 600), fallback.description),
        }
      }),
    },
    leadRouting: {
      fallbackAgentEmail: email(l.fallbackAgentEmail, d.leadRouting.fallbackAgentEmail),
    },
    tracking: {
      googleAnalyticsId: pick(str(t.googleAnalyticsId, 40).toUpperCase(), d.tracking.googleAnalyticsId),
      googleAdsId: pick(str(t.googleAdsId, 40).toUpperCase(), d.tracking.googleAdsId),
      metaPixelId: /^\d+$/.test(str(t.metaPixelId)) ? str(t.metaPixelId) : d.tracking.metaPixelId,
      sureSendPixelId: pick(str(t.sureSendPixelId, 40).toUpperCase(), d.tracking.sureSendPixelId),
    },
  }
}

export function publicSiteConfig(config: SiteConfig): PublicSiteConfig {
  const { leadRouting: _private, ...rest } = config
  return rest
}

/** "954-280-5673" -> "(954) 280-5673", how emails show the number. */
export function emailPhone(config: SiteConfig = siteConfigNow()): string {
  const d = phoneDigits(config.business.phone)
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

export function postalAddress(config: SiteConfig = siteConfigNow()): string {
  const b = config.business
  return `${b.street}, ${b.city}, ${b.state} ${b.zip}`
}

let current: SiteConfig = DEFAULT_SITE_CONFIG
let loadedAt = 0
const REFRESH_MS = 60_000

/**
 * The config as last read from the database, for code that can't wait (email
 * footers). Starts as the built-in values; refreshed in the background every
 * minute and right after an admin save.
 */
export function siteConfigNow(): SiteConfig {
  const connected = mongoose.connection.readyState === 1
  if (connected && Date.now() - loadedAt > REFRESH_MS) void getSiteConfig().catch(() => {})
  return current
}

export async function getSiteConfig(): Promise<SiteConfig> {
  if (Date.now() - loadedAt < REFRESH_MS) return current
  const record = await AdminSettingModel.findOne({ key: SITE_CONFIG_KEY }).lean()
  current = normalizeSiteConfig(record?.value)
  loadedAt = Date.now()
  return current
}

export async function saveSiteConfig(raw: unknown, updatedBy?: string): Promise<SiteConfig> {
  const value = normalizeSiteConfig(raw)
  await AdminSettingModel.findOneAndUpdate(
    { key: SITE_CONFIG_KEY },
    { value, updatedBy },
    { upsert: true },
  )
  current = value
  loadedAt = Date.now()
  return value
}

/** Who gets leads, replies and texts that no agent owns. */
export async function fallbackAgentEmail(): Promise<string> {
  try {
    return (await getSiteConfig()).leadRouting.fallbackAgentEmail
  } catch {
    return DEFAULT_SITE_CONFIG.leadRouting.fallbackAgentEmail
  }
}
