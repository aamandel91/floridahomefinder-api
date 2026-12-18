import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import multer from 'multer'
import {
  adminSettingsService,
  mlsSubdivisionCurationService,
} from '../services/instances.js'
import { getClubNeighborhoods, getClubCities } from '../lib/clubCommunityScope.js'
import { tenant } from '../config/tenant.config.js'
import {
  ctaAssetFilePath,
  storeCtaImage,
} from '../lib/ctaImageStorage.js'
import {
  normalizeCtaSettingsImages,
  rejectEmbeddedImagesInPatch,
  type CtaSettingsValue,
} from '../lib/ctaSettingsNormalize.js'

import {
  getRedirects,
  saveRedirects,
  validateRedirects,
} from '../services/urlRedirects.js'
import { getRegistrationGate, saveRegistrationGate } from '../services/registrationGate.js'
import { getEmailSwitches, saveEmailSwitches } from '../services/emailSwitches.js'
import { getEmailSchedules, saveEmailSchedules } from '../services/emailSchedules.js'
import { getSynagogueList, saveSynagogueList, synagogueListProblems } from '../services/synagogueList.js'
import {
  DEFAULT_SITE_CONFIG,
  getSiteConfig,
  publicSiteConfig,
  saveSiteConfig,
  siteConfigProblems,
} from '../services/siteConfig.js'
import { gateStats, isGateEvent, isGateVariant, recordGateEvent } from '../services/gatePopupStats.js'
import { getHiddenPhotoEntries } from '../services/hiddenListingPhotos.js'

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true)
    else cb(new Error('Only image files are allowed'))
  },
})

const router = Router()

const CTA_KEY = 'cta_settings'

const DEFAULT_CTA_SETTINGS = {
  homeEvalBanner: {
    enabled: true,
    eyebrow: 'Thinking of Selling?',
    title: 'Need to sell your current home?',
    subtitle: 'Find out how much it will sell for today!',
    buttonLabel: 'Home Evaluation',
    buttonUrl: '/home-value',
    pages: {
      home: true,
      area: true,
      city: true,
      club: true,
      property: true,
    },
  },
  searchCtaCard: {
    enabled: true,
    ctas: [
      {
        eyebrow: 'Ready to Buy?',
        headline: 'Get Pre-Approved',
        sub: 'Know your buying power before you make an offer.',
        buttonLabel: 'Get Pre-Approved',
        buttonUrl: '/home-value',
      },
      {
        eyebrow: 'Selling Your Home?',
        headline: 'Get a Cash Offer',
        sub: 'Find out what your home is worth, fast.',
        buttonLabel: 'Get Cash Offer',
        buttonUrl: '/home-value',
      },
    ],
  },
  mortgagePartner: {
    enabled: false,
    companyName: '',
    nmlsNumber: '',
    logoUrl: '',
    tagline: '',
    ctaLabel: 'Ask a Lender',
    ctaUrl: '/contact',
    crmUserId: '',
  },
  insurancePartner: {
    enabled: false,
    companyName: '',
    licenseNumber: '',
    logoUrl: '',
    tagline: '',
    ctaLabel: 'Get a Quote',
    ctaUrl: '/contact',
  },
  agentCta: {
    enabled: false,
    name: '',
    phone: '',
    email: '',
    brokerage: '',
    photoUrl: '',
  },
}

