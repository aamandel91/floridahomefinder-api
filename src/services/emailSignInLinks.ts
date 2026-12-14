import crypto from 'node:crypto'
import { MagicLinkModel } from '../models/MagicLink.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { tenant as backendTenant } from '../config/tenant.config.js'

/**
 * Sierra-style email links (Andy 2026-12-14: "all of their emails have magic
 * links"): every link to our site in an email to a site user signs them in.
 * One reusable token per email; each link carries its own landing path.
 */

const EMAIL_LINK_TTL_DAYS = 14

/** Paths that must keep working as they are (unsubscribe, stop, tracking, auth). */
function skipPath(path: string): boolean {
  return (
    path.startsWith('/api/') ||
    path.startsWith('/backend/') ||
    /unsubscribe|\/stop\b|reset-password/i.test(path)
  )
}

/**
 * Rewrite our site links: in HTML only inside href="…" (never images), in
 * plain text every bare URL. makeUrl gets the path + query to land on.
 */
export function rewriteSiteLinks(
  content: string,
  siteUrl: string,
  makeUrl: (path: string) => string,
  kind: 'html' | 'text',
): string {
  const base = siteUrl.replace(/\/$/, '')
  const esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const toPath = (rest: string | undefined) => {
    const path = rest && rest.startsWith('/') ? rest : `/${rest ?? ''}`.replace(/^\/\?/, '/?')
    return path
  }
  if (kind === 'html') {
    const re = new RegExp(`href=(["'])${esc}(/[^"']*)?\\1`, 'g')
    return content.replace(re, (whole, quote: string, rest: string | undefined) => {
      const path = toPath(rest).replace(/&amp;/g, '&')
      if (skipPath(path)) return whole
      return `href=${quote}${makeUrl(path).replace(/&/g, '&amp;')}${quote}`
    })
  }
  const re = new RegExp(`${esc}(/[^\\s"'<>)]*)?`, 'g')
  return content.replace(re, (whole, rest: string | undefined) => {
    const path = toPath(rest)
    return skipPath(path) ? whole : makeUrl(path)
  })
}

/** For an email to a site user: one reusable sign-in token, every site link rewritten. */
export async function signInEmailLinks(input: {
  email: string
  html: string
  text?: string
}): Promise<{ html: string; text?: string }> {
  const user = await SiteUserModel.findOne({ email: input.email.trim().toLowerCase() }).select('_id').lean()
  if (!user) return input
  const siteUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const token = crypto.randomUUID()
  const makeUrl = (path: string) =>
    `${siteUrl}/api/auth/magic-link?token=${encodeURIComponent(token)}&next=${encodeURIComponent(path)}`
  const html = rewriteSiteLinks(input.html, siteUrl, makeUrl, 'html')
  const text = input.text === undefined ? undefined : rewriteSiteLinks(input.text, siteUrl, makeUrl, 'text')
  if (html === input.html && text === input.text) return input
  await MagicLinkModel.create({
    token,
    userId: user._id,
    purpose: 'email_signin',
    expiresAt: new Date(Date.now() + EMAIL_LINK_TTL_DAYS * 24 * 60 * 60 * 1000),
    reusable: true,
  })
  return { html, text }
}
