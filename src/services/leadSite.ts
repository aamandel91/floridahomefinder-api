/**
 * Which website a SureSend lead came from (Andy 2026-12-14): Country Club
 * leads get Country Club emails, everyone else gets FloridaHomeFinder.
 *
 * Order: Website Registration Page, then Landing Page, then lead source.
 * The first one that names a site decides.
 */
import { tenant as countryclub } from '../config/tenants/countryclub.js'
import { findPersonOriginByEmail } from './suresend.js'

export type LeadSite = 'countryclub' | 'floridahomefinder'

const FCCH_HOST = countryclub.brand.domain // floridacountryclubhomes.com

/** 'countryclub' / 'floridahomefinder' when the text names a site, else undefined. */
function siteIn(value: unknown): LeadSite | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const v = value.toLowerCase()
  if (v.includes(FCCH_HOST) || /country\s*club\s*homes/.test(v)) return 'countryclub'
  if (v.includes('floridahomefinder')) return 'floridahomefinder'
  return undefined
}

export function leadSiteFromPerson(person: {
  source?: string
  customFields?: Record<string, unknown>
}): LeadSite {
  const fields = person.customFields || {}
  const candidates = [
    fields['website_registration_page'],
    fields['landing_page'],
    fields['website_landing_page'],
    person.source,
  ]
  for (const c of candidates) {
    const site = siteIn(c)
    if (site) return site
  }
  return 'floridahomefinder'
}

/** Lead's site by exact email; FloridaHomeFinder when unknown or on any error. */
export async function findLeadSite(email: string): Promise<LeadSite> {
  try {
    const person = await findPersonOriginByEmail(email)
    return person ? leadSiteFromPerson(person) : 'floridahomefinder'
  } catch {
    return 'floridahomefinder'
  }
}
