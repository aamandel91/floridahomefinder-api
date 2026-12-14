import { AsyncLocalStorage } from 'node:async_hooks'
import type { Request, Response, NextFunction } from 'express'
import config from '../config.js'
import { XFFProvider } from './xffprovider.js'

/**
 * Per-request Repliers attribution.
 *
 * Repliers counts a request as "protected" when it carries the visitor's IP in
 * `x-repliers-forwarded-for`, and wants everything else (crons, scripts, page
 * builds) on its own, clearly labelled API key. Each incoming HTTP request
 * gets its own XFFProvider here, so the shared Repliers clients can see which
 * visitor (if any) a call is for.
 *
 * Code that runs outside an HTTP request (in-process crons, scripts) has no
 * store and is treated as a background job.
 */
const storage = new AsyncLocalStorage<{ xff: XFFProvider | null }>()

export function repliersContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const isCron = req.path.startsWith('/api/cron')
  storage.run({ xff: isCron ? null : new XFFProvider(req, true) }, next)
}

/** The visitor IP to forward to Repliers, or '' for background work. */
export function currentVisitorIp(): string {
  const xff = storage.getStore()?.xff
  return xff && xff.isEnabled() ? xff.getHeader() : ''
}

/**
 * The key for a call made with the main REPLIERS_API_KEY: visitor traffic
 * keeps it; background work uses REPLIERS_JOBS_API_KEY when that is set.
 */
export function repliersKeyFor(visitorIp: string): string {
  if (visitorIp) return config.repliers.api_key
  return config.repliers.jobs_api_key || config.repliers.api_key
}

/** Headers for a direct fetch() to Repliers with the main key. */
export function repliersHeaders(): Record<string, string> {
  const ip = currentVisitorIp()
  const headers: Record<string, string> = { 'REPLIERS-API-KEY': repliersKeyFor(ip) }
  if (ip) headers['x-repliers-forwarded-for'] = ip
  return headers
}

/**
 * Run work as a background job even inside a visitor's request: no visitor
 * IP is forwarded and the jobs key is used. For bulk walks (the ~545-call
 * listing sitemap inventory) that one visitor's request happens to start;
 * under the visitor's IP they hit Repliers' per-visitor limit and 429.
 */
export function runAsBackground<T>(fn: () => Promise<T>): Promise<T> {
  return storage.run({ xff: null }, fn)
}
