/**
 * Daily counts for the sign-up popup A/B test: how often each version was
 * shown, accepted ("Create Free Account Now"), skipped, and how many visitors
 * finished signing up from it. Admin > Sign-up prompt shows the totals.
 */
import mongoose, { Schema } from 'mongoose'

export const GATE_VARIANTS = ['listing', 'sierra'] as const
export const GATE_EVENTS = ['shown', 'accepted', 'skipped', 'registered'] as const
export type GateVariant = (typeof GATE_VARIANTS)[number]
export type GateEvent = (typeof GATE_EVENTS)[number]

type StatDoc = { day: string; variant: GateVariant } & Record<GateEvent, number>

const GateStatModel =
  (mongoose.models['GatePopupStat'] as mongoose.Model<StatDoc>) ||
  mongoose.model<StatDoc>(
    'GatePopupStat',
    (() => {
      const s = new Schema<StatDoc>(
        {
          day: { type: String, required: true },
          variant: { type: String, required: true },
          shown: { type: Number, default: 0 },
          accepted: { type: Number, default: 0 },
          skipped: { type: Number, default: 0 },
          registered: { type: Number, default: 0 },
        },
        { collection: 'gate_popup_stats' },
      )
      s.index({ day: 1, variant: 1 }, { unique: true })
      return s
    })(),
  )

export function isGateVariant(v: unknown): v is GateVariant {
  return GATE_VARIANTS.includes(v as GateVariant)
}
export function isGateEvent(v: unknown): v is GateEvent {
  return GATE_EVENTS.includes(v as GateEvent)
}

/** Eastern-time day, YYYY-MM-DD. */
function today(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now)
}

export async function recordGateEvent(variant: GateVariant, event: GateEvent): Promise<void> {
  await GateStatModel.updateOne({ day: today(), variant }, { $inc: { [event]: 1 } }, { upsert: true })
}

export type GateTotals = Record<GateVariant, Record<GateEvent, number>> & { since: string | null }

export async function gateStats(days = 90): Promise<GateTotals> {
  const from = today(new Date(Date.now() - days * 86_400_000))
  const rows = await GateStatModel.find({ day: { $gte: from } }).lean()
  const zero = () => ({ shown: 0, accepted: 0, skipped: 0, registered: 0 })
  const out = { listing: zero(), sierra: zero(), since: null as string | null }
  for (const r of rows) {
    if (!isGateVariant(r.variant)) continue
    for (const e of GATE_EVENTS) out[r.variant][e] += r[e] || 0
    if (!out.since || r.day < out.since) out.since = r.day
  }
  return out
}
