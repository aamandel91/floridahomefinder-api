import type { Client } from '@elastic/elasticsearch'
import type { SortResults } from '@elastic/elasticsearch/lib/api/types'

export const SEO_PAGES_INDEX = 'seo_pages'

export interface SeoPageDoc {
  path: string
  pageKind: 'club' | 'club-subdivision' | 'club-filter'
  activeCount: number
  indexable: boolean
  graceUntil: string | null
  lastmod: string
  updatedAt: string
}

export class ElasticsearchSeoPagesService {
  constructor(private client: Client) {}

  private _available: boolean | null = null
  private _lastProbeAt = 0
  private readonly _probeIntervalMs = 5 * 60 * 1000

  private async isAvailable(): Promise<boolean> {
    const now = Date.now()
    if (this._available !== null && now - this._lastProbeAt < this._probeIntervalMs) {
      return this._available
    }
    try {
      await this.client.ping()
      this._available = true
    } catch {
      this._available = false
    }
    this._lastProbeAt = now
    return this._available
  }

  async ensureIndex(): Promise<void> {
    if (!(await this.isAvailable())) return
    const exists = await this.client.indices.exists({ index: SEO_PAGES_INDEX })
    if (exists) return

    await this.client.indices.create({
      index: SEO_PAGES_INDEX,
      mappings: {
        properties: {
          path: { type: 'keyword' },
          pageKind: { type: 'keyword' },
          activeCount: { type: 'integer' },
          indexable: { type: 'boolean' },
          graceUntil: { type: 'date' },
          lastmod: { type: 'date', format: 'yyyy-MM-dd' },
          updatedAt: { type: 'date' },
        },
      },
    })
  }

  async getByPath(path: string): Promise<SeoPageDoc | null> {
    if (!(await this.isAvailable())) return null
    const id = normalizeSeoPagePath(path)
    try {
      const res = await this.client.get<SeoPageDoc>({ index: SEO_PAGES_INDEX, id })
      return res._source ?? null
    } catch (err: unknown) {
      const status = (err as { meta?: { statusCode?: number } })?.meta?.statusCode
      if (status === 404) return null
      throw err
    }
  }

  async getByPaths(paths: string[]): Promise<SeoPageDoc[]> {
    if (!(await this.isAvailable()) || !paths.length) return []
    const ids = paths.map((p) => normalizeSeoPagePath(p))
    const res = await this.client.mget<SeoPageDoc>({
      index: SEO_PAGES_INDEX,
      ids,
    })
    const out: SeoPageDoc[] = []
    for (const doc of res.docs) {
      if ('found' in doc && doc.found && '_source' in doc && doc._source) {
        out.push(doc._source)
      }
    }
    return out
  }

  async listIndexable(limit = 50_000): Promise<SeoPageDoc[]> {
    if (!(await this.isAvailable())) return []
    await this.ensureIndex()
    const out: SeoPageDoc[] = []
    const pageSize = 500
    let searchAfter: SortResults | undefined

    for (;;) {
      const body: Record<string, unknown> = {
        size: pageSize,
        query: { term: { indexable: true } },
        sort: [{ path: 'asc' }],
      }
      if (searchAfter) body.search_after = searchAfter

      const res = await this.client.search<SeoPageDoc>({
        index: SEO_PAGES_INDEX,
        size: body.size as number,
        query: body.query as Record<string, unknown>,
        sort: body.sort as Record<string, unknown>[],
        ...(searchAfter ? { search_after: searchAfter } : {}),
      })
      const hits = res.hits.hits
      if (!hits.length) break
      for (const h of hits) {
        if (h._source) out.push(h._source)
      }
      if (hits.length < pageSize || out.length >= limit) break
      const sort = hits[hits.length - 1].sort
      if (!sort) break
      searchAfter = sort
    }
    return out
  }

  async upsert(doc: SeoPageDoc): Promise<void> {
    if (!(await this.isAvailable())) return
    const id = normalizeSeoPagePath(doc.path)
    await this.client.index({
      index: SEO_PAGES_INDEX,
      id,
      document: { ...doc, path: id },
    })
  }

  async bulkUpsert(docs: SeoPageDoc[]): Promise<{ indexed: number }> {
    if (!(await this.isAvailable()) || !docs.length) return { indexed: 0 }
    const operations = docs.flatMap((doc) => {
      const id = normalizeSeoPagePath(doc.path)
      return [
        { index: { _index: SEO_PAGES_INDEX, _id: id } },
        { ...doc, path: id },
      ]
    })
    const result = await this.client.bulk({ operations, refresh: true })
    const indexed = (result.items ?? []).filter(
      (item) => !item.index?.error,
    ).length
    return { indexed }
  }
}

export function normalizeSeoPagePath(path: string): string {
  const trimmed = path.trim()
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return withSlash.toLowerCase().replace(/\/+$/, '') || '/'
}