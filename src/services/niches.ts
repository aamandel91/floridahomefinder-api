import { NicheModel, type INiche } from '../models/Niche.js'
import { allSubTypes, type SubTypeConfig } from '../config/subTypes.js'

/** Niche pages below this many active listings are noindex and left out of the sitemap. */
export const DEFAULT_MIN_LISTINGS = 5

export interface Niche extends SubTypeConfig {
  enabled: boolean
  minListings: number
  /** True when the slug is one of the built-in niches in config/subTypes.ts. */
  builtIn: boolean
  /** True when an admin has saved this niche (built-in niches only differ from code then). */
  customized: boolean
}

type SavedNiche = Pick<
  INiche,
  | 'slug'
  | 'label'
  | 'filterType'
  | 'style'
  | 'minPrice'
  | 'waterfront'
  | 'search'
  | 'minLotSizeSqft'
  | 'params'
  | 'enabled'
  | 'minListings'
>

function fromSaved(doc: SavedNiche, builtIn: boolean): Niche {
  return {
    slug: doc.slug,
    label: doc.label,
    filterType: doc.filterType,
    ...(doc.style?.length ? { style: doc.style } : {}),
    ...(doc.minPrice ? { minPrice: doc.minPrice } : {}),
    ...(doc.waterfront ? { waterfront: doc.waterfront } : {}),
    ...(doc.search ? { search: doc.search } : {}),
    ...(doc.minLotSizeSqft ? { minLotSizeSqft: doc.minLotSizeSqft } : {}),
    ...(doc.params && Object.keys(doc.params).length ? { params: doc.params } : {}),
    enabled: doc.enabled !== false,
    minListings: doc.minListings ?? DEFAULT_MIN_LISTINGS,
    builtIn,
    customized: true,
  }
}

/**
 * Built-in niches in code order, each replaced by its saved version when one
 * exists, followed by admin-added niches in slug order.
 */
export function mergeNiches(defaults: SubTypeConfig[], saved: SavedNiche[]): Niche[] {
  const savedBySlug = new Map(saved.map((doc) => [doc.slug, doc]))
  const merged: Niche[] = defaults.map((def) => {
    const doc = savedBySlug.get(def.slug)
    if (doc) return fromSaved(doc, true)
    return { ...def, enabled: true, minListings: DEFAULT_MIN_LISTINGS, builtIn: true, customized: false }
  })
  const defaultSlugs = new Set(defaults.map((d) => d.slug))
  const custom = saved
    .filter((doc) => !defaultSlugs.has(doc.slug))
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map((doc) => fromSaved(doc, false))
  return [...merged, ...custom]
}

const CACHE_MS = 60_000
let cache: { at: number; niches: Niche[] } | null = null

/** Every niche, enabled or not. Falls back to the built-in list if Mongo fails. */
export async function getNiches(): Promise<Niche[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.niches
  try {
    const saved = await NicheModel.find({}).lean<SavedNiche[]>()
    const niches = mergeNiches(allSubTypes, saved)
    cache = { at: Date.now(), niches }
    return niches
  } catch (err) {
    console.error('[niches] load failed, using built-in list', err)
    return mergeNiches(allSubTypes, [])
  }
}

export async function saveNiche(input: SavedNiche): Promise<Niche> {
  const doc = await NicheModel.findOneAndUpdate(
    { slug: input.slug },
    { $set: { ...input, updatedAt: new Date() } },
    { upsert: true, returnDocument: 'after', lean: true },
  )
  cache = null
  return fromSaved(doc as SavedNiche, allSubTypes.some((d) => d.slug === input.slug))
}

/** Deletes the saved version: a built-in niche goes back to code, a custom one is removed. */
export async function resetNiche(slug: string): Promise<void> {
  await NicheModel.deleteOne({ slug })
  cache = null
}
