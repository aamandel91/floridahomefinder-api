import RepliersBase, { ApiRequest, ApiResponse } from './base.js'
import {
  applyExcludedPropertyStyles,
  scrubExcludedPropertyStyles,
} from '../../config/excludedPropertyStyles.js'
import {
  applyExcludedPropertyTypes,
  EXCLUDED_PROPERTY_TYPES,
  scrubExcludedPropertyTypes,
} from '../../config/excludedPropertyTypes.js'
import { rewriteZeroResultRawFilters } from './zeroResultRawFilters.js'
import { dropPrivateAggregates } from '../scrubber/privateAggregates.js'
import { applySeasonalFilter } from './seasonalFilter.js'
import { applyBoardFieldParity, applyClosingDateWindow, applyClosingDate } from './boardFieldParity.js'
import { applyVillaStyle, applyVillaSubtypeFilter } from '../../config/villaSubtype.js'
import { applyHoaFeeFilter } from './hoaFeeFilter.js'
import { HOA_MERGE_WINDOW, mergeHoaResults } from './hoaFeeMerge.js'
import {
  RplListingsLocationsDto,
  RplListingsSearchDto,
  RplListingsSimilarDto,
  RplListingsSingleDto,
  RplNlpDto
} from '../../validate/listings.js'
import {
  RplClass,
  RplListingClass,
  RplMonthFormat,
  RplStatus,
  RplType,
  RplYearFormat,
  RplYesNo
} from '../../types/repliers.js'
export interface RepliersCondominium {
  amenities: string[]
  fees: {
    maintenance: number | null
    [key: string]: unknown
  }
  pets: string | null
  exposure: string | null
  [key: string]: unknown
}
export interface RplListingsSingle extends Record<string, unknown> {
  listDate: string
  rooms: Record<string, unknown>[]
  timestamps: Record<string, string | null>
  condominium: RepliersCondominium | undefined
  taxes: {
    annualAmount: number
    assessmentYear: number
  }
  office: {
    brokerageName: string
  }
  images: string[]
  type: RplType
  nearby: Record<string, unknown>
  photoCount: number
  lot: Record<string, unknown>
  mlsNumber: string
  openHouse: Array<Record<string, unknown>>
  permissions: {
    displayAddressOnInternet: RplYesNo
    displayPublic: RplYesNo
    displayInternetEntireListing: RplYesNo
  }
  soldPrice: string // 0.00
  details: Record<string, unknown>
  class: RplListingClass // ResidentialProperty
  propertyType: string
  style: string
  map: {
    latitude: string
    point: string
    longitude: string
  }
  address: Record<string, unknown>
  resource: string
  updatedOn: string
  daysOnMarket: number
  agents: Array<{
    [key: string]: unknown
    agentId: number
  }>
  coopCompensation: unknown | null
  listPrice: string
  lastStatus: string // New
  status: RplStatus
  boardId: number
  comparables: Partial<RplListingsSingle>[]
  history: Partial<RplListingsSingle>[]
}
export type RplRollingPeriodName =
  | 'grp-30-days'
  | 'grp-90-days'
  | 'grp-365-days'
export interface StatsMoment {
  avg: number
  med: number
}
export interface StatsCount {
  count: number
}
export interface StatsMomentCount extends StatsCount, StatsMoment {}
export interface StatsFull extends StatsMomentCount {
  sum: number
}
export type StatsMomentSum = Omit<StatsFull, 'count'>
export interface RplRollingPeriod {
  [key: string]: StatsMomentCount
}
export interface RplListingsSearchRequest
  extends Omit<RplListingsSearchDto, 'app_state'>,
    ApiRequest {}
export interface RplListingsSearchResponse extends ApiResponse {
  page: number
  numPages: number
  pageSize: number
  count: number
  listings: Array<RplListingsSingle>
  statistics: {
    soldPrice: {
      'grp-30-days': RplRollingPeriod
      'grp-90-days': RplRollingPeriod
      'grp-365-days': RplRollingPeriod
      avg: number
      med: number
      sum: number
      mth: Record<RplMonthFormat, StatsFull>
    }
    daysOnMarket: {
      med: number
      avg: number
      mth: Record<RplMonthFormat, StatsMomentCount>
    }
    tax: {
      med: number
      avg: number
      yr?: Record<RplYearFormat, StatsMomentCount>
    }
    new: {
      count: number
      mth: Record<RplMonthFormat, StatsCount>
    }
  }
}
export interface RplListingsSimilarRequest
  extends RplListingsSimilarDto,
    ApiRequest {}
export interface RplListingsSimilarResponse extends ApiResponse {}
export interface RplListingsSingleRequest
  extends RplListingsSingleDto,
    ApiRequest {}
export interface RplListingsSingleResponse
  extends ApiResponse,
    RplListingsSingle {}
export interface RplListingsLocationsRequest
  extends Omit<RplListingsLocationsDto, 'dropCoordinates'>,
    ApiRequest {}
