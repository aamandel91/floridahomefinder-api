import { assertNoClubPlaceholders } from '../../lib/clubTemplatePlaceholder.js'
import type { CreateClubInput, UpdateClubInput } from '../../types/club.js'
import { slugify } from './helpers.js'

/** MCP-only videoUrl/videoTitle map onto `videos` before Mongo writes. */
export function applyClubVideoShortcut(
  patch: Record<string, unknown>,
  src: { videoUrl?: string; videoTitle?: string },
): void {
  delete patch.videoUrl
  delete patch.videoTitle
  if (src.videoUrl === undefined) return
  if (src.videoUrl === '') {
    patch.videos = []
    return
  }
  const title = src.videoTitle?.trim()
  patch.videos = title ? [{ url: src.videoUrl, title }] : [{ url: src.videoUrl }]
}

const MCP_ONLY_KEYS = new Set([
  'area',
  'subdivisions',
  'videoUrl',
  'videoTitle',
  'response',
  'id_or_slug',
  'updates',
])

/**
 * Strip MCP-only keys, apply video shortcut + placeholder checks, return typed patch.
 */
export function buildClubUpdateInput(
  updates: Record<string, unknown>,
  opts: { areaId?: string; tool?: string } = {},
): UpdateClubInput {
  const { area: _area, subdivisions: _subs, videoUrl, videoTitle, response: _r, ...rest } =
    updates as Record<string, unknown> & {
      area?: string
      subdivisions?: string[]
      videoUrl?: string
      videoTitle?: string
      response?: string
    }
  const patch: Record<string, unknown> = { ...rest }
  for (const key of MCP_ONLY_KEYS) delete patch[key]
  applyClubVideoShortcut(patch, { videoUrl, videoTitle })
  if (patch.slug) patch.slug = slugify(String(patch.slug))
  if (opts.areaId) patch.areaId = opts.areaId
  assertNoClubPlaceholders(patch, opts.tool ?? 'update_club')
  return patch as UpdateClubInput
}

export function buildClubCreateInput(
  input: Record<string, unknown>,
  areaId: string,
  tool = 'create_club',
): CreateClubInput {
  const {
    area: _area,
    subdivisions: _subs,
    videoUrl,
    videoTitle,
    response: _r,
    name,
    slug: slugIn,
    ...rest
  } = input as Record<string, unknown> & {
    area?: string
    subdivisions?: string[]
    videoUrl?: string
    videoTitle?: string
    response?: string
    name: string
    slug?: string
  }
  if (typeof name !== 'string' || name.trim().length < 2) {
    throw new Error('name is required')
  }
  const createDoc: Record<string, unknown> = {
    ...rest,
    name,
    slug: slugIn ? slugify(String(slugIn)) : slugify(name),
    areaId,
    status: (rest.status as string) ?? 'draft',
  }
  applyClubVideoShortcut(createDoc, { videoUrl, videoTitle })
  assertNoClubPlaceholders(createDoc, tool)
  return createDoc as unknown as CreateClubInput
}
