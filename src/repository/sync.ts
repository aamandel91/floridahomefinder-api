export class SyncRepository {
  async startSync(_params?: unknown) {
    const tx = { commit: async () => undefined }
    const sync = { id: 'stub-sync' }
    return [tx, sync] as const
  }
}

export class PeopleSyncRepository {
  async createPeople(people: Array<{ payload: unknown }>, _tx: unknown) {
    return people.map((person, index) => ({
      id: index + 1,
      payload: person.payload,
    }))
  }
}
