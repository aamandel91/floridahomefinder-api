/**
 * Max HOA Fee is a monthly cap, but Repliers' maxMaintenanceFee compares the
 * raw AssociationFee, which the MLS stores per AssociationFeeFrequency. It also
 * drops homes with no fee for any cap above 0. Dec 14 2026, boards 175+177,
 * active sales (61,915):
 *   maxMaintenanceFee=300 → 6,561 (no-fee homes gone)
 *   maxMaintenanceFee=0   → 21,417 (null or 0; 330 of them AssociationYN=true)
 *   frequencies: monthly 36,308 · quarterly 4,249 · annually 889 · semiannually 62
 *   quarterly fee $301–$900 (= $100–$300/mo) → 898 homes a $300 cap missed
 *
 * A positive cap is two searches whose results are merged (see hoaFeeMerge):
 *   1. no fee: maxMaintenanceFee=0 as a top-level filter (null or 0)
 *   2. a fee:  Repliers POST body `queries`, one branch per frequency,
 *      monthly/unknown 1..cap ∪ quarterly 1..3×cap ∪ semiannually 1..6×cap
 *      ∪ annually 1..12×cap
 * One bundled search can't do it: inside `queries`, maxMaintenanceFee=0
 * matches only an explicit 0, never a missing fee, and no query value matches
 * a missing field (Dec 16 2026, active, both boards: top-level fee=0 24,327;
 * query branch fee=0 6,073; raw.AssociationFee=null 0).
 * "No HOA" (cap 0) also excludes homes flagged AssociationYN=true, and so
 * does the no-fee half of a cap.
 */

const FEE_PERIOD_MONTHS: Record<string, number> = {
  Quarterly: 3,
  SemiAnnually: 6,
  Annually: 12,
}

const FREQUENCY_FIELD = 'raw.AssociationFeeFrequency'
const ASSOCIATION_FIELD = 'raw.AssociationYN'

export interface HoaFeeRewrite<T> {
  params: T
  /** Fee branches to OR, already multiplied with any existing body queries. */
  queries?: Array<Record<string, unknown>>
  /** The no-fee search to run next to `params` + `queries` and merge. */
  noFee?: { params: T; queries?: Array<Record<string, unknown>> }
}

const withoutAssociationFlag = (params: Record<string, unknown>) => {
  if (params[ASSOCIATION_FIELD] == null || params[ASSOCIATION_FIELD] === '') {
    params[ASSOCIATION_FIELD] = 'not:true'
  }
  return params
}

export const applyHoaFeeFilter = <T extends Record<string, unknown>>(
  params: T,
  existingQueries: Array<Record<string, unknown>> = [],
): HoaFeeRewrite<T> => {
  const raw = params['maxMaintenanceFee']
  if (raw == null || raw === '') return { params }
  const cap = Number(raw)
  if (!Number.isFinite(cap) || cap < 0) return { params }

  if (cap === 0) {
    return { params: withoutAssociationFlag({ ...params }) as T }
  }

  const next: Record<string, unknown> = { ...params }
  delete next['maxMaintenanceFee']
  const branches: Array<Record<string, unknown>> = [
    {
      minMaintenanceFee: 1,
      maxMaintenanceFee: cap,
      [FREQUENCY_FIELD]: Object.keys(FEE_PERIOD_MONTHS).map((f) => `not:${f}`),
    },
    ...Object.entries(FEE_PERIOD_MONTHS).map(([frequency, months]) => ({
      minMaintenanceFee: 1,
      maxMaintenanceFee: cap * months,
      [FREQUENCY_FIELD]: frequency,
    })),
  ]
  const queries = existingQueries.length
    ? existingQueries.flatMap((query) =>
        branches.map((branch) => ({ ...query, ...branch })),
      )
    : branches
  const noFee = withoutAssociationFlag({ ...next, maxMaintenanceFee: 0 })
  return {
    params: next as T,
    queries,
    noFee: {
      params: noFee as T,
      ...(existingQueries.length ? { queries: existingQueries } : {}),
    },
  }
}
