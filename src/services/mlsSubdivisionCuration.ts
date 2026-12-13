import type { Logger } from 'pino'
import mongoose from 'mongoose'
import type { AppConfig } from '../config.js'
import AdminSettingsService from './adminSettings.js'
import { MlsSubdivisionGroupModel } from '../models/MlsSubdivisionGroup.js'
import { SubdivisionContentModel } from '../models/SubdivisionContent.js'
import {
  EMPTY_MLS_SUBDIVISION_CURATION,
  MLS_SUBDIVISION_CURATION_KEY,
  type MlsSubdivisionCurationMap,
  type MlsSubdivisionCuratedGroup,
  type MlsSubdivisionConfidence,
} from '../types/mlsSubdivisionCuration.js'
import {
  groupSubdivisionNames,
  isJunkSubdivisionName,
  isMlsZoneCodeSubdivision,
  looksTruncatedSubdivision,
} from '../lib/mlsSubdivisionNormalize.js'
import { AdminSettingModel } from '../models/AdminSetting.js'
import { SEARCH_AREA_KEY } from '../types/searchArea.js'
import { DEFAULT_SEARCH_AREA_BOUNDS } from '../lib/searchAreaBounds.js'
import { repliersHeaders } from '../lib/repliersContext.js'

type SearchAreaGeo = {
  bounds: {
    minLng: number
    maxLng: number
    minLat: number
    maxLat: number
  }
  selectedCounties: string[]
  selectedCities: string[]
  includePolygon: [number, number][][] | null
}

function boundsToMapParam(b: SearchAreaGeo['bounds']): string {
  return JSON.stringify([
    [
      [b.minLng, b.maxLat],
      [b.maxLng, b.maxLat],
      [b.maxLng, b.minLat],
      [b.minLng, b.minLat],
      [b.minLng, b.maxLat],
    ],
  ])
}

function closeRing(ring: [number, number][]): [number, number][] {
  if (!ring.length) return ring
  const [fx, fy] = ring[0]
  const [lx, ly] = ring[ring.length - 1]
  return fx === lx && fy === ly ? ring : [...ring, ring[0]]
}

export type RebuildOptions = {
  /** Run OpenAI label pass on the messiest clusters. Default true. */
  llm?: boolean
  /** Max clusters to send to OpenAI. Default 300. */
  llmLimit?: number
  updatedBy?: string
}

/** Sortable columns for the admin groups table. */
export const MLS_SUBDIVISION_GROUP_SORT_FIELDS = [
  'label',
  'rawCount',
  'activeCount',
  'confidence',
  'hidden',
  'updatedAt',
] as const
export type MlsSubdivisionGroupSortField =
  (typeof MLS_SUBDIVISION_GROUP_SORT_FIELDS)[number]

/** Sortable columns for the admin raw-spellings table. */
export const MLS_SUBDIVISION_RAW_SORT_FIELDS = [
  'raw',
  'label',
  'confidence',
  'hidden',
  'activeCount',
  'updatedAt',
] as const
export type MlsSubdivisionRawSortField =
  (typeof MLS_SUBDIVISION_RAW_SORT_FIELDS)[number]

export const MLS_SUBDIVISION_CONFIDENCES = [
  'rule',
  'llm',
  'reviewed',
  'manual',
] as const

/**
 * Curates MLS subdivisions for the admin-configured search area and persists
 * them to Mongo (per-group docs + AdminSetting snapshot for the public picker).
 */
export default class MlsSubdivisionCurationService {
  constructor(
    private logger: Logger,
    private config: AppConfig,
    private adminSettings: AdminSettingsService
  ) {}

  async getCurationMap(): Promise<MlsSubdivisionCurationMap> {
    const setting = await this.adminSettings.getSetting(MLS_SUBDIVISION_CURATION_KEY)
    if (setting?.value && typeof setting.value === 'object') {
      return {
        ...EMPTY_MLS_SUBDIVISION_CURATION,
        ...(setting.value as MlsSubdivisionCurationMap),
      }
    }
    // Fallback: rebuild snapshot from group documents if setting missing
    return this.buildMapFromDocuments()
  }

  async saveCurationMap(
    map: MlsSubdivisionCurationMap,
    updatedBy?: string
  ): Promise<MlsSubdivisionCurationMap> {
    await this.adminSettings.updateSetting(
      MLS_SUBDIVISION_CURATION_KEY,
      map,
      updatedBy
    )
    return map
  }