export interface RplLocation {
  lat: number
  lng: number
}
export type RplLocationCoordinates = Array<Array<[number, number]>> | null
export interface RplNeighborhood {
  name: string
  activeCount: number
  location: RplLocation
  coordinates?: RplLocationCoordinates
}
export interface RplCity {
  name: string
  activeCount: number
  location: RplLocation
  coordinates?: RplLocationCoordinates
  neighborhoods: Array<RplNeighborhood>
}
export interface RplArea {
  name: string
  cities: Array<RplCity>
}
export interface RplLocationClass<Name> {
  name: Name
  areas: Array<RplArea>
}
export interface RplMap {
  latitude: string
  longitude: string
  point: string
}
export interface RplListingsLocationsResponse extends ApiResponse {
  boards: [
    {
      boardId: number
      name: string
      updatedOn: string
      classes: [RplLocationClass<'condo'>, RplLocationClass<'residential'>]
    }
  ]
}
export interface RplListingsHistoryResponse extends ApiResponse {
  streetNumber?: string
  streetName?: string
  city?: string
  zip?: string
  state?: string
  lat?: number
  long?: number
  sqft?: string
  beds?: number
  baths?: number
  style?: string
  propertyType?: string
  history: Partial<RplListingsSingle>[]
}

export interface RplNlpResponse extends ApiResponse {
  request: {
    url?: string
    params?: Record<string, string>
    body: Record<string, unknown>
    summary: string
  }
  nlpId: string
}
export const rplListingClassToRplClassMapper = {
  [RplListingClass.CondoProperty]: RplClass.condo,
  [RplListingClass.ResidentialProperty]: RplClass.residential,
  [RplListingClass.CommercialProperty]: RplClass.commercial
}
export default class RepliersListings extends RepliersBase {
  public async search(params: RplListingsSearchRequest, usePost = false) {
    // Sitewide: never surface Timeshare / Cabana / Co-Ownership inventory.
    const rewritten = rewriteZeroResultRawFilters({ ...(params as any) })
    // Never return MLS-private fields (broker remarks, showing, owner, agent) as aggregates.
    dropPrivateAggregates(rewritten)
    // Seasonal rentals: month fields OR "seasonal" in remarks (body queries).
    applySeasonalFilter(rewritten)
    // Same filter, same homes on both MLS boards (fields differ per board).
    applyBoardFieldParity(rewritten)
    // Sold dates are closing dates on both boards (board 175 soldDate = contract).
    applyClosingDateWindow(rewritten)
    applyExcludedPropertyStyles(rewritten)
    // Single family leaves MLS villas out; Villa takes them in.
    applyVillaSubtypeFilter(rewritten)
    // Sitewide: never surface commercial listings (Andy, 2026-12-16).
    applyExcludedPropertyTypes(rewritten)
    const bodyQueries = (
      rewritten.body as { queries?: Array<Record<string, unknown>> } | undefined
    )?.queries
    // Monthly HOA cap → no-fee search + per-frequency fee union, merged.
    const hoa = applyHoaFeeFilter(rewritten, bodyQueries)
    if (hoa.noFee) {
      return this.searchHoaCap(hoa.params, hoa.queries!, hoa.noFee)
    }
    return this.searchOnce(hoa.params, usePost)
  }

  /** Both halves of a Max HOA search, merged (hoaFeeMerge). */
  private async searchHoaCap(
    feeParams: Record<string, any>,
    feeQueries: Array<Record<string, unknown>>,
    noFee: { params: Record<string, any>; queries?: Array<Record<string, unknown>> },
  ) {
    const page = Math.max(1, Number(feeParams.pageNum) || 1)
    const size = Math.max(1, Number(feeParams.resultsPerPage) || 100)
    const wantsListings = String(feeParams.listings) !== 'false'
    const need = page * size
    const sortBy = feeParams.sortBy

    const withQueries = (p: Record<string, any>, queries?: Array<Record<string, unknown>>) => {
      const { body = {}, ...rest } = p
      const { queries: _old, ...bodyRest } = body as Record<string, unknown>
      return { ...rest, body: queries ? { ...bodyRest, queries } : bodyRest }
    }
    const none = withQueries(noFee.params, noFee.queries)
    const fee = withQueries(feeParams, feeQueries)

    // Rows [from, from + count) of one half, fetched in pages of `per`.
    const rows = async (p: Record<string, any>, from: number, count: number, per: number) => {
      const first = Math.floor(from / per)
      const last = Math.floor((from + count - 1) / per)
      const results = await Promise.all(
        Array.from({ length: last - first + 1 }, (_, i) =>
          this.searchOnce({ ...p, pageNum: first + i + 1, resultsPerPage: per }, true),
        ),
      )
      return {
        response: { ...results[0], listings: results.flatMap((r: any) => r.listings ?? []) },
        base: first * per,
      }
    }

    if (!wantsListings) {
      const [a, b] = await Promise.all([this.searchOnce(none, true), this.searchOnce(fee, true)])
      return mergeHoaResults(a as any, b as any, { page, size, sortBy }) as unknown as RplListingsSearchResponse
    }
    if (need <= HOA_MERGE_WINDOW) {
      // Exact: the first `need` rows of each half hold the first `need` merged.
      const per = Math.min(need, 100)
      const [a, b] = await Promise.all([rows(none, 0, need, per), rows(fee, 0, need, per)])
      return mergeHoaResults(a.response as any, b.response as any, { page, size, sortBy }) as unknown as RplListingsSearchResponse
    }
    // Deep page: start each half at its share of the offset (close, not exact).
    const [ca, cb] = await Promise.all([
      this.searchOnce({ ...none, listings: false }, true),
      this.searchOnce({ ...fee, listings: false }, true),
    ])
    const start = (page - 1) * size
    const total = Math.max(1, (ca.count ?? 0) + (cb.count ?? 0))
    const offA = Math.floor((start * (ca.count ?? 0)) / total)
    const offB = start - offA
    const per = Math.min(size, 100)
    const [a, b] = await Promise.all([rows(none, offA, size, per), rows(fee, offB, size, per)])
    return mergeHoaResults(a.response as any, b.response as any, {
      page,
      size,
      sortBy,
      offsets: [a.base, b.base],
    }) as unknown as RplListingsSearchResponse
  }

