import {
  FILTER_PAGE_INDEX_GRACE_DAYS,
  FILTER_PAGE_INDEX_THRESHOLD,
} from '../config/seoPolicy.js'

export interface SeoPageIndexState {
  indexable: boolean
  /** ISO date — while set and in the future, page stays indexable despite low count. */
  graceUntil: string | null
  activeCount: number
  lastmod: string
}

export interface SeoPagePreviousDoc {
  indexable?: boolean
  graceUntil?: string | null
  activeCount?: number
}

/** D2 + 30-day grace after count dips below threshold. */
export function computeSeoPageIndexState(
  activeCount: number,
  previous?: SeoPagePreviousDoc | null,
  now = new Date(),
): SeoPageIndexState {
  const lastmod = now.toISOString().slice(0, 10)
  const meets = activeCount >= FILTER_PAGE_INDEX_THRESHOLD

  if (meets) {
    return {
      indexable: true,
      graceUntil: null,
      activeCount,
      lastmod,
    }
  }

  const prevGrace = previous?.graceUntil ? new Date(previous.graceUntil) : null
  const prevIndexable = previous?.indexable === true

  if (prevIndexable) {
    const graceUntil =
      prevGrace && prevGrace.getTime() > now.getTime()
        ? prevGrace
        : new Date(now.getTime() + FILTER_PAGE_INDEX_GRACE_DAYS * 86_400_000)
    const indexable = graceUntil.getTime() > now.getTime()
    return {
      indexable,
      graceUntil: indexable ? graceUntil.toISOString() : null,
      activeCount,
      lastmod,
    }
  }

  return {
    indexable: false,
    graceUntil: null,
    activeCount,
    lastmod,
  }
}