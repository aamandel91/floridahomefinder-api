export const SEO_PAGES_INDEX = 'seo_pages';
export class ElasticsearchSeoPagesService {
    client;
    constructor(client) {
        this.client = client;
    }
    _available = null;
    _lastProbeAt = 0;
    _probeIntervalMs = 5 * 60 * 1000;
    async isAvailable() {
        const now = Date.now();
        if (this._available !== null && now - this._lastProbeAt < this._probeIntervalMs) {
            return this._available;
        }
        try {
            await this.client.ping();
            this._available = true;
        }
        catch {
            this._available = false;
        }
        this._lastProbeAt = now;
        return this._available;
    }
    async ensureIndex() {
        if (!(await this.isAvailable()))
            return;
        const exists = await this.client.indices.exists({ index: SEO_PAGES_INDEX });
        if (exists)
            return;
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
        });
    }
    async getByPath(path) {
        if (!(await this.isAvailable()))
            return null;
        const id = normalizeSeoPagePath(path);
        try {
            const res = await this.client.get({ index: SEO_PAGES_INDEX, id });
            return res._source ?? null;
        }
        catch (err) {
            const status = err?.meta?.statusCode;
            if (status === 404)
                return null;
            throw err;
        }
    }
    async getByPaths(paths) {
        if (!(await this.isAvailable()) || !paths.length)
            return [];
        const ids = paths.map((p) => normalizeSeoPagePath(p));
        const res = await this.client.mget({
            index: SEO_PAGES_INDEX,
            ids,
        });
        const out = [];
        for (const doc of res.docs) {
            if ('found' in doc && doc.found && '_source' in doc && doc._source) {
                out.push(doc._source);
            }
        }
        return out;
    }
    async listIndexable(limit = 50_000) {
        if (!(await this.isAvailable()))
            return [];
        await this.ensureIndex();
        const out = [];
        const pageSize = 500;
        let searchAfter;
        for (;;) {
            const body = {
                size: pageSize,
                query: { term: { indexable: true } },
                sort: [{ path: 'asc' }],
            };
            if (searchAfter)
                body.search_after = searchAfter;
            const res = await this.client.search({
                index: SEO_PAGES_INDEX,
                size: body.size,
                query: body.query,
                sort: body.sort,
                ...(searchAfter ? { search_after: searchAfter } : {}),
            });
            const hits = res.hits.hits;
            if (!hits.length)
                break;
            for (const h of hits) {
                if (h._source)
                    out.push(h._source);
            }
            if (hits.length < pageSize || out.length >= limit)
                break;
            const sort = hits[hits.length - 1].sort;
            if (!sort)
                break;
            searchAfter = sort;
        }
        return out;
    }
    async upsert(doc) {
        if (!(await this.isAvailable()))
            return;
        const id = normalizeSeoPagePath(doc.path);
        await this.client.index({
            index: SEO_PAGES_INDEX,
            id,
            document: { ...doc, path: id },
        });
    }
    async bulkUpsert(docs) {
        if (!(await this.isAvailable()) || !docs.length)
            return { indexed: 0 };
        const operations = docs.flatMap((doc) => {
            const id = normalizeSeoPagePath(doc.path);
            return [
                { index: { _index: SEO_PAGES_INDEX, _id: id } },
                { ...doc, path: id },
            ];
        });
        const result = await this.client.bulk({ operations, refresh: true });
        const indexed = (result.items ?? []).filter((item) => !item.index?.error).length;
        return { indexed };
    }
}
export function normalizeSeoPagePath(path) {
    const trimmed = path.trim();
    const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return withSlash.toLowerCase().replace(/\/+$/, '') || '/';
}
//# sourceMappingURL=seoPages.js.map