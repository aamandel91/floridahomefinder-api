/**
 * Keep in sync with frontend `src/utils/clubs/livingGuideBlocks.ts`.
 * Question-style H3 blocks that compose into club `guideContent`.
 */

export interface LivingGuideBlocks {
  lifestyle: string
  homes: string
  nearby: string
}

export const emptyLivingGuideBlocks = (): LivingGuideBlocks => ({
  lifestyle: '',
  homes: '',
  nearby: '',
})

/** Short display name for H3s that drop “Country Club” / “Club”. */
export function shortClubLabel(clubName: string): string {
  const trimmed = clubName.trim()
  if (!trimmed) return 'this club'
  return (
    trimmed
      .replace(/\s+Country Club$/i, '')
      .replace(/\s+Golf Club$/i, '')
      .replace(/\s+Club$/i, '')
      .trim() || trimmed
  )
}

export function livingGuideHeadings(clubName: string): Record<keyof LivingGuideBlocks, string> {
  const full = clubName.trim() || 'this club'
  const short = shortClubLabel(full)
  return {
    lifestyle: `What is it like to live in ${full}?`,
    homes: `What types of homes are in ${short}?`,
    nearby: `Where is ${short} and what is nearby?`,
  }
}

const isBlankHtml = (html: string) =>
  !html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim()

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const normalizeHeading = (s: string) =>
  s
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

function matchLivingGuideKey(headingText: string): keyof LivingGuideBlocks | null {
  const t = normalizeHeading(headingText)
  if (/what is it like to live/.test(t)) return 'lifestyle'
  if (/what types of homes/.test(t)) return 'homes'
  if (/where is .+ and what is nearby|what is nearby/.test(t)) return 'nearby'
  return null
}

/** Build stored guide HTML with question-style H3s (pros/cons/best-for stay separate fields). */
export function composeLivingGuideContent(blocks: LivingGuideBlocks, clubName: string): string {
  const headings = livingGuideHeadings(clubName)
  const parts: string[] = []
  ;(Object.keys(headings) as (keyof LivingGuideBlocks)[]).forEach((key) => {
    const body = blocks[key] ?? ''
    if (isBlankHtml(body)) return
    parts.push(`<h3>${escapeHtml(headings[key])}</h3>${body}`)
  })
  return parts.join('')
}

/**
 * Split stored guide HTML back into the three admin editors.
 * Matches our H3 question stems; otherwise puts the whole guide in `lifestyle`.
 */
export function splitLivingGuideContent(
  html: string | null | undefined,
  _clubName?: string,
): LivingGuideBlocks {
  const raw = (html ?? '').trim()
  if (!raw) return emptyLivingGuideBlocks()

  const h3Re = /<h3\b[^>]*>([\s\S]*?)<\/h3>/gi
  type Hit = { key: keyof LivingGuideBlocks; start: number; end: number }
  const hits: Hit[] = []
  let m: RegExpExecArray | null
  while ((m = h3Re.exec(raw))) {
    const key = matchLivingGuideKey(m[1])
    if (key) hits.push({ key, start: m.index, end: m.index + m[0].length })
  }

  if (!hits.length) {
    return { lifestyle: raw, homes: '', nearby: '' }
  }

  hits.sort((a, b) => a.start - b.start)
  const out = emptyLivingGuideBlocks()
  hits.forEach((hit, i) => {
    const bodyStart = hit.end
    const bodyEnd = i + 1 < hits.length ? hits[i + 1].start : raw.length
    out[hit.key] = raw.slice(bodyStart, bodyEnd).trim()
  })
  return out
}
