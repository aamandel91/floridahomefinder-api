import {
  isEmbeddedDataImageUrl,
  migrateDataImageUrl,
} from './ctaImageStorage.js'

type CtaPartnerBlock = { logoUrl?: string }
type CtaAgentBlock = { photoUrl?: string }

export type CtaSettingsValue = {
  mortgagePartner?: CtaPartnerBlock
  insurancePartner?: CtaPartnerBlock
  agentCta?: CtaAgentBlock
  [key: string]: unknown
}

/**
 * Replace embedded base64 images with file URLs so GET /ctas stays small.
 * Returns { value, changed } so callers can persist a one-time migration.
 */
export async function normalizeCtaSettingsImages(
  value: CtaSettingsValue,
): Promise<{ value: CtaSettingsValue; changed: boolean }> {
  let changed = false
  const next: CtaSettingsValue = { ...value }

  const migrateField = async (
    blockKey: 'mortgagePartner' | 'insurancePartner',
    field: 'logoUrl',
  ) => {
    const block = next[blockKey]
    if (!block || !isEmbeddedDataImageUrl(block[field])) return
    const url = await migrateDataImageUrl(block[field]!)
    next[blockKey] = { ...block, [field]: url }
    changed = true
  }

  await migrateField('mortgagePartner', 'logoUrl')
  await migrateField('insurancePartner', 'logoUrl')

  const agent = next.agentCta
  if (agent && isEmbeddedDataImageUrl(agent.photoUrl)) {
    const photoUrl = await migrateDataImageUrl(agent.photoUrl!)
    next.agentCta = { ...agent, photoUrl }
    changed = true
  }

  return { value: next, changed }
}

/** Reject new saves that still embed images (admin should upload first). */
export function rejectEmbeddedImagesInPatch(body: CtaSettingsValue): string | null {
  if (isEmbeddedDataImageUrl(body.mortgagePartner?.logoUrl)) {
    return 'mortgagePartner.logoUrl must be a URL, not inline base64'
  }
  if (isEmbeddedDataImageUrl(body.insurancePartner?.logoUrl)) {
    return 'insurancePartner.logoUrl must be a URL, not inline base64'
  }
  if (isEmbeddedDataImageUrl(body.agentCta?.photoUrl)) {
    return 'agentCta.photoUrl must be a URL, not inline base64'
  }
  return null
}