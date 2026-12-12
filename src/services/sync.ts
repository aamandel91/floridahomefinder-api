export default class SyncService {
  async publishUpsert(_id: number, _payload: unknown) {
    return { ok: true }
  }

  async syncBossPeople(_params: unknown) {
    return { ok: true }
  }
}
