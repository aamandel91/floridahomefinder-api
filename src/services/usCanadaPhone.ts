/**
 * A real-looking US or Canadian phone number (Andy 2026-12-14: registration
 * must require one; Canada is fine too). 10 digits (an optional leading +1),
 * a valid NANP area code and exchange (2-9, not N11), not toll-free or
 * premium, not the fictional 555 exchange, not one digit repeated, and not a
 * Caribbean area code.
 */
const NON_PERSONAL_AREA_CODES = new Set(['800', '833', '844', '855', '866', '877', '888', '900'])

// The Caribbean NANP countries share +1; their area codes.
const CARIBBEAN_AREA_CODES = new Set([
  '242', '246', '264', '268', '284', '345', '441', '473', '649', '658', '664', '721', '758', '767', '784', '809',
  '829', '849', '868', '869', '876',
])

export function isValidUsOrCanadaPhone(value: unknown): boolean {
  if (typeof value !== 'string') return false
  let digits = value.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1)
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return false
  const area = digits.slice(0, 3)
  const exchange = digits.slice(3, 6)
  if (area[1] === '1' && area[2] === '1') return false
  if (exchange[1] === '1' && exchange[2] === '1') return false
  if (NON_PERSONAL_AREA_CODES.has(area) || CARIBBEAN_AREA_CODES.has(area)) return false
  if (exchange === '555') return false
  if (/^(\d)\1{6}$/.test(digits.slice(3))) return false
  return true
}
