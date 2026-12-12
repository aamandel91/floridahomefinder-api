import mongoose from 'mongoose';
import { ClubModel } from '../models/Club.js';
import { ClubRevisionModel } from '../models/ClubRevision.js';
const MAX_REVISIONS_PER_CLUB = 30;
function toObjectId(id) {
    return new mongoose.Types.ObjectId(id);
}
/** Snapshot of the Mongo club document before a write (for undo). */
async function loadRawClubDoc(clubId) {
    const doc = await ClubModel.findById(toObjectId(clubId)).lean();
    if (!doc)
        return null;
    return { ...doc };
}
async function saveRevision(clubId, slug, snapshot, meta) {
    await ClubRevisionModel.create({
        clubId: toObjectId(clubId),
        slug,
        actor: meta.actor,
        source: meta.source,
        snapshot,
    });
    const keep = await ClubRevisionModel.find({ clubId: toObjectId(clubId) })
        .sort({ createdAt: -1 })
        .skip(MAX_REVISIONS_PER_CLUB)
        .select('_id')
        .lean();
    if (keep.length) {
        await ClubRevisionModel.deleteMany({ _id: { $in: keep.map((r) => r._id) } });
    }
}
export class ClubWritesService {
    repo;
    constructor(repo) {
        this.repo = repo;
    }
    async createClub(input, meta) {
        const club = await this.repo.createClub(input);
        const raw = await loadRawClubDoc(club.id);
        if (raw)
            await saveRevision(club.id, club.slug, raw, meta);
        return club;
    }
    async updateClub(id, input, meta) {
        const before = await loadRawClubDoc(id);
        if (!before)
            return null;
        const slug = typeof before.slug === 'string' ? before.slug : '';
        await saveRevision(id, slug, before, meta);
        return this.repo.updateClub(id, input);
    }
    async listRevisions(clubId, limit = 10) {
        const rows = await ClubRevisionModel.find({ clubId: toObjectId(clubId) })
            .sort({ createdAt: -1 })
            .limit(Math.min(Math.max(1, limit), 50))
            .select('createdAt actor source slug')
            .lean();
        return rows.map((r) => ({
            id: String(r._id),
            createdAt: r.createdAt,
            actor: r.actor,
            source: r.source,
            slug: r.slug,
        }));
    }
    async getRevision(clubId, revisionId) {
        if (!mongoose.isValidObjectId(revisionId))
            return null;
        const row = await ClubRevisionModel.findOne({
            _id: toObjectId(revisionId),
            clubId: toObjectId(clubId),
        }).lean();
        if (!row)
            return null;
        return {
            id: String(row._id),
            snapshot: row.snapshot,
            createdAt: row.createdAt,
        };
    }
    /**
     * Restore a prior snapshot. Creates a new revision of the current state first
     * (via updateClub), then applies the snapshot as a full content replace.
     */
    async restoreRevision(clubId, revisionId, meta) {
        const revision = await this.getRevision(clubId, revisionId);
        if (!revision)
            return null;
        const patch = snapshotToUpdateInput(revision.snapshot);
        return this.updateClub(clubId, patch, meta);
    }
}
/** Fields never restored from a snapshot (identity / timestamps). */
const RESTORE_OMIT = new Set([
    '_id',
    'id',
    '__v',
    'slug',
    'createdAt',
    'updatedAt',
    'orgId',
]);
export function snapshotToUpdateInput(snapshot) {
    const patch = {};
    for (const [key, value] of Object.entries(snapshot)) {
        if (RESTORE_OMIT.has(key))
            continue;
        if (key === 'areaId' && value != null) {
            patch.areaId = String(value);
            continue;
        }
        ;
        patch[key] = value;
    }
    return patch;
}
//# sourceMappingURL=clubWrites.js.map