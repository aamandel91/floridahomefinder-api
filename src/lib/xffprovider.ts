import type { Request } from 'express'
import config from '../config.js'
import _debug from 'debug'

const debug = _debug('repliers:lib:xffprovider')

export function sanitizeIpAddr(ip: string): string {
  return ip.replace(/::ffff:/g, '').trim()
}

export class XFFProvider {
  private xff = ''
  private shouldProxy = false

  constructor(req?: Request, enable = false) {
    if (req) {
      this.xff = this.getClientIp(req)
      if (this.isSsgRequest(req)) {
        this.shouldProxy = false
      } else {
        this.shouldProxy = enable
      }
      debug(`x-forwarded-for: ${req.headers['x-forwarded-for']}, passed downstream: ${this.xff}`)
    }
  }

  isEnabled(): boolean {
    return (
      this.shouldProxy &&
      config.repliers.proxy_xff &&
      this.xff.length > 0
    )
  }

  getHeader(): string {
    return this.xff
  }

  private getClientIp(req: Request): string {
    if (this.isSsgRequest(req)) return ''
    if (this.isSsrRequest(req)) {
      // The website's server copies the visitor's X-Forwarded-For; Render only
      // appends after it, so the leftmost entry is the visitor.
      const xff = req.headers['x-forwarded-for']
      const first = typeof xff === 'string' ? xff.split(',')[0] : ''
      return first ? sanitizeIpAddr(first) : ''
    }
    // Other calls from the website's own server (page builds) are not a visitor.
    const siteToken = process.env['SITE_INTERNAL_TOKEN']
    if (siteToken && req.headers['x-site-token'] === siteToken) return ''
    // Browsers always send Origin on these cross-site fetches; the website's
    // own server-side fetches don't. Without this, cf-connecting-ip below is
    // Vercel's AWS address and Repliers sees (and blocks) it as one "visitor".
    if (!req.headers['origin']) return ''
    // Browser calls: Render sits behind Cloudflare, which sets the real client
    // IP here. X-Forwarded-For is not used because clients can prepend to it.
    const cf = req.headers['cf-connecting-ip'] || req.headers['true-client-ip']
    return typeof cf === 'string' ? sanitizeIpAddr(cf) : ''
  }

  private isSsrRequest(req: Request): boolean {
    const nextToken = req.headers['x-forwarded-for-token']
    const ssrToken = config.xff.ssr_token
    debug(`[isSsrRequest]: nextToken: ${String(nextToken)}, expectedToken: ${ssrToken}`)
    return !!nextToken && nextToken === ssrToken
  }

  private isSsgRequest(req: Request): boolean {
    const nextToken = req.headers['x-forwarded-for-token']
    const ssgToken = config.xff.ssg_token
    debug(`[isSsgRequest]: nextToken: ${String(nextToken)}, expectedToken: ${ssgToken}`)
    return !!nextToken && nextToken === ssgToken
  }
}
