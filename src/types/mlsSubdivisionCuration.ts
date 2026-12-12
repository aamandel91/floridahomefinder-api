/**
 * Curated MLS subdivision / community map.
 * Same shape the frontend picker expects (applyCuratedSubdivisionMap).
 */

export const MLS_SUBDIVISION_CURATION_KEY = 'mls_subdivision_curation'

export type MlsSubdivisionConfidence = 'rule' | 'llm' | 'reviewed' | 'manual'

export interface MlsSubdivisionCuratedGroup {
  label: string
  /** Exact MLS address.neighborhood spellings for Repliers search. */
  raw: string[]
  confidence?: MlsSubdivisionConfidence
  /** Sum of active listing counts across raw spellings (at curation time). */
  activeCount?: number
  /** Cities where any raw spelling appeared (picker city filter). */
  cities?: string[]
}

export interface MlsSubdivisionCurationMap {
  version: number
  curatedAt: string
  source: string
  note?: string
  stats?: {
    sourceCommunities: number
    hidden: number
    curatedGroups: number
    multiRawGroups: number
    llmLabeled?: number
    model?: string | null
    selectedCounties?: string[]
    selectedCities?: string[]
  }
  /** Exact MLS strings hidden from the picker (zone codes, junk). */
  hidden: string[]
  groups: MlsSubdivisionCuratedGroup[]
}

export const EMPTY_MLS_SUBDIVISION_CURATION: MlsSubdivisionCurationMap = {
  version: 1,
  curatedAt: new Date(0).toISOString(),
  source: 'empty',
  note: 'Not curated yet — run POST /admin/mls-subdivision-curation/rebuild',
  hidden: [],
  groups: [],
}
