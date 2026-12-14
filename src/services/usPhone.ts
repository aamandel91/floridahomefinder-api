/**
 * A real-looking US phone number (Andy 2026-12-14: registration must require
 * one). 10 digits (an optional leading +1), a valid NANP area code and
 * exchange (2-9, not N11), not toll-free or premium, not the fictional 555
 * exchange, not one digit repeated, and not a Canadian or Caribbean area code.
 */
const NON_PERSONAL_AREA_CODES = new Set(['800', '833', '844', '855', '866', '877', '888', '900'])

// Canada and the other non-US NANP countries share +1; their area codes.
const NON_US_AREA_CODES = new Set([
  '204', '226', '236', '249', '250', '257', '263', '289', '306', '343', '354', '365', '367', '368', '382', '387',
  '403', '416', '418', '428', '431', '437', '438', '450', '460', '468', '474', '506', '514', '519', '548', '579',
  '581', '584', '587', '600', '604', '613', '639', '647', '672', '683', '705', '709', '742', '753', '778', '780',
  '782', '807', '819', '825', '867', '873', '879', '902', '905', '942',
  '242', '246', '264', '268', '284', '345', '441', '473', '649', '658', '664', '721', '758', '767', '784', '809',
  '829', '849', '868', '869', '876',
])

export function isValidUsPhone(value: unknown): boolean {
  if (typeof value !== 'string') return false
  let digits = value.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1)
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return false
  const area = digits.slice(0, 3)
  const exchange = digits.slice(3, 6)
  if (area[1] === '1' && area[2] === '1') return false
  if (exchange[1] === '1' && exchange[2] === '1') return false
  if (NON_PERSONAL_AREA_CODES.has(area) || NON_US_AREA_CODES.has(area)) return false
  if (exchange === '555') return false
  if (/^(\d)\1{6}$/.test(digits.slice(3))) return false
  return true
}
