export class SyncRepository {
    async startSync(_params) {
        const tx = { commit: async () => undefined };
        const sync = { id: 'stub-sync' };
        return [tx, sync];
    }
}
export class PeopleSyncRepository {
    async createPeople(people, _tx) {
        return people.map((person, index) => ({
            id: index + 1,
            payload: person.payload,
        }));
    }
}
//# sourceMappingURL=sync.js.map