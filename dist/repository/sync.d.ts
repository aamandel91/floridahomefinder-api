export declare class SyncRepository {
    startSync(_params?: unknown): Promise<readonly [{
        commit: () => Promise<any>;
    }, {
        id: string;
    }]>;
}
export declare class PeopleSyncRepository {
    createPeople(people: Array<{
        payload: unknown;
    }>, _tx: unknown): Promise<{
        id: number;
        payload: unknown;
    }[]>;
}
//# sourceMappingURL=sync.d.ts.map