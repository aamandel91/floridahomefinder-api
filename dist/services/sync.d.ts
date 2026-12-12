export default class SyncService {
    publishUpsert(_id: number, _payload: unknown): Promise<{
        ok: boolean;
    }>;
    syncBossPeople(_params: unknown): Promise<{
        ok: boolean;
    }>;
}
//# sourceMappingURL=sync.d.ts.map