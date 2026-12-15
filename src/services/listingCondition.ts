/**
 * One positive condition tag from Repliers AI quality labels, same rule as
 * the site's cards: Move-In Ready (overall excellent), else Updated Kitchen,
 * else Updated Bathrooms. Never a low rating, and only for active listings:
 * after a sale the MLS keeps one photo and the overall label is re-scored
 * from it.
 */
export function conditionTagLabel(raw: Record<string, unknown>): string | undefined {
  if (raw['status'] && raw['status'] !== 'A') return undefined
  const insights = raw['imageInsights'] as
    | { summary?: { quality?: { qualitative?: { overall?: string; features?: Record<string, string> } } } }
    | undefined
  const q = insights?.summary?.quality?.qualitative
  if (!q) return undefined
  if (q.overall === 'excellent') return 'Move-In Ready'
  if (q.features?.['kitchen'] === 'excellent') return 'Updated Kitchen'
  if (q.features?.['bathroom'] === 'excellent') return 'Updated Bathrooms'
  return undefined
}

/** Extra Repliers field the email previews need for the tag. */
export const CONDITION_FIELDS = 'imageInsights.summary.quality.qualitative'
