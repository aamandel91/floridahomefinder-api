import mongoose from 'mongoose'
import { ClubModel } from '../models/Club.js'
import { ClubRevisionModel, type ClubRevisionSource } from '../models/ClubRevision.js'
import { ClubsRepository } from '../repository/clubs.js'
import type { Club, CreateClubInput, UpdateClubInput } from '../types/club.js'

const MAX_REVISIONS_PER_CLUB = 30

export interface ClubWriteMeta {
  actor: string
  source: ClubRevisionSource
}

function toObjectId(id: string): mongoose.Types.ObjectId {
  return new mongoose.Types.ObjectId(id)
}

/** Snapshot of the Mongo club document before a write (for undo). */
async function loadRawClubDoc(clubId: string): Promise<Record<string, unknown> | null> {
  const doc = await ClubModel.findById(toObjectId(clubId)).lean()
  if (!doc) return null
  return { ...(doc as unknown as Record<string, unknown>) }
}

async function saveRevision(
  clubId: string,
  slug: string,
  snapshot: Record<string, unknown>,
  meta: ClubWriteMeta,
): Promise<void> {
  await ClubRevisionModel.create({
    clubId: toObjectId(clubId),
    slug,
    actor: meta.actor,
    source: meta.source,
    snapshot,
  })
  const keep = await ClubRevisionModel.find({ clubId: toObjectId(clubId) })
    .sort({ createdAt: -1 })
    .skip(MAX_REVISIONS_PER_CLUB)
    .select('_id')
    .lean()
  if (keep.length) {
    await ClubRevisionModel.deleteMany({ _id: { $in: keep.map((r) => r._id) } })
  }
}

export class ClubWritesService {
  constructor(private repo: ClubsRepository) {}

  async createClub(input: CreateClubInput, meta: ClubWriteMeta): Promise<Club> {
    const club = await this.repo.createClub(input)
    const raw = await loadRawClubDoc(club.id)
    if (raw) await saveRevision(club.id, club.slug, raw, meta)
    return club
  }

  async updateClub(id: string, input: UpdateClubInput, meta: ClubWriteMeta): Promise<Club | null> {
    const before = await loadRawClubDoc(id)
    if (!before) return null
    const slug = typeof before.slug === 'string' ? before.slug : ''
    await saveRevision(id, slug, before, meta)
    return this.repo.updateClub(id, input)
  }

  async listRevisions(
    clubId: string,
    limit = 10,
  ): Promise<Array<{ id: string; createdAt: Date; actor: string; source: ClubRevisionSource; slug: string }>> {
    const rows = await ClubRevisionModel.find({ clubId: toObjectId(clubId) })
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(1, limit), 50))
      .select('createdAt actor source slug')
      .lean()
    return rows.map((r) => ({
      id: String(r._id),
      createdAt: r.createdAt as Date,
      actor: r.actor,
      source: r.source as ClubRevisionSource,
      slug: r.slug,
    }))
  }

  async getRevision(
    clubId: string,
    revisionId: string,
  ): Promise<{ id: string; snapshot: Record<string, unknown>; createdAt: Date } | null> {
    if (!mongoose.isValidObjectId(revisionId)) return null
    const row = await ClubRevisionModel.findOne({
      _id: toObjectId(revisionId),
      clubId: toObjectId(clubId),
    }).lean()
    if (!row) return null
    return {
      id: String(row._id),
      snapshot: row.snapshot as Record<string, unknown>,
      createdAt: row.createdAt as Date,
    }
  }

  /**
   * Restore a prior snapshot. Creates a new revision of the current state first
   * (via updateClub), then applies the snapshot as a full content replace.
   */
  async restoreRevision(
    clubId: string,
    revisionId: string,
    meta: ClubWriteMeta,
  ): Promise<Club | null> {
    const revision = await this.getRevision(clubId, revisionId)
    if (!revision) return null
    const patch = snapshotToUpdateInput(revision.snapshot)
    return this.updateClub(clubId, patch, meta)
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
])

export function snapshotToUpdateInput(snapshot: Record<string, unknown>): UpdateClubInput {
  const patch: UpdateClubInput = {}
  for (const [key, value] of Object.entries(snapshot)) {
    if (RESTORE_OMIT.has(key)) continue
    if (key === 'areaId' && value != null) {
      patch.areaId = String(value)
      continue
    }
    ;(patch as Record<string, unknown>)[key] = value
  }
  return patch
}