// Admin PATCH — requires admin JWT
router.patch('/ctas', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { value: normalized } = await normalizeCtaSettingsImages(
      req.body as CtaSettingsValue,
    )
    const reject = rejectEmbeddedImagesInPatch(normalized)
    if (reject) {
      res.status(400).json({ error: reject })
      return
    }
    await adminSettingsService.updateSetting(CTA_KEY, normalized)
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

// Public GET — no auth required
router.get('/ctas', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const setting = await adminSettingsService.getSetting(CTA_KEY)
    const value = setting?.value ?? DEFAULT_CTA_SETTINGS
    // Deep-merge defaults so missing keys are always present
    const merged = {
      homeEvalBanner: { ...DEFAULT_CTA_SETTINGS.homeEvalBanner, ...(value as any).homeEvalBanner, pages: { ...DEFAULT_CTA_SETTINGS.homeEvalBanner.pages, ...((value as any).homeEvalBanner?.pages ?? {}) } },
      searchCtaCard: { ...DEFAULT_CTA_SETTINGS.searchCtaCard, ...(value as any).searchCtaCard },
      mortgagePartner: { ...DEFAULT_CTA_SETTINGS.mortgagePartner, ...(value as any).mortgagePartner },
      insurancePartner: { ...DEFAULT_CTA_SETTINGS.insurancePartner, ...(value as any).insurancePartner },
      agentCta: { ...DEFAULT_CTA_SETTINGS.agentCta, ...(value as any).agentCta },
    }
    const { value: normalized, changed } = await normalizeCtaSettingsImages(
      merged as CtaSettingsValue,
    )
    if (changed) {
      await adminSettingsService.updateSetting(CTA_KEY, normalized)
    }
    res
      .setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
      .json(normalized)
  } catch (err) {
    next(err)
  }
})

// Public GET — search area config (map clamp, location scoping)
router.get('/search-area', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await adminSettingsService.getSearchAreaConfig())
  } catch (err) {
    next(err)
  }
})

// Public GET — curated MLS subdivision map snapshot (admin / tooling).
router.get(
  '/mls-subdivision-curation',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const map = await mlsSubdivisionCurationService.getCurationMap()
      res
        .setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600')
        .json(map)
    } catch (err) {
      next(err)
    }
  }
)

/**
 * Public GET — Subdivision / Community picker options for selected cities.
 * Source of truth: Mongo mls_subdivision_groups (curated labels + raw spellings).
 * Query: ?cities=Boca%20Raton,Delray%20Beach
 */
router.get(
  '/mls-subdivision-curation/groups',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const raw = typeof req.query.cities === 'string' ? req.query.cities : ''
      const cities = raw
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
      const result = await mlsSubdivisionCurationService.listPickerGroups(cities)
      res
        .setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
        .json(result)
    } catch (err) {
      next(err)
    }
  }
)

/**
 * Public GET — rich page content + curation group for one subdivision slug.
 * Powers the /{city}/{subdivision-slug} catch-all: published content renders
 * the club-style layout; group.raw[] gives the MLS spellings listings and
 * stats must filter by (all variants of the label, like the picker).
 */
router.get(
  '/mls-subdivision-curation/content/:slug',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // ?clubId=… scopes the subdivision to a club, so /{city}/{club}/{sub}
      // cannot resolve a subdivision that belongs to a different club.
      const clubId =
        typeof req.query.clubId === 'string' && req.query.clubId.trim()
          ? req.query.clubId.trim()
          : undefined
      const result = await mlsSubdivisionCurationService.getPublicContentBySlug(
        req.params.slug,
        clubId,
      )
      res
        .setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
        .json(result)
    } catch (err) {
      next(err)
    }
  }
)

// Public GET — listing scope for the active tenant.
// Used by the frontend CSR path to inject neighborhood constraints into
// direct Repliers CSR API calls for the club-communities-only tenant.
// Response is intentionally cacheable (1 hour) — neighborhoods change rarely.
router.get('/listing-scope', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const listingFilter = tenant.siteScope.listingFilter
    const [neighborhoods, cities] = await Promise.all([
      getClubNeighborhoods(),
      getClubCities(),
    ])
    res
      .setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600')
      .json({ listingFilter, neighborhoods, cities })
  } catch (err) {
    next(err)
  }
})

// Admin POST — upload a logo/photo; returns a short HTTPS URL (never base64).
router.post(
  '/upload-logo',
  requireAdminApi,
  upload.single('logo'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded' })
        return
      }
      const url = await storeCtaImage(
        req.file.buffer,
        req.file.mimetype,
        req.file.originalname,
      )
      res.json({ url })
    } catch (err) {
      next(err)
    }
  },
)

