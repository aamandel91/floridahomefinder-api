import { AdminSettingModel } from '../models/AdminSetting.js'

/**
 * Admin-managed URL redirects (old URL path -> new URL). The website's
 * middleware reads the public list and answers matching requests with a
 * 301 (permanent) or 302 (temporary).
 */
export const URL_REDIRECTS_KEY = 'url_redirects'
export const MAX_REDIRECTS = 2000

export type UrlRedirect = { from: string; to: string; permanent: boolean }

/** "/Old-Page/?x=1" -> "/old-page". Paths compare without case or trailing slash. */
export function normalizeFromPath(input: string): string {
  let path = input.trim()
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname
    } catch {
      return ''
    }
  }
  path = path.split('#')[0]!.split('?')[0]!
  if (!path.startsWith('/')) path = `/${path}`
  path = path.replace(/\/{2,}/g, '/')
  if (path.length > 1) path = path.replace(/\/+$/, '')
  return path.toLowerCase()
}

const BLOCKED_PREFIXES = ['/admin', '/api', '/_next', '/backend']

export function validateRedirects(
  input: unknown,
): { redirects: UrlRedirect[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'redirects must be a list' }
  if (input.length > MAX_REDIRECTS) return { error: `At most ${MAX_REDIRECTS} redirects` }
  const seen = new Set<string>()
  const redirects: UrlRedirect[] = []
  for (const row of input) {
    const rawFrom = typeof row?.from === 'string' ? row.from : ''
    const to = typeof row?.to === 'string' ? row.to.trim() : ''
    const from = normalizeFromPath(rawFrom)
    if (!from || from === '/') return { error: `"${rawFrom}" is not a valid old URL` }
    if (BLOCKED_PREFIXES.some((p) => from === p || from.startsWith(`${p}/`))) {
      return { error: `${from} can't be redirected` }
    }
    if (!(to.startsWith('/') && !to.startsWith('//')) && !/^https:\/\//i.test(to)) {
      return { error: `New URL for ${from} must start with / or https://` }
    }
    if (to.startsWith('/') && normalizeFromPath(to) === from) {
      return { error: `${from} redirects to itself` }
    }
    if (seen.has(from)) return { error: `${from} is listed twice` }
    seen.add(from)
    redirects.push({ from, to, permanent: row?.permanent !== false })
  }
  return { redirects }
}

export async function getRedirects(): Promise<UrlRedirect[]> {
  const record = await AdminSettingModel.findOne({ key: URL_REDIRECTS_KEY }).lean()
  const value = record?.value as { redirects?: unknown } | undefined
  return Array.isArray(value?.redirects) ? (value!.redirects as UrlRedirect[]) : []
}

export async function saveRedirects(
  redirects: UrlRedirect[],
  updatedBy?: string,
): Promise<UrlRedirect[]> {
  await AdminSettingModel.findOneAndUpdate(
    { key: URL_REDIRECTS_KEY },
    { value: { redirects }, updatedBy },
    { upsert: true },
  )
  return redirects
}
