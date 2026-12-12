import type {
  KeywordQueueRow,
  KeywordQueueListFilters,
  KeywordQueueInsertItem,
  KeywordQueueProcessResult,
} from '../types/keywordQueue.js'

/** Mongoose-backed keyword queue — stub until KeywordQueue model is wired in admin routes. */
export class KeywordQueueService {
  async list(_filters: KeywordQueueListFilters = {}): Promise<KeywordQueueRow[]> {
    return []
  }

  async addMany(_items: KeywordQueueInsertItem[]): Promise<KeywordQueueRow[]> {
    return []
  }

  async deleteById(_id: string): Promise<boolean> {
    return false
  }

  async processNext(
    _count: number,
    _authorEmail: string,
  ): Promise<KeywordQueueProcessResult> {
    return { processed: 0, succeeded: 0, failed: 0, results: [] }
  }
}