/** Self-hosted CTA assets when Cloudinary is not configured. */
router.get(
  '/cta-assets/:filename',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const filePath = ctaAssetFilePath(req.params.filename)
      if (!filePath) {
        res.status(400).json({ error: 'Invalid filename' })
        return
      }
      res
        .setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        .sendFile(filePath, { dotfiles: 'deny' }, (err) => {
          if (err && !res.headersSent) res.status(404).end()
        })
    } catch (err) {
      next(err)
    }
  },
)

// ─── Link-settings ────────────────────────────────────────────────────────────

const LINK_SETTINGS_KEY = 'link_settings'

/**
 * All link types that can be independently enabled / disabled.
 *
 * sections   — controls whole page-type groups (affects robots + sitemaps too)
 * propertyTypes — per-slug toggles for /{city}/{slug} subtype pages
 */
export const DEFAULT_LINK_SETTINGS = {
  sections: {
    areas:           true,   // /area/* pages
    clubs:           true,   // /club/* pages
    neighborhoods:   true,   // /{city}/{neighborhood} pages
    zipCodes:        true,   // /{city}/{zip} pages
    cities:          true,   // /{city} city-directory pages
    marketStats:     true,   // /market-statistics/* pages
    blogs:           true,   // /blog/* links
    relatedReading:  true,   // Related reading / blog-post sections
    popularSearches: true,   // "Popular Searches" link sections
    browseByType:    true,   // "Browse by Type" link sections
    quickActions:    true,   // Just Listed, Open Houses, Price Reduced, etc.
    schools:         true,   // School links in area page sidebars
    research:        true,   // Research links (compare cities, market report, synagogues) in area page sidebars
  },
  propertyTypes: {
    'single-family-homes': true,
    'condos':              true,
    'townhomes':           true,
    'multi-family':        true,
    'rentals':             true,
    'land':                true,
    'luxury':              true,
    'waterfront':          true,
    'ocean-access':        true,
    'country-club':        true,
    'pool-homes':          true,
    'new-construction':    true,
    'gated-communities':   true,
    '55-plus':             true,
    'one-story':           true,
    'two-story':           true,
    'one-acre-plus':       true,
    'pet-friendly-condos': true,
    'no-hoa':              true,
    'fha-approved':        true,
    'va-approved':         true,
    'foreclosures':        true,
  },
} as const

export type LinkSettings = {
  sections: Record<string, boolean>
  propertyTypes: Record<string, boolean>
}

function mergeLinkSettings(stored: Partial<LinkSettings>): LinkSettings {
  return {
    sections: {
      ...DEFAULT_LINK_SETTINGS.sections,
      ...(stored.sections ?? {}),
    },
    propertyTypes: {
      ...DEFAULT_LINK_SETTINGS.propertyTypes,
      ...(stored.propertyTypes ?? {}),
    },
  }
}

// Public GET — no auth required (used by robots.ts, sitemaps, link components)
router.get('/link-settings', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const setting = await adminSettingsService.getSetting(LINK_SETTINGS_KEY)
    const merged = mergeLinkSettings((setting?.value as Partial<LinkSettings>) ?? {})
    res
      .setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
      .json(merged)
  } catch (err) {
    next(err)
  }
})

// Admin PATCH — update link settings (requires admin JWT)
router.patch('/link-settings', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const current = await adminSettingsService.getSetting(LINK_SETTINGS_KEY)
    const currentVal = mergeLinkSettings((current?.value as Partial<LinkSettings>) ?? {})
    const body = req.body as Partial<LinkSettings>

    const updated: LinkSettings = {
      sections: {
        ...currentVal.sections,
        ...(body.sections ?? {}),
      },
      propertyTypes: {
        ...currentVal.propertyTypes,
        ...(body.propertyTypes ?? {}),
      },
    }
    await adminSettingsService.updateSetting(LINK_SETTINGS_KEY, updated)
    res.json(updated)
  } catch (err) {
    next(err)
  }
})

// ─── Custom Link Sections ─────────────────────────────────────────────────────

