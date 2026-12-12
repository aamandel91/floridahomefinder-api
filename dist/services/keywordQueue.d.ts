import type { KeywordQueueRow, KeywordQueueListFilters, KeywordQueueInsertItem, KeywordQueueProcessResult } from '../types/keywordQueue.js';
/** Mongoose-backed keyword queue — stub until KeywordQueue model is wired in admin routes. */
export declare class KeywordQueueService {
    list(_filters?: KeywordQueueListFilters): Promise<KeywordQueueRow[]>;
    addMany(_items: KeywordQueueInsertItem[]): Promise<KeywordQueueRow[]>;
    deleteById(_id: string): Promise<boolean>;
    processNext(_count: number, _authorEmail: string): Promise<KeywordQueueProcessResult>;
}
//# sourceMappingURL=keywordQueue.d.ts.map