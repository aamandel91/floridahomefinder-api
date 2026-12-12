import { ElasticsearchSeoPagesService } from './elasticsearch/seoPages.js';
export declare function syncSeoPages(seoPages: ElasticsearchSeoPagesService): Promise<{
    written: number;
    skipped: number;
    errors: string[];
}>;
//# sourceMappingURL=seoPagesSync.d.ts.map