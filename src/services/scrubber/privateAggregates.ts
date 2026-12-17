/**
 * Keeps MLS-private fields out of Repliers `aggregates` and `searchFields`.
 *
 * `fields` is already sanitized (sanitizeRepliersFieldsParam), but an
 * aggregate on a private raw field returns its values, so anyone could read
 * broker remarks, showing instructions, owner names or agent phones through
 * /listings/search?aggregates=raw.PrivateRemarks. A raw key is allowed when
 * it is on the public mlsExtras allowlist; otherwise it is dropped when its
 * name looks private.
 */
import { isBlockedMlsKey, sanitizeRepliersFieldsParam } from './mlsExtras.js'

const PRIVATE_NAME =
  /private|showing|owner|security|lock ?box|agent|office|phone|email|instruction|commission|compensation|gate|alarm|access|contact|occupant|tenant/i

export function isPrivateRawKey(key: string): boolean {
  if (sanitizeRepliersFieldsParam(`raw.${key}`) === `raw.${key}`) return false
  return isBlockedMlsKey(key) || PRIVATE_NAME.test(key)
}

function keep(part: string): boolean {
  const p = part.trim()
  if (p === 'raw') return false
  return !(p.startsWith('raw.') && isPrivateRawKey(p.slice(4)))
}

function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((v) => keep(String(v)))
  if (typeof value === 'string') return value.split(',').filter(keep).join(',')
  return value
}

/** Drops private raw keys from `aggregates` and `searchFields`, in place. */
export function dropPrivateAggregates(params: Record<string, unknown>): void {
  for (const name of ['aggregates', 'searchFields']) {
    if (params[name] == null) continue
    const cleaned = clean(params[name])
    if ((Array.isArray(cleaned) && cleaned.length === 0) || cleaned === '') delete params[name]
    else params[name] = cleaned
  }
}
