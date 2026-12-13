import axios, { AxiosRequestConfig } from 'axios'
import type { AppConfig } from '../../config.js'
import { ApiError } from '../../lib/errors.js'
import _debug from 'debug'
import pThrottle from 'p-throttle'
import { currentVisitorIp, repliersKeyFor } from '../../lib/repliersContext.js'
const debug = _debug('repliers:services:repliers')
export type ApiMethod = 'POST' | 'GET' | 'PATCH' | 'DELETE'
export interface ApiRequest extends Record<string, unknown> {}
export interface ApiResponse extends Record<string, unknown> {}
export interface ApiBody extends Record<string, unknown> {}

// Hard ceiling on how many calls may be waiting in the throttle queue at once.
// Beyond this we wait briefly for a slot, then 429 — rather than letting the
// queue grow without bound (minutes of hang → Render's 30s HTTP timeout).
// At 8 req/s, depth 48 clears in ~6s; MAX_QUEUE_WAIT_MS keeps SSR from
// cascading instant 429s when many Vercel instances share this one key.
const MAX_QUEUE_DEPTH = parseInt(process.env['REPLIERS_MAX_QUEUE_DEPTH'] || '48')
const MAX_QUEUE_WAIT_MS = parseInt(process.env['REPLIERS_MAX_QUEUE_WAIT_MS'] || '8000')
const QUEUE_POLL_MS = 100
/** Bounded wait when Repliers returns 429 with Retry-After (idempotent GET only). */
const MAX_429_RETRY_MS = 5000

function retryAfterMs(header: string | string[] | undefined): number {
  if (header == null) return 0
  const raw = Array.isArray(header) ? header[0] : header
  if (!raw) return 0
  const asSec = Number.parseInt(String(raw).trim(), 10)
  if (Number.isFinite(asSec) && asSec > 0) return asSec * 1000
  const asDate = Date.parse(String(raw))
  if (Number.isFinite(asDate)) return Math.max(0, asDate - Date.now())
  return 0
}

export default class RepliersBase {
  private throttledRequest
  private queueDepth = 0
  private currentKey: string

  constructor(private config: AppConfig) {
    this.currentKey = this.config.repliers.api_key
    const { axiosInstance, throttler } = this.createAxios(this.currentKey)
    this.throttledRequest = throttler(axiosInstance.request)
  }

  createAxios(key: string) {
    const axiosInstance = axios.create({
      baseURL: this.config.repliers.base_url,
      timeout: this.config.repliers.timeout_ms,
      headers: {
        'REPLIERS-API-KEY': key,
        'Content-Type': 'application/json'
      },
      paramsSerializer: {
        indexes: null
      },
      proxy: false // Bypass any proxy for direct HTTPS connection
    })
    const throttler = pThrottle({
      limit: this.config.repliers.limit,
      interval: this.config.repliers.interval,
      onDelay: () => {
        debug('[Repliers throttle] request delayed, queue depth: %d', this.queueDepth)
      }
    })
    return {
      axiosInstance,
      throttler
    }
  }

  // we can call throttler(axiosInstance.request) inside switchKey method
  // but this will require adding typings for private throttledRequest which is currently inferred perfectly
  // So this is just lazy way to avoid adding typings
  switchKey(key: string) {
    this.currentKey = key
    const { axiosInstance, throttler } = this.createAxios(key)
    this.throttledRequest = throttler(axiosInstance.request)
    this.queueDepth = 0
  }

  /**
   * Reserve a queue slot (increments queueDepth). Waits up to MAX_QUEUE_WAIT_MS
   * when saturated; throws 429 if still full. Caller must decrement in finally.
   */
  private async acquireQueueSlot(method: ApiMethod, url: string): Promise<void> {
    const waitStart = Date.now()
    let loggedWait = false
    while (true) {
      // Reserve before any await so concurrent callers cannot all slip under
      // the ceiling between check and increment.
      if (this.queueDepth < MAX_QUEUE_DEPTH) {
        this.queueDepth++
        return
      }
      if (!loggedWait) {
        loggedWait = true
        console.warn(
          '[Repliers] queue saturated (%d pending) — waiting up to %dms for slot %s %s',
          this.queueDepth,
          MAX_QUEUE_WAIT_MS,
          method,
          url
        )
      }
      if (Date.now() - waitStart >= MAX_QUEUE_WAIT_MS) {
        console.warn(
          '[Repliers] queue still saturated after %dms — dropping request %s %s',
          Date.now() - waitStart,
          method,
          url
        )
        throw new ApiError('Too many pending requests — please try again in a moment', 429)
      }
      await new Promise<void>((resolve) => setTimeout(resolve, QUEUE_POLL_MS))
    }
  }

  protected async request<Response>(
    method: ApiMethod,
    url: string,
    query?: ApiRequest,
    body?: ApiBody
  ): Promise<Response> {
    await this.acquireQueueSlot(method, url)

    const options: AxiosRequestConfig = {
      method,
      url,
      params: query,
      data: body
    }

    // Visitor calls carry the visitor IP ("protected" in Repliers); background
    // calls on the main key move to the jobs key when one is set.
    const visitorIp = currentVisitorIp()
    options.headers = visitorIp ? { 'x-repliers-forwarded-for': visitorIp } : {}
    if (this.currentKey === this.config.repliers.api_key) {
      options.headers['REPLIERS-API-KEY'] = repliersKeyFor(visitorIp)
    }

    const fullUrl = `${this.config.repliers.base_url}${url}`
    const tEnqueue = Date.now()

    const dispatch = async (attempt: number): Promise<Response> => {
      try {
        const axiosResponse = await this.throttledRequest(options)
        const totalMs = Date.now() - tEnqueue
        debug('[Repliers API Success] %s status=%d in %dms', fullUrl, axiosResponse.status, totalMs)
        return axiosResponse.data
      } catch (e: any) {
        const status = e.response?.status
        if (
          attempt === 0 &&
          method === 'GET' &&
          status === 429
        ) {
          const waitMs = Math.min(retryAfterMs(e.response?.headers?.['retry-after']), MAX_429_RETRY_MS)
          if (waitMs > 0) {
            console.warn(
              '[repliers:http] 429 on %s %s — retrying once after %dms',
              method,
              url,
              waitMs,
            )
            await new Promise<void>((resolve) => setTimeout(resolve, waitMs))
            return dispatch(1)
          }
        }
        const totalMs = Date.now() - tEnqueue
        const body = e.response?.data
        const bodyText = body == null ? null : typeof body === 'string' ? body : JSON.stringify(body)
        console.error('[repliers:http] error', JSON.stringify({
          method,
          url,
          status: status ?? 'NO_RESPONSE',
          code: e.code,
          message: e.message,
          retryAfter: e.response?.headers?.['retry-after'] ?? null,
          body: bodyText ? bodyText.slice(0, 400) : null,
          totalMs,
          queueDepth: this.queueDepth,
          attempt,
        }))
        debug(e.response)
        throw new ApiError('Repliers API error', status, e.response?.data)
      }
    }

    try {
      return await dispatch(0)
    } finally {
      this.queueDepth--
    }
  }
}