  /** List groups for admin UI (paginated, filterable, sortable). */
  async listGroups(opts: {
    hidden?: boolean
    q?: string
    city?: string
    clubId?: string
    confidence?: MlsSubdivisionConfidence
    /** When true, only admin-authored map/rules (and legacy manual) groups. */
    manualOnly?: boolean
    sortBy?: MlsSubdivisionGroupSortField
    sortDir?: 'asc' | 'desc'
    limit?: number
    skip?: number
  } = {}) {
    const filter: Record<string, unknown> = {}
    const and: Record<string, unknown>[] = []
    if (opts.manualOnly) {
      and.push({
        $or: [
          { definitionType: { $in: ['map', 'rules'] } },
          {
            confidence: 'manual',
            $or: [
              { definitionType: { $exists: false } },
              { definitionType: null },
            ],
          },
        ],
      })
    }
    if (typeof opts.hidden === 'boolean') filter.hidden = opts.hidden
    if (opts.clubId && mongoose.isValidObjectId(opts.clubId)) {
      filter.clubId = new mongoose.Types.ObjectId(opts.clubId)
    }
    if (
      opts.confidence &&
      (MLS_SUBDIVISION_CONFIDENCES as readonly string[]).includes(
        opts.confidence
      )
    ) {
      filter.confidence = opts.confidence
    }
    if (opts.city?.trim()) {
      filter.cities = new RegExp(
        `^${opts.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        'i'
      )
    }
    if (opts.q?.trim()) {
      const re = new RegExp(opts.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      and.push({ $or: [{ label: re }, { raw: re }] })
    }
    if (and.length) filter.$and = and
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500)
    const skip = Math.max(opts.skip ?? 0, 0)

    // Sort: whitelist of admin-table columns. label/rawCount need computed
    // fields (case-insensitive label, array length) — hence aggregation.
    const dir = opts.sortDir === 'asc' ? 1 : -1
    const sortBy = opts.sortBy
    const sortSpec: Record<string, 1 | -1> = (() => {
      switch (sortBy) {
        case 'label':
          return { labelSort: dir, _id: 1 }
        case 'rawCount':
          return { rawCount: dir, labelSort: 1, _id: 1 }
        case 'confidence':
          return { confidence: dir, labelSort: 1, _id: 1 }
        case 'hidden':
          return { hidden: dir, labelSort: 1, _id: 1 }
        case 'updatedAt':
          return { updatedAt: dir, labelSort: 1, _id: 1 }
        case 'activeCount':
          return { activeCount: dir, labelSort: 1, _id: 1 }
        default:
          // Legacy default: most listings first, then A–Z.
          return { activeCount: -1, labelSort: 1, _id: 1 }
      }
    })()

    type GroupDoc = {
      _id: { toString(): string }
      label: string
      raw: string[]
      clubId?: { toString(): string }
      cities?: string[]
      confidence: string
      hidden?: boolean
      activeCount?: number
      updatedAt?: Date
    }
    const [result] = await MlsSubdivisionGroupModel.aggregate<{
      items: GroupDoc[]
      total: Array<{ n: number }>
    }>([
      { $match: filter },
      {
        $addFields: {
          rawCount: { $size: { $ifNull: ['$raw', []] } },
          labelSort: { $toLower: '$label' },
        },
      },
      { $sort: sortSpec },
      {
        $facet: {
          items: [
            { $skip: skip },
            { $limit: limit },
            { $project: { labelSort: 0, rawCount: 0 } },
          ],
          total: [{ $count: 'n' }],
        },
      },
    ])
    const items = result?.items ?? []
    const total = result?.total?.[0]?.n ?? 0
    return {
      total,
      items: items.map((d) => ({
        id: String(d._id),
        label: d.label,
        raw: d.raw,
        definitionType: (d as { definitionType?: string }).definitionType ?? null,
        rawRules: ((d as { rawRules?: Array<{ op?: string; value?: string }> }).rawRules ??
          []) as Array<{ op: 'contains'; value: string }>,
        clubId: d.clubId ? String(d.clubId) : null,
        cities: d.cities ?? [],
        confidence: d.confidence as MlsSubdivisionConfidence,
        hidden: Boolean(d.hidden),
        activeCount: d.activeCount ?? 0,
        updatedAt: d.updatedAt,
      })),
    }
  }

  /**
   * Raw-level rows for the admin "Raw names" view: every MLS spelling with the
   * group (label) it currently belongs to. Powers multi-select re-grouping.
   */
  async listRaws(opts: {
    hidden?: boolean
    q?: string
    city?: string
    confidence?: MlsSubdivisionConfidence
    sortBy?: MlsSubdivisionRawSortField
    sortDir?: 'asc' | 'desc'
    limit?: number
    skip?: number
  } = {}) {
    const match: Record<string, unknown> = {}
    if (typeof opts.hidden === 'boolean') match.hidden = opts.hidden
    if (
      opts.confidence &&
      (MLS_SUBDIVISION_CONFIDENCES as readonly string[]).includes(
        opts.confidence
      )
    ) {
      match.confidence = opts.confidence
    }
    if (opts.city?.trim()) {
      match.cities = new RegExp(
        `^${opts.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        'i'
      )
    }
    const post: Record<string, unknown> = {}
    if (opts.q?.trim()) {
      const re = new RegExp(
        opts.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      )
      post.$or = [{ raw: re }, { label: re }]
    }
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500)
    const skip = Math.max(opts.skip ?? 0, 0)

    const dir = opts.sortDir === 'desc' ? -1 : 1
    const sortSpec: Record<string, 1 | -1> = (() => {
      switch (opts.sortBy) {
        case 'label':
          return { labelSort: dir, rawSort: 1, _id: 1 }
        case 'confidence':
          return { confidence: dir, rawSort: 1, _id: 1 }
        case 'hidden':
          return { hidden: dir, rawSort: 1, _id: 1 }
        case 'activeCount':
          return { activeCount: dir, rawSort: 1, _id: 1 }
        case 'updatedAt':
          return { updatedAt: dir, rawSort: 1, _id: 1 }
        case 'raw':
        default:
          return { rawSort: dir, _id: 1 }
      }
    })()

    type RawDoc = {
      _id: { toString(): string }
      raw: string
      label: string
      cities?: string[]
      confidence: string
      hidden?: boolean
      activeCount?: number
      updatedAt?: Date
    }
    const [result] = await MlsSubdivisionGroupModel.aggregate<{
      items: RawDoc[]
      total: Array<{ n: number }>
    }>([
      { $match: match },
      { $unwind: '$raw' },
      { $match: post },
      {
        $addFields: {
          rawSort: { $toLower: '$raw' },
          labelSort: { $toLower: '$label' },
        },
      },
      { $sort: sortSpec },
      {
        $facet: {
          items: [
            { $skip: skip },
            { $limit: limit },
            { $project: { rawSort: 0, labelSort: 0 } },
          ],
          total: [{ $count: 'n' }],
        },
      },
    ])
    const items = result?.items ?? []
    const total = result?.total?.[0]?.n ?? 0
    return {
      total,
      items: items.map((d) => ({
        raw: d.raw,
        groupId: String(d._id),
        label: d.label,
        cities: d.cities ?? [],
        confidence: d.confidence as MlsSubdivisionConfidence,
        hidden: Boolean(d.hidden),
        activeCount: d.activeCount ?? 0,
        updatedAt: d.updatedAt,
      })),
    }
  }

  /**
   * Move raw MLS spellings into a target group (merge semantics):
   * - each spelling is $pull-ed from whichever other group currently holds it
   * - groups left with zero spellings are deleted (raw[] must be non-empty)
   * - target gains the spellings + the union of contributing groups' cities
   * - picker/search see the move immediately (Mongo is the picker's source)
   */
  async moveRaws(
    targetGroupId: string,
    raws: string[],
    updatedBy?: string
  ): Promise<{
    target: {
      id: string
      label: string
      raw: string[]
      cities: string[]
      clubId: string | null
      confidence: MlsSubdivisionConfidence
      hidden: boolean
      activeCount: number
    } | null
    moved: number
    removedFrom: number
    deletedEmptyGroups: number
  }> {
    const target = await MlsSubdivisionGroupModel.findById(targetGroupId)
    if (!target) return { target: null, moved: 0, removedFrom: 0, deletedEmptyGroups: 0 }

    const wanted = [...new Set(raws.map((r) => String(r).trim()).filter(Boolean))]
    const incoming = wanted.filter((r) => !target.raw.includes(r))
    if (!incoming.length) {
      return {
        target: {
          id: String(target._id),
          label: target.label,
          raw: target.raw,
          cities: target.cities ?? [],
          clubId: target.clubId ? String(target.clubId) : null,
          confidence: target.confidence as MlsSubdivisionConfidence,
          hidden: Boolean(target.hidden),
          activeCount: target.activeCount ?? 0,
        },
        moved: 0,
        removedFrom: 0,
        deletedEmptyGroups: 0,
      }
    }

    // Groups (other than target) that currently hold any of these spellings.
    const sources = await MlsSubdivisionGroupModel.find({
      _id: { $ne: target._id },
      raw: { $in: incoming },
    }).lean()

    const contributedCities = [
      ...new Set(
        sources.flatMap((s) => (s.cities ?? []) as string[]).map((c) => String(c).trim()).filter(Boolean)
      ),
    ]

    const pullResult = await MlsSubdivisionGroupModel.updateMany(
      { _id: { $ne: target._id }, raw: { $in: incoming } },
      { $pull: { raw: { $in: incoming } } }
    )

    // A group whose every spelling moved away is useless — drop it.
    const emptyCleanup = await MlsSubdivisionGroupModel.deleteMany({
      _id: { $ne: target._id },
      $or: [{ raw: { $size: 0 } }, { raw: { $exists: false } }],
    })

    const nextRaw = [...new Set([...target.raw, ...incoming])].sort((a, b) =>
      a.localeCompare(b)
    )
    const nextCities = [
      ...new Set([...(target.cities ?? []), ...contributedCities]),
    ].sort((a, b) => a.localeCompare(b))
    target.raw = nextRaw
    target.cities = nextCities
    if (updatedBy) target.updatedBy = updatedBy
    await target.save()

    await this.refreshSnapshot(updatedBy, 'admin move raws')

    return {
      target: {
        id: String(target._id),
        label: target.label,
        raw: target.raw,
        cities: target.cities,
        clubId: target.clubId ? String(target.clubId) : null,
        confidence: target.confidence as MlsSubdivisionConfidence,
        hidden: Boolean(target.hidden),
        activeCount: target.activeCount ?? 0,
      },
      moved: incoming.length,
      removedFrom: pullResult.modifiedCount ?? sources.length,
      deletedEmptyGroups: emptyCleanup.deletedCount ?? 0,
    }
  }

