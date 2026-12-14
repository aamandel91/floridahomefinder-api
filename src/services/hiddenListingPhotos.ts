import { AdminSettingModel } from '../models/AdminSetting.js'

/**
 * Admin list of closed / off-market listings whose MLS photos the site must
 * not show (seller privacy asks). Stored in admin setting
 * `hidden_listing_photos`. Active listings always keep their photos.
 *
 * The scrubber is synchronous, so the list lives in memory and is re-read
 * from Mongo at most once a minute (`loadHiddenPhotos`).
 */
export const HIDDEN_PHOTOS_KEY = 'hidden_listing_photos'
export const MAX_HIDDEN_PHOTOS = 5000

export type HiddenPhotoEntry = { mlsNumber: string; address?: string; addedAt: string }

export function normalizeMls(value: unknown): string {
  const s = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return /^[A-Z0-9-]{3,20}$/.test(s) ? s : ''
}

let hidden = new Set<string>()
let loadedAt = 0
let inflight: Promise<void> | null = null
const REFRESH_MS = 60_000

function setList(entries: HiddenPhotoEntry[]) {
  hidden = new Set(entries.map((e) => e.mlsNumber))
  loadedAt = Date.now()
}

export async function getHiddenPhotoEntries(): Promise<HiddenPhotoEntry[]> {
  const record = await AdminSettingModel.findOne({ key: HIDDEN_PHOTOS_KEY }).lean()
  const value = record?.value as { listings?: unknown } | undefined
  if (!Array.isArray(value?.listings)) return []
  return (value!.listings as HiddenPhotoEntry[]).filter((e) => normalizeMls(e?.mlsNumber))
}

/** Refresh the in-memory list when it is over a minute old. Never throws. */
export function loadHiddenPhotos(): Promise<void> {
  if (Date.now() - loadedAt < REFRESH_MS) return Promise.resolve()
  if (!inflight) {
    inflight = getHiddenPhotoEntries()
      .then(setList)
      .catch(() => {
        // Keep the last list; try again in a minute.
        loadedAt = Date.now()
      })
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}

export async function saveHiddenPhotoEntries(
  entries: HiddenPhotoEntry[],
  updatedBy?: string,
): Promise<HiddenPhotoEntry[]> {
  const list = entries.slice(0, MAX_HIDDEN_PHOTOS)
  await AdminSettingModel.findOneAndUpdate(
    { key: HIDDEN_PHOTOS_KEY },
    { value: { listings: list }, updatedBy },
    { upsert: true },
  )
  setList(list)
  return list
}

/** Test hook. */
export function setHiddenPhotosForTest(mlsNumbers: string[]) {
  setList(mlsNumbers.map((mlsNumber) => ({ mlsNumber, addedAt: '' })))
}

export function isPhotoHidden(mlsNumber: unknown): boolean {
  if (Date.now() - loadedAt >= REFRESH_MS) void loadHiddenPhotos()
  const mls = normalizeMls(mlsNumber)
  return !!mls && hidden.has(mls)
}

type PhotoListing = {
  mlsNumber?: unknown
  status?: unknown
  images?: unknown
  imagesScore?: unknown
  imageInsights?: unknown
  photoCount?: unknown
  photosHidden?: boolean
}

/**
 * Strip MLS photos from a listing on the hidden list, unless it is active
 * again (status A). Sets `photosHidden` so the site can show Street View.
 */
export function stripHiddenPhotos<T extends PhotoListing>(listing: T): T & { photosHidden?: boolean } {
  if (!listing || listing.status === 'A' || !isPhotoHidden(listing.mlsNumber)) return listing
  if ('images' in listing) listing.images = []
  delete listing.imagesScore
  delete listing.imageInsights
  if ('photoCount' in listing) listing.photoCount = 0
  listing.photosHidden = true
  return listing
}

/** The listing itself plus its comparables and history rows. */
export function hidePhotos<T extends Record<string, any>>(listing: T): T {
  if (!listing) return listing
  stripHiddenPhotos(listing)
  for (const k of ['comparables', 'history']) {
    if (Array.isArray(listing[k])) listing[k].forEach((row: PhotoListing) => stripHiddenPhotos(row))
  }
  return listing
}
