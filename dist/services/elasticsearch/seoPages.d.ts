import type { Client } from '@elastic/elasticsearch';
export declare const SEO_PAGES_INDEX = "seo_pages";
export interface SeoPageDoc {
    path: string;
    pageKind: 'club' | 'club-subdivision' | 'club-filter';
    activeCount: number;
    indexable: boolean;
    graceUntil: string | null;
    lastmod: string;
    updatedAt: string;
}
export declare class ElasticsearchSeoPagesService {
    private client;
    constructor(client: Client);
    private _available;
    private _lastProbeAt;
    private readonly _probeIntervalMs;
    private isAvailable;
    ensureIndex(): Promise<void>;
    getByPath(path: string): Promise<SeoPageDoc | null>;
    getByPaths(paths: string[]): Promise<SeoPageDoc[]>;
    listIndexable(limit?: number): Promise<SeoPageDoc[]>;
    upsert(doc: SeoPageDoc): Promise<void>;
    bulkUpsert(docs: SeoPageDoc[]): Promise<{
        indexed: number;
    }>;
}
export declare function normalizeSeoPagePath(path: string): string;
//# sourceMappingURL=seoPages.d.ts.map