  private async searchOnce(scoped: Record<string, any>, usePost = false) {
    if ((scoped.body as { queries?: unknown[] } | undefined)?.queries?.length) {
      usePost = true
    }
    const { body = {}, map, ...query } = scoped
    // When using POST, always move `map` into the POST body.
    // Repliers only computes cluster aggregates (aggregates=map) when the
    // polygon is in the request body — sending it as a query param causes
    // the aggregates field to be absent from the response.
    const postBody = usePost && map !== undefined
      ? { ...body, map }
      : body
    const getQuery = usePost && map !== undefined
      ? query
      : { map, ...query }
    const response = await this.request<RplListingsSearchResponse>(
      usePost ? 'POST' : 'GET',
      '/listings',
      getQuery,
      postBody
    )
    // `style=not:` does not remove those buckets from details.style aggregates.
    scrubExcludedPropertyStyles(response)
    scrubExcludedPropertyTypes(response)
    for (const listing of response?.listings ?? []) {
      applyVillaStyle(listing)
      applyClosingDate(listing)
    }
    return response
  }

  /**
   * Which of these MLS numbers are commercial listings. Returns MLS numbers
   * only, never listing rows: used to delete stored copies made before the
   * no-commercial rule (sold sitemap index).
   */
  public async commercialMlsNumbers(mlsNumbers: string[], boardId: number[]): Promise<Set<string>> {
    if (!mlsNumbers.length) return new Set()
    const response = await this.request<RplListingsSearchResponse>('GET', '/listings', {
      mlsNumber: mlsNumbers,
      boardId,
      propertyType: [...EXCLUDED_PROPERTY_TYPES],
      status: ['A', 'U'],
      fields: 'mlsNumber',
      resultsPerPage: 100,
    })
    return new Set((response.listings ?? []).map((l) => l.mlsNumber))
  }
  public similar(params: RplListingsSimilarRequest) {
    const { propertyId, ...otherParams } = params
    return this.request<RplListingsSimilarResponse>(
      'GET',
      `/listings/${propertyId}/similar`,
      otherParams
    )
  }
  /** Repliers /locations/autocomplete (used for county-record addresses). */
  public locationsAutocomplete(params: Record<string, unknown>) {
    return this.request<{ locations?: unknown[] }>(
      'GET',
      '/locations/autocomplete',
      params
    )
  }
  /** Repliers /locations (public-record parcels and their assessor data). */
  public searchLocations(params: Record<string, unknown>) {
    return this.request<{ locations?: unknown[] }>('GET', '/locations', params)
  }
  public locations(params: RplListingsLocationsRequest) {
    return this.request<RplListingsLocationsResponse>(
      'GET',
      `/listings/locations`,
      params
    )
  }
  public single(params: RplListingsSingleDto) {
    const { mlsNumber, ...otherParams } = params
    return this.request<RplListingsSingleResponse>(
      'GET',
      `/listings/${mlsNumber}`,
      otherParams
    )
  }

  public history(params: {
    streetNumber: string
    streetName: string
    city?: string
    zip?: string
    unitNumber?: string
    streetSuffix?: string
    streetDirection?: string
    mlsNumber?: string
    boardId?: number
  }) {
    return this.request<RplListingsHistoryResponse>('GET', '/listings/history', params)
  }

  public places(params: { lat: string; long: string }) {
    return this.request<Record<string, unknown>>('GET', '/places', params)
  }

  // Maybe extract to a separate service?
  public nlp(params: RplNlpDto) {
    return this.request<RplNlpResponse>(
      'POST',
      `/nlp`,
      {},
      {
        ...params
      }
    )
  }
}
