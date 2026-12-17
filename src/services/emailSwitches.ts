import { AdminSettingModel } from '../models/AdminSetting.js'

/**
 * Admin on/off switches for the automated emails the site sends.
 * Stored in admin setting `email_switches`; anything missing is on.
 */
export const EMAIL_SWITCHES_KEY = 'email_switches'

export const EMAIL_SWITCH_KEYS = [
  'inquiryConfirmation',
  'savedSearchAlerts',
  'autoSearchAlerts',
  'homeValueUpdates',
  'savedHomeAlerts',
  'openHouseEmails',
  'openHouseThankYou',
  'soldAlerts',
  'coBuyerAlertCopies',
  'adminStatsReport',
] as const

export type EmailSwitchKey = (typeof EMAIL_SWITCH_KEYS)[number]
export type EmailSwitches = Record<EmailSwitchKey, boolean>

export const DEFAULT_EMAIL_SWITCHES: EmailSwitches = {
  inquiryConfirmation: true,
  savedSearchAlerts: true,
  autoSearchAlerts: true,
  homeValueUpdates: true,
  savedHomeAlerts: true,
  openHouseEmails: true,
  openHouseThankYou: true,
  soldAlerts: true,
  coBuyerAlertCopies: true,
  adminStatsReport: true,
}

export function normalizeEmailSwitches(raw: unknown): EmailSwitches {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out = { ...DEFAULT_EMAIL_SWITCHES }
  for (const key of EMAIL_SWITCH_KEYS) {
    if (typeof src[key] === 'boolean') out[key] = src[key] as boolean
  }
  return out
}

let cache: { value: EmailSwitches; at: number } | null = null
const CACHE_MS = 60_000

export async function getEmailSwitches(): Promise<EmailSwitches> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value
  const record = await AdminSettingModel.findOne({ key: EMAIL_SWITCHES_KEY }).lean()
  const value = normalizeEmailSwitches(record?.value)
  cache = { value, at: Date.now() }
  return value
}

export async function saveEmailSwitches(
  raw: unknown,
  updatedBy?: string,
): Promise<EmailSwitches> {
  const value = normalizeEmailSwitches(raw)
  await AdminSettingModel.findOneAndUpdate(
    { key: EMAIL_SWITCHES_KEY },
    { value, updatedBy },
    { upsert: true },
  )
  cache = { value, at: Date.now() }
  return value
}

/** True when the email is switched on. Fails open: a settings read error never stops mail. */
export async function emailEnabled(key: EmailSwitchKey): Promise<boolean> {
  try {
    return (await getEmailSwitches())[key]
  } catch {
    return true
  }
}