const CUSTOM_LINK_SECTIONS_KEY = 'custom_link_sections'

// Public GET — read enabled custom sections (cached 5 min)
router.get('/custom-link-sections', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const setting = await adminSettingsService.getSetting(CUSTOM_LINK_SECTIONS_KEY)
    const sections = Array.isArray(setting?.value) ? setting.value : []
    res
      .setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
      .json({ sections })
  } catch (err) {
    next(err)
  }
})

// Admin PUT — replace the full list of custom sections
router.put('/custom-link-sections', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const sections = Array.isArray(req.body?.sections) ? req.body.sections : []
    await adminSettingsService.updateSetting(CUSTOM_LINK_SECTIONS_KEY, sections)
    res.json({ sections })
  } catch (err) {
    next(err)
  }
})

// ─── Site navigation (header menus) ──────────────────────────────────────────

const SITE_NAVIGATION_KEY = 'site_navigation'

interface SiteNavItem {
  label: string
  href: string
  heading?: boolean
}
interface SiteNavMenu {
  label: string
  items: SiteNavItem[]
}

/** Returns the cleaned menus, or an error message. */
export function validateSiteNavigation(input: unknown): { menus: SiteNavMenu[] } | { error: string } {
  const menusIn = (input as { menus?: unknown })?.menus
  if (!Array.isArray(menusIn) || menusIn.length === 0) return { error: 'menus must be a non-empty list' }
  if (menusIn.length > 10) return { error: 'At most 10 menus' }
  const menus: SiteNavMenu[] = []
  for (const m of menusIn) {
    const label = typeof m?.label === 'string' ? m.label.trim() : ''
    if (!label || label.length > 40) return { error: 'Each menu needs a name of 1-40 characters' }
    const itemsIn = Array.isArray(m?.items) ? m.items : []
    if (itemsIn.length > 60) return { error: `"${label}" has more than 60 links` }
    const items: SiteNavItem[] = []
    for (const it of itemsIn) {
      const itemLabel = typeof it?.label === 'string' ? it.label.trim() : ''
      const href = typeof it?.href === 'string' ? it.href.trim() : ''
      const heading = it?.heading === true
      if (!itemLabel || itemLabel.length > 60) return { error: `A link in "${label}" needs a label of 1-60 characters` }
      // Headings may link (e.g. a county name to its hub page) or not.
      if (heading && !href) {
        items.push({ label: itemLabel, href: '', heading: true })
        continue
      }
      if (!(href.startsWith('/') && !href.startsWith('//')) && !href.startsWith('https://')) {
        return { error: `"${itemLabel}" link must start with / or https://` }
      }
      items.push(heading ? { label: itemLabel, href, heading: true } : { label: itemLabel, href })
    }
    menus.push({ label, items })
  }
  return { menus }
}

// Public GET — saved header menus, or { menus: null } when the site uses its built-in menus.
router.get('/site-navigation', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const setting = await adminSettingsService.getSetting(SITE_NAVIGATION_KEY)
    const menus = Array.isArray((setting?.value as { menus?: unknown })?.menus)
      ? (setting!.value as { menus: SiteNavMenu[] }).menus
      : null
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60').json({ menus })
  } catch (err) {
    next(err)
  }
})

// Admin PUT — replace the header menus. Body { menus: null } goes back to the built-in menus.
router.put('/site-navigation', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.body?.menus === null) {
      await adminSettingsService.updateSetting(SITE_NAVIGATION_KEY, { menus: null })
      return res.json({ menus: null })
    }
    const result = validateSiteNavigation(req.body)
    if ('error' in result) return res.status(400).json({ message: result.error })
    await adminSettingsService.updateSetting(SITE_NAVIGATION_KEY, result)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

// ─── Hidden listing photos ───────────────────────────────────────────────────

// Public GET — MLS numbers whose photos are hidden (the website strips them
// from its direct Repliers calls too). Edited under /admin/hidden-photos.
router.get('/hidden-photos', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const entries = await getHiddenPhotoEntries()
    res
      .setHeader('Cache-Control', 'public, max-age=60, s-maxage=60')
      .json({ mlsNumbers: entries.map((e) => e.mlsNumber) })
  } catch (err) {
    next(err)
  }
})

