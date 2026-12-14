import type { SureSendLeadInput } from './suresend.js'

const DOC_LABELS: Record<string, string> = {
  sellers_disclosure: "Seller's Disclosure",
  survey: 'Property Survey',
  floor_plan: 'Floor Plan',
  cma: 'Comparative Market Analysis',
}

/** "2026-12-19" -> "Sat, Dec 19". Anything else is shown as typed. */
function readableDate(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.trim())
  if (!m) return d
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12))
  return day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function formatTourSlot(input: SureSendLeadInput): string | undefined {
  const cf = input.customFields
  if (!cf) return undefined
  const date = cf['preferred_tour_date'] ?? cf['preferred_call_date']
  const time = cf['preferred_tour_time'] ?? cf['preferred_call_time']
  if (!date && !time) return undefined
  const parts = [date ? readableDate(String(date)) : '', time].filter(Boolean).map(String)
  return parts.join(' · ')
}

export function formatLeadConfirmationSummary(input: SureSendLeadInput): string {
  const lines: string[] = []
  const address = input.propertyAddress?.trim()
  if (address) lines.push(`Property: ${address}`)
  if (input.mlsNumber) lines.push(`MLS#: ${input.mlsNumber}`)

  const docType = input.customFields?.['document_type']
  if (docType) {
    const label = DOC_LABELS[String(docType)] ?? String(docType)
    lines.push(`Document requested: ${label}`)
  }

  const slot = formatTourSlot(input)
  if (slot) {
    const label =
      input.formType === 'financing_request'
        ? 'Preferred call time'
        : 'Preferred tour time'
    lines.push(`${label}: ${slot}`)
  }

  if (lines.length === 0 && input.message) {
    lines.push(input.message.split('\n')[0]!.slice(0, 240))
  }
  return lines.join('\n')
}