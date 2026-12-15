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
 * A positive cap becomes a union (Repliers POST body `queries`):
 *   no fee  ∪  monthly/unknown ≤ cap  ∪  quarterly ≤ 3×cap
 *   ∪  semiannually ≤ 6×cap  ∪  annually ≤ 12×cap
 * "No HOA" (cap 0) also excludes homes flagged AssociationYN=true.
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
  /** Branches to OR, already multiplied with any existing body queries. */
  queries?: Array<Record<string, unknown>>
}

export const applyHoaFeeFilter = <T extends Record<string, unknown>>(
  params: T,
  existingQueries: Array<Record<string, unknown>> = [],
): HoaFeeRewrite<T> => {
  const raw = params['maxMaintenanceFee']
  if (raw == null || raw === '') return { params }
  const cap = Number(raw)
  if (!Number.isFinite(cap) || cap < 0) return { params }

  const next: Record<string, unknown> = { ...params }
  if (cap === 0) {
    if (next[ASSOCIATION_FIELD] == null || next[ASSOCIATION_FIELD] === '') {
      next[ASSOCIATION_FIELD] = 'not:true'
    }
    return { params: next as T }
  }

  delete next['maxMaintenanceFee']
  const branches: Array<Record<string, unknown>> = [
    { maxMaintenanceFee: 0 },
    {
      maxMaintenanceFee: cap,
      [FREQUENCY_FIELD]: Object.keys(FEE_PERIOD_MONTHS).map((f) => `not:${f}`),
    },
    ...Object.entries(FEE_PERIOD_MONTHS).map(([frequency, months]) => ({
      maxMaintenanceFee: cap * months,
      [FREQUENCY_FIELD]: frequency,
    })),
  ]
  const queries = existingQueries.length
    ? existingQueries.flatMap((query) =>
        branches.map((branch) => ({ ...query, ...branch })),
      )
    : branches
  return { params: next as T, queries }
}