  /**
   * Assign a group (and its content doc, if any) to a parent club — or detach
   * it with null. Keeps SubdivisionContent.clubId in sync so the nested
   * /{city}/{club}/{subdivision} URL gate and the club page's subdivision
   * links follow the assignment immediately. clubId is not part of the
   * picker snapshot, so no snapshot refresh is needed here.
   */
  private async assignClub(
    groupId: string,
    clubId: string | null | undefined,
    updatedBy?: string
  ): Promise<string | null> {
    const oid =
      clubId && mongoose.isValidObjectId(clubId)
        ? new mongoose.Types.ObjectId(clubId)
        : null
    const doc = await MlsSubdivisionGroupModel.findByIdAndUpdate(
      groupId,
      { $set: { clubId: oid, updatedBy } },
      { new: true }
    ).lean()
    if (!doc) return null
    await SubdivisionContentModel.updateMany(
      {
        label: new RegExp(
          `^${String(doc.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
          'i'
        ),
      },
      { $set: { clubId: oid, updatedBy } }
    )
    return oid ? String(oid) : null
  }

  /**
   * Move raw spellings into a brand-new label (choose-label dialog → "Create
   * new"). Same merge semantics as moveRaws; if a group with this exact
   * label already exists, the spellings simply move into it instead.
   * When clubId is supplied the (new or existing) label is assigned to that
   * club — this is the club page's "group raw into a label" quick-create.
   */
  async moveRawsToNewLabel(
    label: string,
    raws: string[],
    updatedBy?: string,
    clubId?: string | null
  ): Promise<{
    target: {
      id: string
      label: string
      raw: string[]
      cities: string[]
      clubId: string | null
      confidence: MlsSubdivisionConfidence
      hidden: boolean
      activeCount: number
    } | null
    moved: number
    removedFrom: number
    deletedEmptyGroups: number
    created: boolean
  }> {
    const cleanLabel = String(label || '').trim()
    if (!cleanLabel) {
      return {
        target: null,
        moved: 0,
        removedFrom: 0,
        deletedEmptyGroups: 0,
        created: false,
      }
    }

    // Exact-label match (case-insensitive) → plain move into the existing chip.
    const existing = await MlsSubdivisionGroupModel.findOne({
      label: new RegExp(
        `^${cleanLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        'i'
      ),
    }).lean()
    if (existing) {
      const result = await this.moveRaws(String(existing._id), raws, updatedBy)
      if (clubId !== undefined) {
        const assigned = await this.assignClub(
          String(existing._id),
          clubId,
          updatedBy
        )
        if (result.target) result.target.clubId = assigned
      }
      return { ...result, created: false }
    }

    const wanted = [...new Set(raws.map((r) => String(r).trim()).filter(Boolean))]
    if (!wanted.length) {
      return {
        target: null,
        moved: 0,
        removedFrom: 0,
        deletedEmptyGroups: 0,
        created: false,
      }
    }

    const sources = await MlsSubdivisionGroupModel.find({
      raw: { $in: wanted },
    }).lean()
    const contributedCities = [
      ...new Set(
        sources
          .flatMap((s) => (s.cities ?? []) as string[])
          .map((c) => String(c).trim())
          .filter(Boolean)
      ),
    ]

    const pullResult = await MlsSubdivisionGroupModel.updateMany(
      { raw: { $in: wanted } },
      { $pull: { raw: { $in: wanted } } }
    )
    const emptyCleanup = await MlsSubdivisionGroupModel.deleteMany({
      $or: [{ raw: { $size: 0 } }, { raw: { $exists: false } }],
    })

    const doc = await MlsSubdivisionGroupModel.create({
      label: cleanLabel,
      raw: [...wanted].sort((a, b) => a.localeCompare(b)),
      cities: [...contributedCities].sort((a, b) => a.localeCompare(b)),
      clubId:
        clubId && mongoose.isValidObjectId(clubId)
          ? new mongoose.Types.ObjectId(clubId)
          : undefined,
      hidden: false,
      confidence: 'manual',
      activeCount: 0,
      updatedBy,
    })

    await this.refreshSnapshot(updatedBy, 'admin move raws to new label')

    return {
      target: {
        id: String(doc._id),
        label: doc.label,
        raw: doc.raw,
        cities: doc.cities ?? [],
        clubId: doc.clubId ? String(doc.clubId) : null,
        confidence: doc.confidence as MlsSubdivisionConfidence,
        hidden: Boolean(doc.hidden),
        activeCount: doc.activeCount ?? 0,
      },
      moved: wanted.length,
      removedFrom: pullResult.modifiedCount ?? sources.length,
      deletedEmptyGroups: emptyCleanup.deletedCount ?? 0,
      created: true,
    }
  }

  /**
   * Bulk hide/unhide every label that contains at least one of the given raw
   * spellings (raw-view multi-select). Hiding is label-level, so unselected
   * spellings sharing a label with a selected one are hidden too — the
   * caller surfaces the affected label count for honesty.
   */
  async bulkSetHiddenByRaws(
    raws: string[],
    hidden: boolean,
    updatedBy?: string
  ): Promise<{ labels: number; hidden: boolean }> {
    const wanted = [...new Set(raws.map((r) => String(r).trim()).filter(Boolean))]
    if (!wanted.length) return { labels: 0, hidden }

    const result = await MlsSubdivisionGroupModel.updateMany(
      { raw: { $in: wanted }, hidden: { $ne: hidden } },
      { $set: { hidden, updatedBy } }
    )

    if (result.modifiedCount) {
      await this.refreshSnapshot(
        updatedBy,
        hidden ? 'admin bulk hide' : 'admin bulk unhide'
      )
    }
    return { labels: result.modifiedCount ?? 0, hidden }
  }

  /** Bulk delete labels (labels-view multi-select). */
  async bulkDeleteGroups(
    ids: string[],
    updatedBy?: string
  ): Promise<{ deleted: number }> {
    const valid = ids.filter((id) => /^[a-f\d]{24}$/i.test(String(id)))
    if (!valid.length) return { deleted: 0 }

    const result = await MlsSubdivisionGroupModel.deleteMany({
      _id: { $in: valid },
    })
    if (result.deletedCount) {
      await this.refreshSnapshot(updatedBy, 'admin bulk delete')
    }
    return { deleted: result.deletedCount ?? 0 }
  }

  /**
   * City options for admin multi-select (search area + cities already on groups).
   */
  async listCityOptions(): Promise<string[]> {
    const geo = await this.loadSearchAreaGeo()
    let fromArea: string[] = []
    try {
      fromArea = await this.fetchSearchAreaCities(geo)
    } catch (err) {
      this.logger.warn({ err }, 'listCityOptions: search-area city fetch failed')
      fromArea = geo.selectedCities
    }
    const fromGroups = (await MlsSubdivisionGroupModel.distinct(
      'cities'
    )) as string[]
    return [
      ...new Set(
        [...fromArea, ...fromGroups]
          .map((c) => String(c || '').trim())
          .filter(Boolean)
      ),
    ].sort((a, b) => a.localeCompare(b))
  }

  /**
   * Raw MLS address.neighborhood spellings for admin multi-select.
   * Typeahead only (min 2 chars); results capped for Autocomplete responsiveness.
   */
  async listRawNameOptions(opts: { q?: string; limit?: number } = {}): Promise<{
    names: string[]
  }> {
    const limit = Math.min(Math.max(opts.limit ?? 80, 1), 200)
    const q = opts.q?.trim() || ''
    if (q.length < 2) {
      return { names: [] }
    }
    const re = new RegExp(
      q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    )
    const docs = await MlsSubdivisionGroupModel.find({ raw: re })
      .select({ raw: 1 })
      .limit(300)
      .lean()
    const names = new Set<string>()
    for (const d of docs) {
      for (const r of d.raw || []) {
        const name = String(r || '').trim()
        if (name && re.test(name)) names.add(name)
        if (names.size >= limit) break
      }
      if (names.size >= limit) break
    }
    return {
      names: [...names].sort((a, b) => a.localeCompare(b)),
    }
  }

  /**
   * Picker source of truth: curated visible groups for one or more cities.
   * This is what the Subdivision / Community filter must show.
   */
  async listPickerGroups(cities: string[]): Promise<{
    groups: Array<{
      label: string
      raw: string[]
      cities: string[]
      activeCount: number
      confidence: MlsSubdivisionConfidence
    }>
  }> {
    const cityList = [
      ...new Set(cities.map((c) => c.trim()).filter(Boolean)),
    ]
    if (!cityList.length) {
      return { groups: [] }
    }

    // Case-insensitive match against stored city names on the cities[] array
    const cityOr = cityList.map((c) => ({
      cities: new RegExp(
        `^${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        'i'
      ),
    }))

    const docs = await MlsSubdivisionGroupModel.find({
      hidden: false,
      $or: cityOr,
    })
      .sort({ activeCount: -1, label: 1 })
      .lean()

    return {
      groups: docs.map((d) => ({
        label: d.label,
        raw: d.raw,
        cities: d.cities ?? [],
        activeCount: d.activeCount ?? 0,
        confidence: d.confidence as MlsSubdivisionConfidence,
      })),
    }
  }

  private normalizeRawList(raw: string[]): string[] {
    return [...new Set(raw.map((r) => String(r).trim()).filter(Boolean))]
  }

  private normalizeCityList(cities: string[]): string[] {
    return [
      ...new Set(cities.map((c) => String(c).trim()).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b))
  }

  private async refreshSnapshot(updatedBy?: string, note = 'admin edit') {
    const map = await this.buildMapFromDocuments()
    map.source = `${map.source} (${note})`
    await this.saveCurationMap(map, updatedBy)
  }

  private normalizeRawRules(
    rules: Array<{ op?: string; value?: string }> | undefined
  ): Array<{ op: 'contains'; value: string }> {
    return (rules ?? [])
      .map((r) => ({
        op: 'contains' as const,
        value: String(r?.value ?? '').trim(),
      }))
      .filter((r) => r.value.length > 0)
  }

  /**
   * Preview MLS neighborhood names matching all "contains" rules in the given cities.
   */
  async previewRawRules(input: {
    cities: string[]
    rawRules: Array<{ op?: string; value?: string }>
    limit?: number
  }): Promise<{ names: string[]; total: number; activeCount: number }> {
    const cities = this.normalizeCityList(input.cities || [])
    const rules = this.normalizeRawRules(input.rawRules)
    if (!cities.length) throw new Error('At least one city is required')
    if (!rules.length) throw new Error('At least one rule is required')

    const limit = Math.min(Math.max(input.limit ?? 50, 1), 200)
    const geo = await this.loadSearchAreaGeo()
    const counts: Record<string, number> = {}

    for (const city of cities) {
      const aggs = await this.fetchNeighborhoodsForScope(geo, city)
      for (const [name, count] of Object.entries(aggs)) {
        if (!this.rawNameMatchesRules(name, rules)) continue
        counts[name] = (counts[name] || 0) + count
      }
      await this.sleep(100)
    }

    const names = Object.keys(counts).sort((a, b) => a.localeCompare(b))
    const activeCount = names.reduce((sum, n) => sum + (counts[n] || 0), 0)
    return {
      names: names.slice(0, limit),
      total: names.length,
      activeCount,
    }
  }

  private rawNameMatchesRules(
    name: string,
    rules: Array<{ op: 'contains'; value: string }>
  ): boolean {
    const lower = name.toLowerCase()
    return rules.every((r) => {
      if (r.op === 'contains') return lower.includes(r.value.toLowerCase())
      return false
    })
  }

  /** Manually create a curated chip (admin). */
  async createGroup(
    input: {
      label: string
      raw?: string[]
      cities?: string[]
      hidden?: boolean
      confidence?: MlsSubdivisionConfidence
      activeCount?: number
      /** Optional parent club — set when creating from a club page. */
      clubId?: string | null
      definitionType?: 'map' | 'rules'
      rawRules?: Array<{ op?: string; value?: string }>
      boundary?: [number, number][][] | null
      excludeBoundary?: [number, number][][] | null
    },
    updatedBy?: string
  ) {
    const label = String(input.label || '').trim()
    const definitionType = input.definitionType
    const raw = this.normalizeRawList(input.raw || [])
    const rawRules = this.normalizeRawRules(input.rawRules)
    if (!label) throw new Error('label is required')

    const cities = this.normalizeCityList(input.cities || [])

    if (definitionType === 'map') {
      if (!input.boundary?.length) {
        throw new Error('Draw a map boundary for map-based subdivisions')
      }
      if (!cities.length) {
        throw new Error('Select at least one city')
      }
    } else if (definitionType === 'rules') {
      if (!rawRules.length) {
        throw new Error('Add at least one MLS contains rule')
      }
      if (!cities.length) {
        throw new Error('Select at least one city for rule scoping')
      }
    } else if (!raw.length) {
      throw new Error('raw must include at least one MLS spelling')
    }

    // Use the activeCount the caller supplies (from the preview step in the UI).
    // We deliberately do NOT call previewRawRules here — that hits the Repliers
    // API and would make every create request dependent on an external call that
    // can take many seconds (or time out entirely). The count is updated on the
    // next rebuild anyway.
    const activeCount = Math.max(0, Number(input.activeCount) || 0)

    const doc = await MlsSubdivisionGroupModel.create({
      label,
      raw: definitionType === 'rules' || definitionType === 'map' ? [] : raw,
      definitionType: definitionType || undefined,
      rawRules: definitionType === 'rules' ? rawRules : [],
      cities,
      clubId:
        input.clubId && mongoose.isValidObjectId(input.clubId)
          ? new mongoose.Types.ObjectId(input.clubId)
          : undefined,
      hidden: Boolean(input.hidden),
      confidence: definitionType ? 'manual' : input.confidence || 'manual',
      activeCount,
      updatedBy,
    })

    if (definitionType === 'map' && input.boundary?.length) {
      const slug = this.slugifyLabel(label)
      await SubdivisionContentModel.findOneAndUpdate(
        { slug },
        {
          $set: {
            slug,
            label,
            cities,
            boundary: input.boundary,
            excludeBoundary: input.excludeBoundary ?? null,
            clubId:
              input.clubId && mongoose.isValidObjectId(input.clubId)
                ? new mongoose.Types.ObjectId(input.clubId)
                : undefined,
            status: 'draft',
            updatedBy,
          },
        },
        { upsert: true, new: true }
      )
    }

    await this.refreshSnapshot(updatedBy, 'admin create')
    return {
      id: String(doc._id),
      label: doc.label,
      raw: doc.raw,
      definitionType: doc.definitionType ?? null,
      rawRules: doc.rawRules ?? [],
      cities: doc.cities ?? [],
      clubId: doc.clubId ? String(doc.clubId) : null,
      confidence: doc.confidence as MlsSubdivisionConfidence,
      hidden: Boolean(doc.hidden),
      activeCount: doc.activeCount ?? 0,
    }
  }

  /** Patch one group (admin customization). */
  async updateGroup(
    id: string,
    patch: {
      label?: string
      raw?: string[]
      cities?: string[]
      hidden?: boolean
      confidence?: MlsSubdivisionConfidence
      /** Assign/unassign the parent club (null detaches). */
      clubId?: string | null
    },
    updatedBy?: string
  ) {
    const update: Record<string, unknown> = { updatedBy }
    if (typeof patch.label === 'string' && patch.label.trim()) {
      update.label = patch.label.trim()
    }
    if (Array.isArray(patch.raw) && patch.raw.length) {
      update.raw = this.normalizeRawList(patch.raw)
    }
    if (Array.isArray(patch.cities)) {
      update.cities = this.normalizeCityList(patch.cities)
    }
    if (typeof patch.hidden === 'boolean') update.hidden = patch.hidden
    if (patch.confidence) update.confidence = patch.confidence

    const doc = await MlsSubdivisionGroupModel.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true }
    ).lean()
    if (!doc) return null

    // Club assignment is handled by the shared helper so the content doc's
    // clubId stays in sync (nested URL gate + club-page subdivision links).
    let clubId: string | null = doc.clubId ? String(doc.clubId) : null
    if (patch.clubId !== undefined) {
      clubId = await this.assignClub(id, patch.clubId, updatedBy)
    }

    await this.refreshSnapshot(updatedBy, 'admin edit')
    return {
      id: String(doc._id),
      label: doc.label,
      raw: doc.raw,
      cities: doc.cities ?? [],
      clubId,
      confidence: doc.confidence as MlsSubdivisionConfidence,
      hidden: Boolean(doc.hidden),
      activeCount: doc.activeCount ?? 0,
    }
  }

  // ── Subdivision page content (rich /{city}/{slug} pages) ─────────────────

  /** Mirrors frontend displayNameToSlug (templateEngine). */
  private slugifyLabel(label: string): string {
    return label
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
  }

  private serializeContent(doc: any) {
    if (!doc) return null
    return {
      id: String(doc._id),
      slug: doc.slug,
      label: doc.label,
      clubId: doc.clubId ? String(doc.clubId) : null,
      cities: doc.cities ?? [],
      description: doc.description ?? '',
      imageUrl: doc.imageUrl ?? '',
      guideTitle: doc.guideTitle ?? '',
      guideContent: doc.guideContent ?? '',
      amenities: doc.amenities ?? [],
      boundary: (doc.boundary as [number, number][][]) ?? null,
      excludeBoundary: (doc.excludeBoundary as [number, number][][]) ?? null,
      featured: Boolean(doc.featured),
      status: (doc.status === 'published' ? 'published' : 'draft') as
        | 'draft'
        | 'published',
      orderIndex: doc.orderIndex ?? 0,
      metaTitle: doc.metaTitle ?? '',
      metaDescription: doc.metaDescription ?? '',
    }
  }

  /**
   * Admin editor payload: the curation group + its content doc (if any) +
   * the slug the public page would resolve.
   */
  async getGroupContent(groupId: string) {
    const group = await MlsSubdivisionGroupModel.findById(groupId).lean()
    if (!group) return null
    const content = await SubdivisionContentModel.findOne({
      label: new RegExp(
        `^${String(group.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        'i'
      ),
    }).lean()
    return {
      group: {
        id: String(group._id),
        label: group.label,
        raw: group.raw,
        definitionType: (group as { definitionType?: string }).definitionType ?? null,
        rawRules: ((group as { rawRules?: Array<{ op?: string; value?: string }> }).rawRules ??
          []) as Array<{ op: 'contains'; value: string }>,
        clubId: group.clubId ? String(group.clubId) : null,
        cities: group.cities ?? [],
        confidence: group.confidence as MlsSubdivisionConfidence,
        hidden: Boolean(group.hidden),
        activeCount: group.activeCount ?? 0,
      },
      content: this.serializeContent(content),
      slug: content?.slug ?? this.slugifyLabel(group.label),
    }
  }

  /**
   * Create/update the content doc for a group. Also syncs the group's label
   * and cities when the admin edits them here, so the picker chip, the
   * page, and the curation tables stay consistent. Keyed by slug so content
   * survives curation rebuilds.
   */
  async upsertGroupContent(
    groupId: string,
    input: {
      label: string
      slug: string
      clubId?: string | null
      cities: string[]
      description?: string
      imageUrl?: string
      guideTitle?: string
      guideContent?: string
      amenities?: string[]
      boundary?: [number, number][][] | null
      excludeBoundary?: [number, number][][] | null
      featured?: boolean
      status?: 'draft' | 'published'
      orderIndex?: number
      metaTitle?: string
      metaDescription?: string
    },
    updatedBy?: string
  ) {
    const group = await MlsSubdivisionGroupModel.findById(groupId)
    if (!group) return null

    const label = String(input.label || '').trim() || group.label
    const slug =
      String(input.slug || '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '') || this.slugifyLabel(label)
    const cities = this.normalizeCityList(input.cities || [])
    const clubId = input.clubId === null ? undefined : input.clubId

    // Sync the group itself (picker chip + parent club) when they changed.
    const groupChanged =
      group.label !== label ||
      String(group.clubId ?? '') !== String(clubId ?? '') ||
      JSON.stringify(group.cities ?? []) !== JSON.stringify(cities)
    if (groupChanged) {
      group.label = label
      group.cities = cities
      if (input.clubId !== undefined) {
        group.clubId = clubId ? new mongoose.Types.ObjectId(clubId) : undefined
      }
      if (updatedBy) group.updatedBy = updatedBy
      await group.save()
    }

    // Match by slug first, then by (old) label so renames reuse the doc.
    const existing =
      (await SubdivisionContentModel.findOne({ slug })) ||
      (await SubdivisionContentModel.findOne({
        label: new RegExp(
          `^${String(group.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
          'i'
        ),
      }))

    const fields: Record<string, unknown> = {
      slug,
      label,
      cities,
      description: input.description ?? '',
      imageUrl: input.imageUrl ?? '',
      guideTitle: input.guideTitle ?? '',
      guideContent: input.guideContent ?? '',
      amenities: Array.isArray(input.amenities)
        ? input.amenities.map((a) => String(a).trim()).filter(Boolean)
        : [],
      featured: Boolean(input.featured),
      status: input.status === 'published' ? 'published' : 'draft',
      orderIndex: Number(input.orderIndex) || 0,
      metaTitle: input.metaTitle ?? '',
      metaDescription: input.metaDescription ?? '',
      updatedBy,
    }
    if (input.clubId !== undefined) {
      fields.clubId = clubId ? new mongoose.Types.ObjectId(clubId) : null
    }
    if (input.boundary !== undefined) fields.boundary = input.boundary ?? null
    if (input.excludeBoundary !== undefined) {
      fields.excludeBoundary = input.excludeBoundary ?? null
    }

    const doc = existing
      ? await SubdivisionContentModel.findByIdAndUpdate(
          existing._id,
          { $set: fields },
          { new: true }
        ).lean()
      : await SubdivisionContentModel.create(fields)

    if (groupChanged) {
      await this.refreshSnapshot(updatedBy, 'admin subdivision content')
    }

    return {
      group: {
        id: String(group._id),
        label: group.label,
        raw: group.raw,
        clubId: group.clubId ? String(group.clubId) : null,
        cities: group.cities ?? [],
        confidence: group.confidence as MlsSubdivisionConfidence,
        hidden: Boolean(group.hidden),
        activeCount: group.activeCount ?? 0,
      },
      content: this.serializeContent(doc),
      slug,
    }
  }

  /**
   * Public resolution for the nested /{city}/{club}/{subdivision} page:
   * - content: the published content doc (null → the page falls back to the
   *   enhanced default layout)
   * - group: the curation group behind this slug — its raw[] spellings are
   *   the MLS neighborhood values the listings/stats queries must filter by,
   *   so a curated multi-spelling label counts every variant (same guarantee
   *   as the search-page picker).
   *
   * When `clubId` is supplied the document must belong to that club, which
   * is what makes the nested URL authoritative — a subdivision cannot be
   * reached under a club it is not assigned to.
   */
  async getPublicContentBySlug(
    slug: string,
    clubId?: string | null,
  ): Promise<{
    content: ReturnType<MlsSubdivisionCurationService['serializeContent']>
    group: {
      label: string
      raw: string[]
      clubId: string | null
      cities: string[]
      activeCount: number
    } | null
  }> {
    const clean = String(slug || '').toLowerCase().trim()
    if (!clean) return { content: null, group: null }

    const contentDoc = await SubdivisionContentModel.findOne({
      slug: clean,
    }).lean()

    // Nested route: the subdivision must belong to the club in the URL.
    // A content doc assigned to another club means the URL is wrong.
    if (clubId) {
      const docClubId = String((contentDoc as any)?.clubId ?? '')
      if (docClubId && docClubId !== String(clubId)) {
        return { content: null, group: null }
      }
    }

    const content = this.serializeContent(contentDoc)
    const groupDoc = await this.findGroupForSlug(clean, content?.label)

    return {
      content: content?.status === 'published' ? content : null,
      group: groupDoc
        ? {
            label: groupDoc.label,
            raw: groupDoc.raw,
            clubId: (groupDoc as any).clubId ? String((groupDoc as any).clubId) : null,
            cities: groupDoc.cities ?? [],
            activeCount: groupDoc.activeCount ?? 0,
          }
        : null,
    }
  }

  /**
   * Resolve the curation group behind a subdivision slug. Prefers the content
   * document's label, falls back to the slug's display-name form (hyphens
   * tolerated as spaces either way).
   */
  private async findGroupForSlug(slug: string, label?: string | null) {
    const labelSource = label || slug.replace(/-/g, ' ')
    const labelRe = new RegExp(
      `^${String(labelSource)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/ /g, '[- ]')}$`,
      'i'
    )
    return MlsSubdivisionGroupModel.findOne({ label: labelRe }).lean()
  }

  /**
   * Published subdivisions assigned to a club, for the club page's
   * "Subdivisions in {club}" section.
   *
   * Applies the parent-page content gate: published AND at least one rich
   * field filled in. Falls back to every published subdivision when nothing
   * has been authored yet, so the section is not silently empty.
   */
  async listByClub(clubId: string): Promise<
    Array<{
      id: string
      slug: string
      label: string
      description: string
      imageUrl: string
      amenities: string[]
      activeCount: number
      orderIndex: number
    }>
  > {
    const base = { clubId: new mongoose.Types.ObjectId(clubId), status: 'published' as const }
    const project =
      'slug label description imageUrl amenities orderIndex'

    const rich = await SubdivisionContentModel.find({
      ...base,
      $or: [
        { description: { $exists: true, $nin: ['', null] } },
        { guideContent: { $exists: true, $nin: ['', null] } },
        { imageUrl: { $exists: true, $nin: ['', null] } },
      ],
    })
      .select(project)
      .sort({ orderIndex: 1, label: 1 })
      .lean()

    const docs = rich.length
      ? rich
      : await SubdivisionContentModel.find(base)
          .select(project)
          .sort({ orderIndex: 1, label: 1 })
          .lean()

    return docs.map((doc) => ({
      id: String(doc._id),
      slug: doc.slug,
      label: doc.label,
      description: doc.description ?? '',
      imageUrl: doc.imageUrl ?? '',
      amenities: doc.amenities ?? [],
      activeCount: 0,
      orderIndex: doc.orderIndex ?? 0,
    }))
  }

  /**
   * Full rebuild: pull every address.neighborhood in the admin search area,
   * cluster (+ optional OpenAI), write Mongo groups + AdminSetting snapshot.
   */
  async rebuild(options: RebuildOptions = {}): Promise<MlsSubdivisionCurationMap> {
    const llm = options.llm !== false
    const llmLimit = options.llmLimit ?? 300
    const geo = await this.loadSearchAreaGeo()

    this.logger.info(
      {
        counties: geo.selectedCounties,
        cities: geo.selectedCities.length,
        hasPolygon: Boolean(geo.includePolygon?.length),
      },
      'MLS subdivision curation: fetching search-area aggregates'
    )

    const { counts: aggregates, citiesByName } =
      await this.fetchRawNeighborhoodAggregates(geo)
    const allNames = Object.keys(aggregates)
    const hidden = [
      ...new Set(
        allNames.filter(
          (n) => isMlsZoneCodeSubdivision(n) || isJunkSubdivisionName(n)
        )
      ),
    ].sort((a, b) => a.localeCompare(b))

    const citiesForRaws = (raws: string[]): string[] => {
      const set = new Set<string>()
      for (const r of raws) {
        for (const c of citiesByName[r] || []) set.add(c)
      }
      return [...set].sort((a, b) => a.localeCompare(b))
    }

    const usable = allNames.filter((n) => !isJunkSubdivisionName(n))
    let groups = groupSubdivisionNames(usable).map((g) => ({
      label: g.label,
      raw: g.raw,
      confidence: 'rule' as MlsSubdivisionConfidence,
      activeCount: g.raw.reduce((sum, r) => sum + (aggregates[r] || 0), 0),
      cities: citiesForRaws(g.raw),
    }))

    let llmLabeled = 0
    let model: string | null = null
    if (llm) {
      const refined = await this.refineLabelsWithLlm(groups, llmLimit)
      groups = refined.groups.map((g) => ({
        ...g,
        cities: g.cities?.length ? g.cities : citiesForRaws(g.raw),
      }))
      hidden.push(...refined.hiddenExtra)
      llmLabeled = groups.filter((g) => g.confidence === 'llm').length
      model = refined.model
    }

    const hiddenSet = new Set(hidden)
    const visibleGroups = groups.filter(
      (g) => !g.raw.every((r) => hiddenSet.has(r))
    )

    // Persist per-group docs (hidden names as hidden:true single-raw docs)
    await MlsSubdivisionGroupModel.deleteMany({})
    const docs: Array<{
      label: string
      raw: string[]
      cities: string[]
      confidence: MlsSubdivisionConfidence
      hidden: boolean
      activeCount: number
      updatedBy?: string
    }> = [
      ...visibleGroups.map((g) => ({
        label: g.label,
        raw: g.raw,
        cities: g.cities,
        confidence: g.confidence,
        hidden: false,
        activeCount: g.activeCount,
        updatedBy: options.updatedBy,
      })),
      ...[...hiddenSet].map((name) => ({
        label: name,
        raw: [name],
        cities: citiesByName[name] || [],
        confidence: 'rule' as MlsSubdivisionConfidence,
        hidden: true,
        activeCount: aggregates[name] || 0,
        updatedBy: options.updatedBy,
      })),
    ]
    if (docs.length) {
      await MlsSubdivisionGroupModel.insertMany(docs, { ordered: false })
    }

    // Snapshot includes every visible group (picker reads Mongo by city;
    // AdminSetting keeps a compact multi-raw + renamed subset for overlay tools).
    const curatedGroups: MlsSubdivisionCuratedGroup[] = visibleGroups
      .filter((g) => g.raw.length > 1 || !g.raw.includes(g.label))
      .map((g) => ({
        label: g.label,
        raw: g.raw,
        cities: g.cities,
        confidence: g.confidence,
        activeCount: g.activeCount,
      }))
      .sort((a, b) => a.label.localeCompare(b.label))

    const map: MlsSubdivisionCurationMap = {
      version: 1,
      curatedAt: new Date().toISOString(),
      source: 'admin search_area + Repliers address.neighborhood aggregates',
      note:
        'Stored in Mongo mls_subdivision_groups (with cities[]). Picker uses GET /public-settings/mls-subdivision-curation/groups?cities=…',
      stats: {
        sourceCommunities: allNames.length,
        hidden: hiddenSet.size,
        curatedGroups: visibleGroups.length,
        multiRawGroups: curatedGroups.filter((g) => g.raw.length > 1).length,
        llmLabeled,
        model,
        selectedCounties: geo.selectedCounties,
        selectedCities: geo.selectedCities,
      },
      hidden: [...hiddenSet].sort((a, b) => a.localeCompare(b)),
      groups: curatedGroups,
    }

    await this.saveCurationMap(map, options.updatedBy)
    this.logger.info({ stats: map.stats }, 'MLS subdivision curation rebuilt')
    return map
  }

  private async buildMapFromDocuments(): Promise<MlsSubdivisionCurationMap> {
    const docs = await MlsSubdivisionGroupModel.find().lean()
    const hidden = docs
      .filter((d) => d.hidden)
      .flatMap((d) => d.raw)
      .sort((a, b) => a.localeCompare(b))
    const visible = docs.filter((d) => !d.hidden)
    const groups = visible
      .filter((d) => d.raw.length > 1 || !d.raw.includes(d.label))
      .map((d) => ({
        label: d.label,
        raw: d.raw,
        cities: d.cities ?? [],
        confidence: d.confidence as MlsSubdivisionConfidence,
        activeCount: d.activeCount ?? 0,
      }))
      .sort((a, b) => a.label.localeCompare(b.label))

    return {
      version: 1,
      curatedAt: new Date().toISOString(),
      source: 'mls_subdivision_groups collection',
      stats: {
        sourceCommunities: docs.length,
        hidden: hidden.length,
        curatedGroups: visible.length,
        multiRawGroups: groups.filter((g) => g.raw.length > 1).length,
      },
      hidden,
      groups,
    }
  }

  private async loadSearchAreaGeo(): Promise<SearchAreaGeo> {
    try {
      const record = await AdminSettingModel.findOne({
        key: SEARCH_AREA_KEY,
      }).lean()
      const value = record?.value as Partial<SearchAreaGeo> | undefined
      return {
        bounds: value?.bounds ?? DEFAULT_SEARCH_AREA_BOUNDS,
        selectedCounties: Array.isArray(value?.selectedCounties)
          ? value!.selectedCounties!
          : [],
        selectedCities: Array.isArray(value?.selectedCities)
          ? value!.selectedCities!
          : [],
        includePolygon: value?.includePolygon ?? null,
      }
    } catch {
      return {
        bounds: DEFAULT_SEARCH_AREA_BOUNDS,
        selectedCounties: [],
        selectedCities: [],
        includePolygon: null,
      }
    }
  }

  private repliersHeaders(): Record<string, string> {
    return {
      ...repliersHeaders(),
      'Content-Type': 'application/json',
    }
  }

  /** Apply search-area counties / polygon / bounds to a params object. */
  private applySearchAreaParams(params: URLSearchParams, geo: SearchAreaGeo) {
    for (const county of geo.selectedCounties) {
      params.append('area', county)
    }
    if (geo.includePolygon?.length) {
      params.append('map', JSON.stringify([closeRing(geo.includePolygon[0])]))
    } else if (!geo.selectedCounties.length && !geo.selectedCities.length) {
      params.append('map', boundsToMapParam(geo.bounds))
    }
  }

  /**
   * Cities inside the admin search area (Repliers city aggregate).
   * Used to fan out neighborhood aggregates past the ~1000-bucket cap.
   */
  private async fetchSearchAreaCities(geo: SearchAreaGeo): Promise<string[]> {
    if (geo.selectedCities.length) {
      return [...new Set(geo.selectedCities.map((c) => c.trim()).filter(Boolean))]
    }
    const params = new URLSearchParams({
      aggregates: 'address.city',
      listings: 'false',
      status: 'A',
    })
    this.applySearchAreaParams(params, geo)
    const url = `${this.config.repliers.base_url}/listings?${params.toString()}`
    const res = await fetch(url, { headers: this.repliersHeaders() })
    if (!res.ok) {
      throw new Error(`Repliers city aggregate failed: ${res.status}`)
    }
    const json = (await res.json()) as {
      aggregates?: { address?: { city?: Record<string, number> } }
    }
    return Object.keys(json.aggregates?.address?.city ?? {})
      .map((c) => c.trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
  }

  private async sleep(ms: number) {
    await new Promise((r) => setTimeout(r, ms))
  }

  private async fetchNeighborhoodsForScope(
    geo: SearchAreaGeo,
    city?: string,
    attempt = 0
  ): Promise<Record<string, number>> {
    const params = new URLSearchParams({
      aggregates: 'address.neighborhood',
      listings: 'false',
      status: 'A',
    })
    this.applySearchAreaParams(params, geo)
    if (city) params.append('city', city)

    const url = `${this.config.repliers.base_url}/listings?${params.toString()}`
    const res = await fetch(url, { headers: this.repliersHeaders() })
    if (res.status === 429 && attempt < 5) {
      const wait = 1000 * (attempt + 1) ** 2
      this.logger.warn({ city, attempt, wait }, 'Repliers 429 — backing off')
      await this.sleep(wait)
      return this.fetchNeighborhoodsForScope(geo, city, attempt + 1)
    }
    if (!res.ok) {
      const text = await res.text()
      throw new Error(
        `Repliers neighborhood aggregate failed (${city || 'area'}): ${res.status} ${text.slice(0, 200)}`
      )
    }
    const json = (await res.json()) as {
      aggregates?: { address?: { neighborhood?: Record<string, number> } }
    }
    const out: Record<string, number> = {}
    for (const [raw, count] of Object.entries(
      json.aggregates?.address?.neighborhood ?? {}
    )) {
      const name = String(raw).trim()
      if (!name) continue
      out[name] = Number(count) || 0
    }
    return out
  }

  /**
   * Every raw address.neighborhood → count + cities in the admin search area.
   * Fans out per city so we are not capped at Repliers' ~1000 aggregate buckets.
   */
  private async fetchRawNeighborhoodAggregates(
    geo: SearchAreaGeo
  ): Promise<{
    counts: Record<string, number>
    citiesByName: Record<string, string[]>
  }> {
    const cities = await this.fetchSearchAreaCities(geo)
    this.logger.info(
      { cityCount: cities.length },
      'Fan-out neighborhood aggregates by city'
    )

    const counts: Record<string, number> = {}
    const citiesByName: Record<string, Set<string>> = {}
    // Keep concurrency low — Repliers rate-limits aggressive aggregate fan-out.
    const concurrency = 2
    let next = 0
    const worker = async () => {
      while (next < cities.length) {
        const index = next++
        const city = cities[index]
        try {
          const aggs = await this.fetchNeighborhoodsForScope(geo, city)
          for (const [name, count] of Object.entries(aggs)) {
            counts[name] = (counts[name] || 0) + count
            if (!citiesByName[name]) citiesByName[name] = new Set()
            citiesByName[name].add(city)
          }
        } catch (err) {
          this.logger.warn({ err, city }, 'City neighborhood aggregate failed')
        }
        await this.sleep(200)
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(concurrency, Math.max(cities.length, 1)) }, () =>
        worker()
      )
    )

    // If the search area has no cities yet, fall back to one area-wide call.
    if (!cities.length) {
      const aggs = await this.fetchNeighborhoodsForScope(geo)
      return { counts: aggs, citiesByName: {} }
    }

    const citiesOut: Record<string, string[]> = {}
    for (const [name, set] of Object.entries(citiesByName)) {
      citiesOut[name] = [...set].sort((a, b) => a.localeCompare(b))
    }
    return { counts, citiesByName: citiesOut }
  }

  private async refineLabelsWithLlm<
    T extends {
      label: string
      raw: string[]
      confidence: MlsSubdivisionConfidence
      activeCount: number
      cities?: string[]
    },
  >(
    groups: T[],
    llmLimit: number
  ): Promise<{
    groups: T[]
    hiddenExtra: string[]
    model: string | null
  }> {
    const key = process.env.OPENAI_API_KEY || ''
    if (!key) {
      this.logger.warn('OPENAI_API_KEY missing — skipping LLM label pass')
      return { groups, hiddenExtra: [], model: null }
    }
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini'
    const chunkSize = 20

    const candidates = [...groups]
      .filter(
        (g) =>
          g.raw.length >= 2 ||
          looksTruncatedSubdivision(g.label) ||
          g.raw.some((r) => looksTruncatedSubdivision(r))
      )
      .sort((a, b) => b.raw.length - a.raw.length || b.activeCount - a.activeCount)
      .slice(0, Math.max(0, llmLimit))

    if (!candidates.length) {
      return { groups, hiddenExtra: [], model }
    }

    const byId = new Map<number, { label?: string; hide?: boolean }>()
    const chunks = Math.ceil(candidates.length / chunkSize)
    this.logger.info(
      { count: candidates.length, chunks, model },
      'OpenAI subdivision label refine'
    )

    for (let c = 0; c < chunks; c++) {
      const start = c * chunkSize
      const chunk = candidates.slice(start, start + chunkSize)
      const payload = {
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `You curate Florida MLS subdivision/community names for a home-search picker.
Rules:
- Never invent a name that is not derived from the given raw MLS strings.
- When raw values are Sec/Ph/Unit/Plat/Sub variants of one community, the label MUST be the shared parent WITHOUT the section/phase/plat qualifier (e.g. "Pheasant Walk" not "Pheasant Walk Sec 2"; "Boca Isles South" not "…Ph 5a"). Prefer a raw form that is already the parent; otherwise strip the qualifier from a complete raw spelling.
- Keep distinct Sector N values apart (Sector 4 ≠ Sector 5). Do not label a multi-sector dump as one sector.
- For spelling/truncation-only clusters (no section fold), prefer the longest complete community name among raw values.
- Keep distinct leading building numbers separate (1010 Brickell ≠ 1060 Brickell).
- Drop appraisal zone codes (Palm Beach 4750;4760;…) — return hide:true.
- Return JSON: { "items": [ { "id": number, "label": string, "hide": boolean } ] }`,
          },
          {
            role: 'user',
            content: JSON.stringify({
              items: chunk.map((g, i) => ({
                id: start + i,
                raw: g.raw,
                ruleLabel: g.label,
              })),
            }),
          },
        ],
      }

      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const text = await res.text()
        throw new Error(`OpenAI ${res.status}: ${text.slice(0, 400)}`)
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>
      }
      try {
        const parsed = JSON.parse(
          data.choices?.[0]?.message?.content || '{}'
        ) as { items?: Array<{ id: number; label?: string; hide?: boolean }> }
        for (const item of parsed.items || []) {
          byId.set(Number(item.id), item)
        }
      } catch {
        this.logger.warn({ chunk: c }, 'OpenAI chunk returned non-JSON')
      }
    }

    const hiddenExtra: string[] = []
    const out: Array<T | null> = groups.map((g) => {
      const idx = candidates.indexOf(g)
      if (idx < 0) return g
      const item = byId.get(idx)
      if (!item) return g
      if (item.hide) {
        hiddenExtra.push(...g.raw)
        return null
      }
      const label = String(item.label || g.label).trim() || g.label
      const rawBlob = g.raw.join(' | ').toLowerCase()
      const labelWords = label
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2)
      const ok =
        labelWords.length === 0 ||
        labelWords.filter((w) => rawBlob.includes(w)).length >=
          Math.ceil(labelWords.length * 0.6)
      return {
        ...g,
        label: ok ? label : g.label,
        confidence: (ok ? 'llm' : 'rule') as MlsSubdivisionConfidence,
      }
    })

    return {
      groups: out.filter(Boolean) as T[],
      hiddenExtra,
      model,
    }
  }
}