// ─── URL redirects ───────────────────────────────────────────────────────────

// Public GET — read by the website middleware (cached there for a minute).
router.get('/redirects', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res
      .setHeader('Cache-Control', 'public, max-age=60, s-maxage=60')
      .json({ redirects: await getRedirects() })
  } catch (err) {
    next(err)
  }
})

// Admin PUT — replace the full list.
router.put('/redirects', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = validateRedirects(req.body?.redirects)
    if ('error' in result) return res.status(400).json({ message: result.error })
    res.json({ redirects: await saveRedirects(result.redirects, req.user?.email) })
  } catch (err) {
    next(err)
  }
})

// ─── Registration gate (sign-up prompt on listing pages) ────────────────────

router.get('/registration-gate', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res
      .setHeader('Cache-Control', 'public, max-age=60, s-maxage=60')
      .json(await getRegistrationGate())
  } catch (err) {
    next(err)
  }
})

router.put('/registration-gate', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await saveRegistrationGate(req.body, req.user?.email))
  } catch (err) {
    next(err)
  }
})

// ─── Automated email switches (admin only) ──────────────────────────────────

/** Sign-up popup A/B counts. Public write (one counter bump), admin read. */
router.post('/registration-gate/event', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { variant, event } = (req.body || {}) as { variant?: unknown; event?: unknown }
    if (!isGateVariant(variant) || !isGateEvent(event)) {
      return res.status(400).json({ message: 'Unknown variant or event' })
    }
    await recordGateEvent(variant, event)
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

router.get('/registration-gate/stats', requireAdminApi, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await gateStats())
  } catch (err) {
    next(err)
  }
})

router.get('/email-switches', requireAdminApi, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getEmailSwitches())
  } catch (err) {
    next(err)
  }
})

router.put('/email-switches', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await saveEmailSwitches(req.body, req.user?.email))
  } catch (err) {
    next(err)
  }
})

router.get('/email-schedules', requireAdminApi, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getEmailSchedules())
  } catch (err) {
    next(err)
  }
})

router.put('/email-schedules', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await saveEmailSchedules(req.body, req.user?.email))
  } catch (err) {
    next(err)
  }
})

/** Walk to Shul list changes (added, edited, hidden synagogues). Public: the website merges them in. */
router.get('/synagogues', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.set('Cache-Control', 'public, max-age=60')
    res.json(await getSynagogueList())
  } catch (err) {
    next(err)
  }
})

router.put('/synagogues', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const problems = synagogueListProblems(req.body)
    if (problems.length) return res.status(400).json({ error: problems.join(' '), problems })
    res.json(await saveSynagogueList(req.body, req.user?.email))
  } catch (err) {
    next(err)
  }
})

/** Business info, partner links, homepage, sell page, tracking IDs. Lead routing is left out. */
router.get('/site-config', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.set('Cache-Control', 'public, max-age=60')
    res.json(publicSiteConfig(await getSiteConfig()))
  } catch (err) {
    next(err)
  }
})

router.get('/site-config/admin', requireAdminApi, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ config: await getSiteConfig(), defaults: DEFAULT_SITE_CONFIG })
  } catch (err) {
    next(err)
  }
})

router.put('/site-config/admin', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const problems = siteConfigProblems(req.body)
    if (problems.length) return res.status(400).json({ error: problems.join(' '), problems })
    res.json({ config: await saveSiteConfig(req.body, req.user?.email), defaults: DEFAULT_SITE_CONFIG })
  } catch (err) {
    next(err)
  }
})

export default router
export { DEFAULT_CTA_SETTINGS, CTA_KEY, DEFAULT_LINK_SETTINGS as DEFAULT_LINK_SETTINGS_EXPORT, LINK_SETTINGS_KEY, CUSTOM_LINK_SECTIONS_KEY }
