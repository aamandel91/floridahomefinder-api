import { type ClubRevisionSource } from '../models/ClubRevision.js';
import { ClubsRepository } from '../repository/clubs.js';
import type { Club, CreateClubInput, UpdateClubInput } from '../types/club.js';
export interface ClubWriteMeta {
    actor: string;
    source: ClubRevisionSource;
}
export declare class ClubWritesService {
    private repo;
    constructor(repo: ClubsRepository);
    createClub(input: CreateClubInput, meta: ClubWriteMeta): Promise<Club>;
    updateClub(id: string, input: UpdateClubInput, meta: ClubWriteMeta): Promise<Club | null>;
    listRevisions(clubId: string, limit?: number): Promise<Array<{
        id: string;
        createdAt: Date;
        actor: string;
        source: ClubRevisionSource;
        slug: string;
    }>>;
    getRevision(clubId: string, revisionId: string): Promise<{
        id: string;
        snapshot: Record<string, unknown>;
        createdAt: Date;
    } | null>;
    /**
     * Restore a prior snapshot. Creates a new revision of the current state first
     * (via updateClub), then applies the snapshot as a full content replace.
     */
    restoreRevision(clubId: string, revisionId: string, meta: ClubWriteMeta): Promise<Club | null>;
}
export declare function snapshotToUpdateInput(snapshot: Record<string, unknown>): UpdateClubInput;
//# sourceMappingURL=clubWrites.d.ts.map