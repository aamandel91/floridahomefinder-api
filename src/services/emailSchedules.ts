import { AdminSettingModel } from '../models/AdminSetting.js'

/**
 * Send day and time for the scheduled emails, edited on Admin > Emails.
 * Stored in admin setting `email_schedules`; Eastern time. A save
 * reschedules the running jobs (see lib/inProcessCrons.ts).
 */
export const EMAIL_SCHEDULES_KEY = 'email_schedules'

export const EMAIL_SCHEDULE_JOBS = ['openHouseEmails', 'soldAlerts', 'homeValueUpdates', 'adminStatsWeekly'] as const
export type EmailScheduleJob = (typeof EMAIL_SCHEDULE_JOBS)[number]

/** day: 0 Sunday ... 6 Saturday, or null for every day. time: "HH:MM", 24-hour. */
export interface EmailSchedule {
  day: number | null
  time: string
}

export type EmailSchedules = Record<EmailScheduleJob, EmailSchedule>

export const DEFAULT_EMAIL_SCHEDULES: EmailSchedules = {
  openHouseEmails: { day: 5, time: '09:00' },
  soldAlerts: { day: 1, time: '06:30' },
  homeValueUpdates: { day: null, time: '09:00' },
  adminStatsWeekly: { day: 1, time: '08:00' },
}

/** Jobs that run every day; their day can't be set. */
const DAILY: ReadonlySet<EmailScheduleJob> = new Set(['homeValueUpdates'])

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export function normalizeEmailSchedules(raw: unknown): EmailSchedules {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const out = { ...DEFAULT_EMAIL_SCHEDULES }
  for (const job of EMAIL_SCHEDULE_JOBS) {
    const v = src[job] ?? {}
    const fallback = DEFAULT_EMAIL_SCHEDULES[job]
    const day = Number.isInteger(v.day) && v.day >= 0 && v.day <= 6 ? (v.day as number) : fallback.day
    out[job] = {
      day: DAILY.has(job) ? null : day,
      time: typeof v.time === 'string' && TIME.test(v.time) ? v.time : fallback.time,
    }
  }
  return out
}

/** { day: 5, time: '09:00' } -> '0 9 * * 5'. */
export function scheduleToCron(s: EmailSchedule): string {
  const [h, m] = s.time.split(':').map(Number)
  return `${m} ${h} * * ${s.day === null ? '*' : s.day}`
}

let cache: { value: EmailSchedules; at: number } | null = null
const CACHE_MS = 60_000

export async function getEmailSchedules(): Promise<EmailSchedules> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value
  const record = await AdminSettingModel.findOne({ key: EMAIL_SCHEDULES_KEY }).lean()
  const value = normalizeEmailSchedules(record?.value)
  cache = { value, at: Date.now() }
  return value
}

/** The saved send times, or null when admin never saved any (the built-in times apply). */
export async function storedEmailSchedules(): Promise<EmailSchedules | null> {
  const record = await AdminSettingModel.findOne({ key: EMAIL_SCHEDULES_KEY }).lean()
  return record ? normalizeEmailSchedules(record.value) : null
}

type Listener = (value: EmailSchedules) => void
const listeners: Listener[] = []

/** Called with the new schedules after every save (the cron runner reschedules). */
export function onEmailSchedulesChange(fn: Listener): void {
  listeners.push(fn)
}

export async function saveEmailSchedules(raw: unknown, updatedBy?: string): Promise<EmailSchedules> {
  const value = normalizeEmailSchedules(raw)
  await AdminSettingModel.findOneAndUpdate({ key: EMAIL_SCHEDULES_KEY }, { value, updatedBy }, { upsert: true })
  cache = { value, at: Date.now() }
  for (const fn of listeners) fn(value)
  return value
}
