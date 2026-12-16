import type { IHomeValueAddress } from '../models/HomeValueSubscription.js'

/** "123 NW 5th Ave" → number "123", name "NW 5th Ave". */
export function splitStreetLine(line: string): { streetNumber?: string; streetName?: string } {
  const m = line.trim().match(/^(\d+[A-Za-z]?)\s+(.+)$/)
  return m ? { streetNumber: m[1], streetName: m[2] } : { streetName: line.trim() || undefined }
}

export function addressLine(a: IHomeValueAddress | undefined): string {
  if (!a) return ''
  const street = [a.streetNumber, a.streetName, a.streetSuffix].filter(Boolean).join(' ')
  const unit = a.unitNumber ? ` #${a.unitNumber}` : ''
  const line = [street + unit, a.city, [a.state || 'FL', a.zip].filter(Boolean).join(' ')]
    .filter((p) => p && p.trim())
    .join(', ')
  return line || a.fullText || ''
}

