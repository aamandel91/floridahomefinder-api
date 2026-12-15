/**
 * Google can send a display name with the name repeated in brackets, e.g.
 * "Andy Mandel (Andy Mandel)" when the account shows a nickname. Drop a
 * trailing bracket that only repeats the name before it. A real nickname
 * such as "Robert Smith (Bob)" is kept.
 */
export function cleanPersonName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ')
  const m = /^(.*\S)\s*\(([^()]*)\)$/.exec(trimmed)
  if (!m) return trimmed
  const outer = m[1]!.trim()
  const inner = m[2]!.trim().replace(/\s+/g, ' ')
  if (!inner || inner.toLowerCase() === outer.toLowerCase()) return outer
  return trimmed
}
