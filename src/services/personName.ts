/**
 * Google can send a display name with a nickname in brackets, e.g.
 * "Robert Smith (Bob)", or the name repeated, e.g. "Andy Mandel (Andy Mandel)".
 * Split the bracketed part off: the name without it, plus the nickname when
 * it is not just the same name again.
 */
export function splitNickname(name: string): { name: string; nickname?: string } {
  const collapse = (v: string) => v.replace(/\s+/g, ' ').trim()
  const bare = collapse(name.replace(/\([^()]*\)/g, ' '))
  const inner = collapse(/\(([^()]*)\)/.exec(name)?.[1] || '')
  if (!inner || inner.toLowerCase() === bare.toLowerCase()) return { name: bare }
  return { name: bare, nickname: inner }
}

/**
 * Drops a bracket that only repeats the name ("Andy Mandel (Andy Mandel)").
 * A real nickname ("Robert Smith (Bob)") stays on the account, so the lead
 * can note it in SureSend; the site's form never shows the bracket.
 */
export function cleanPersonName(name: string): string {
  const split = splitNickname(name)
  return split.nickname ? name.replace(/\s+/g, ' ').trim() : split.name
}
