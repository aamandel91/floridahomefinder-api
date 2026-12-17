import mongoose from 'mongoose'
import { tenant } from '../config/tenant.config.js'
import { AdminUserModel } from '../models/AdminUser.js'
import { BrowseEventModel } from '../models/BrowseEvent.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { ALERT_EMAIL_LOG_COLLECTION } from './alertEmailLog.js'
import { emailEnabled } from './emailSwitches.js'
import { sendgridService } from './instances.js'
import { brandEmail, esc, GOLD_TEXT, LINE, paragraph, SANS, sectionTitle } from './emailLayout.js'
import { trafficEmailReport, type TrafficEmailReport } from './trafficEmailReport.js'

/**
 * Weekly and monthly stats email for the site's admins (Ruuster parity:
 * Ruuster mails brokerage admins a usage snapshot). Every number comes from
 * FHF's own data; leads themselves live in SureSend, so form leads are counted
 * from `lead_form_log`, which starts filling when this ships.
 */

export type ReportKind = 'weekly' | 'monthly'
const TZ = 'America/New_York'
export const FORM_LOG_COLLECTION = 'lead_form_log'

// ── Form lead log ────────────────────────────────────────────────────────────

function formLog(): mongoose.mongo.Collection<{ formType: string; source?: string; at: Date }> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  return db.collection(FORM_LOG_COLLECTION)
}

let formIndexReady = false

/** One row per website form lead (no contact details), for the stats email. */
export async function logLeadForm(formType: string | undefined, source?: string): Promise<void> {
  if (!formIndexReady) {
    // Keep about 13 months so the monthly report can compare with last month.
    await formLog().createIndex({ at: 1 }, { expireAfterSeconds: 400 * 24 * 60 * 60 })
    formIndexReady = true
  }
  await formLog().insertOne({ formType: formType || 'other', source: source || 'unknown', at: new Date() })
}

// ── Periods (Eastern time) ───────────────────────────────────────────────────

type Ymd = { y: number; m: number; d: number }

function ymdInEt(date: Date): Ymd {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  return { y: get('year'), m: get('month'), d: get('day') }
}

/** Midnight Eastern time on the given calendar day, as a Date. */
export function etMidnight({ y, m, d }: Ymd): Date {
  const guess = new Date(Date.UTC(y, m - 1, d, 12))
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' })
    .formatToParts(guess)
    .find((p) => p.type === 'timeZoneName')?.value
  const hours = Number(/GMT([+-]\d+)/.exec(name || '')?.[1] || -5)
  return new Date(Date.UTC(y, m - 1, d) - hours * 60 * 60 * 1000)
}

function addDays({ y, m, d }: Ymd, days: number): Ymd {
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }
}

function dayKey({ y, m, d }: Ymd): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export type Period = { from: Date; to: Date; fromDay: string; toDay: string; label: string }

function period(start: Ymd, end: Ymd, label: string): Period {
  return { from: etMidnight(start), to: etMidnight(end), fromDay: dayKey(start), toDay: dayKey(end), label }
}

const monthName = (m: number, y: number) =>
  new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/**
 * The last full period before `now`, and the one before it.
 * Weekly = Monday to Sunday; monthly = the calendar month. `to` is exclusive.
 */
export function reportPeriods(kind: ReportKind, now = new Date()): { current: Period; previous: Period } {
  const today = ymdInEt(now)
  if (kind === 'monthly') {
    const thisMonth = { y: today.y, m: today.m, d: 1 }
    const last = today.m === 1 ? { y: today.y - 1, m: 12, d: 1 } : { y: today.y, m: today.m - 1, d: 1 }
    const before = last.m === 1 ? { y: last.y - 1, m: 12, d: 1 } : { y: last.y, m: last.m - 1, d: 1 }
    return {
      current: period(last, thisMonth, monthName(last.m, last.y)),
      previous: period(before, last, monthName(before.m, before.y)),
    }
  }
  const weekday = new Date(Date.UTC(today.y, today.m - 1, today.d)).getUTCDay() // 0 = Sunday
  const thisMonday = addDays(today, -((weekday + 6) % 7))
  const lastMonday = addDays(thisMonday, -7)
  const short = (x: Ymd) =>
    new Date(Date.UTC(x.y, x.m - 1, x.d)).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return {
    current: period(lastMonday, thisMonday, `Week of ${short(lastMonday)} to ${short(addDays(thisMonday, -1))}`),
    previous: period(addDays(lastMonday, -7), lastMonday, 'the week before'),
  }
}

// ── Numbers ──────────────────────────────────────────────────────────────────

export type PeriodStats = {
  newSignups: number
  activeVisitors: number
  homeViews: number
  savedSearchesCreated: number
  alertEmailsSent: number
  alertEmailsOpened: number
  alertEmailsClicked: number
  formLeads: Record<string, number>
}

export type ReportData = {
  kind: ReportKind
  current: Period
  previous: Period
  now: PeriodStats
  before: PeriodStats
  activeAlertSearches: number
  topHomes: { mlsNumber: string; views: number; visitors: number }[]
  /** Visits by source and human email opens for the same period. */
  trafficEmail?: TrafficEmailReport
}

async function statsFor(p: Period): Promise<PeriodStats> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  const inRange = { $gte: p.from, $lt: p.to }
  const dayRange = { $gte: p.fromDay, $lt: p.toDay }
  const [newSignups, visitors, views, savedSearchesCreated, alerts, forms] = await Promise.all([
    SiteUserModel.countDocuments({ createdAt: inRange }),
    BrowseEventModel.aggregate([
      { $match: { day: dayRange } },
      { $group: { _id: '$visitorId' } },
      { $count: 'n' },
    ]),
    BrowseEventModel.aggregate([
      { $match: { day: dayRange, kind: 'listing' } },
      { $group: { _id: null, n: { $sum: '$count' } } },
    ]),
    SavedSearchModel.countDocuments({ createdAt: inRange, autoManaged: { $ne: true } }),
    db
      .collection(ALERT_EMAIL_LOG_COLLECTION)
      .aggregate([
        { $match: { sentAt: inRange } },
        {
          $group: {
            _id: null,
            sent: { $sum: 1 },
            opened: { $sum: { $cond: [{ $gt: ['$opens', 0] }, 1, 0] } },
            clicked: { $sum: { $cond: [{ $gt: ['$clicks', 0] }, 1, 0] } },
          },
        },
      ])
      .toArray(),
    db
      .collection(FORM_LOG_COLLECTION)
      .aggregate([{ $match: { at: inRange } }, { $group: { _id: '$formType', n: { $sum: 1 } } }])
      .toArray(),
  ])
  return {
    newSignups,
    activeVisitors: visitors[0]?.n ?? 0,
    homeViews: views[0]?.n ?? 0,
    savedSearchesCreated,
    alertEmailsSent: alerts[0]?.sent ?? 0,
    alertEmailsOpened: alerts[0]?.opened ?? 0,
    alertEmailsClicked: alerts[0]?.clicked ?? 0,
    formLeads: Object.fromEntries(forms.map((f) => [String(f._id), Number(f.n)])),
  }
}

export async function collectReport(kind: ReportKind, now = new Date()): Promise<ReportData> {
  const { current, previous } = reportPeriods(kind, now)
  const [thisPeriod, lastPeriod, activeAlertSearches, top, trafficEmail] = await Promise.all([
    statsFor(current),
    statsFor(previous),
    SavedSearchModel.countDocuments({ status: 'active' }),
    BrowseEventModel.aggregate([
      { $match: { day: { $gte: current.fromDay, $lt: current.toDay }, kind: 'listing' } },
      { $group: { _id: '$key', views: { $sum: '$count' }, visitors: { $sum: 1 } } },
      { $sort: { views: -1 } },
      { $limit: 5 },
    ]),
    trafficEmailReport(current.fromDay, current.toDay).catch(() => undefined),
  ])
  return {
    kind,
    current,
    previous,
    now: thisPeriod,
    before: lastPeriod,
    activeAlertSearches,
    topHomes: top.map((t) => ({ mlsNumber: String(t._id), views: t.views, visitors: t.visitors })),
    ...(trafficEmail ? { trafficEmail } : {}),
  }
}

// ── Email ────────────────────────────────────────────────────────────────────

/** "+12%", "-3%", "new" or "same". */
export function changeText(now: number, before: number): string {
  if (now === before) return 'same'
  if (before === 0) return 'new'
  const pct = Math.round(((now - before) / before) * 100)
  return `${pct > 0 ? '+' : ''}${pct}%`
}

const FORM_LABELS: Record<string, string> = {
  tour_request: 'Tour requests',
  contact: 'Contact forms',
  contact_request: 'Contact requests',
  estimate: 'Home value requests',
  notification: 'Alert sign-ups',
  registration: 'Registrations',
  offer: 'Offers',
  offer_request: 'Offer requests',
  open_house: 'Open house sign-ins',
}

const rate = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : 'n/a')

const SOURCE_LABELS: Record<string, string> = {
  organic: 'Google / Bing (organic)',
  ppc: 'Paid ads',
  ai_assistant: 'AI assistants (ChatGPT, Perplexity, Gemini…)',
  social: 'Social',
  email: 'Email',
  referral: 'Other websites',
  direct: 'Direct / typed in',
  other: 'Other',
  unknown: 'Not recorded',
}

/** Human email opens line: SendGrid's machine-open flag, else a plain note. */
function humanOpensText(t: TrafficEmailReport): string {
  const e = t.email
  if (e.openedHuman === null) return `Email: ${e.sent.toLocaleString('en-US')} sent, ${e.clicked} clicked (human opens need SendGrid open events)`
  return `Email: ${e.sent.toLocaleString('en-US')} sent, ${e.openedHuman.toLocaleString('en-US')} opened by a person (${rate(e.openedHuman, e.delivered || e.sent)}), ${e.machineOpens} auto-opened by Apple Mail, ${e.clicked} clicked`
}

function trafficLines(t: TrafficEmailReport | undefined): string[] {
  if (!t) return []
  return [
    '',
    'Visits by source (sessions / leads):',
    ...t.traffic.bySource.map((r) => `${SOURCE_LABELS[r.source] || r.source}: ${r.sessions.toLocaleString('en-US')} / ${r.leads}`),
    humanOpensText(t),
  ]
}

function trafficHtml(t: TrafficEmailReport | undefined, td: string): string {
  if (!t) return ''
  return `
  <div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
  ${sectionTitle('Visits by source')}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">
    <tr><td style="${td}"></td><td style="${td};text-align:right"><b>Visits</b></td><td style="${td};text-align:right"><b>Leads</b></td></tr>
    ${t.traffic.bySource
      .map(
        (r) =>
          `<tr><td style="${td}">${esc(SOURCE_LABELS[r.source] || r.source)}</td><td style="${td};text-align:right">${r.sessions.toLocaleString('en-US')}</td><td style="${td};text-align:right">${r.leads}</td></tr>`,
      )
      .join('')}
  </table>
  ${paragraph(esc(humanOpensText(t)))}`
}

export function buildReportEmail(data: ReportData, siteUrl: string): { subject: string; html: string; text: string } {
  const { now: n, before: b } = data
  const site = siteUrl.replace(/\/$/, '')
  const rows: [string, number, number][] = [
    ['New sign-ups', n.newSignups, b.newSignups],
    ['Visitors who viewed homes or areas', n.activeVisitors, b.activeVisitors],
    ['Home views', n.homeViews, b.homeViews],
    ['Saved searches created', n.savedSearchesCreated, b.savedSearchesCreated],
    ['Alert emails sent', n.alertEmailsSent, b.alertEmailsSent],
  ]
  const formTypes = [...new Set([...Object.keys(n.formLeads), ...Object.keys(b.formLeads)])].sort()
  for (const t of formTypes) {
    rows.push([FORM_LABELS[t] || `Form: ${t}`, n.formLeads[t] || 0, b.formLeads[t] || 0])
  }
  const kindWord = data.kind === 'weekly' ? 'Weekly' : 'Monthly'
  const subject = `${kindWord} site stats: ${data.current.label}`
  const vs = data.kind === 'weekly' ? 'vs. the week before' : `vs. ${data.previous.label}`

  const lines = [
    `${tenant.brand.siteName} ${kindWord.toLowerCase()} stats, ${data.current.label} (${vs})`,
    '',
    ...rows.map(([label, a, c]) => `${label}: ${a.toLocaleString('en-US')} (${changeText(a, c)})`),
    `Alert emails opened: ${rate(n.alertEmailsOpened, n.alertEmailsSent)}, clicked: ${rate(n.alertEmailsClicked, n.alertEmailsSent)}`,
    `Saved searches with alerts on right now: ${data.activeAlertSearches.toLocaleString('en-US')}`,
    ...trafficLines(data.trafficEmail),
    '',
    data.topHomes.length ? 'Most viewed homes:' : 'No home views recorded.',
    ...data.topHomes.map(
      (h, i) => `${i + 1}. MLS ${h.mlsNumber}: ${h.views} views by ${h.visitors} visitors  ${site}/listing/${encodeURIComponent(h.mlsNumber)}`,
    ),
    '',
    'Opens are a soft signal (Apple Mail and link scanners open emails too). Clicks matter most.',
    'Turn this email off in Admin > Emails.',
  ]
  const text = lines.join('\n')

  const td = `padding:8px 10px;border-bottom:1px solid ${LINE};font-family:${SANS};font-size:15px;color:#333333`
  const body = `
  ${paragraph(`${esc(data.current.label)}, ${esc(vs)}`, true)}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">
    ${rows
      .map(
        ([label, a, c]) =>
          `<tr><td style="${td}">${esc(label)}</td><td style="${td};text-align:right"><b>${a.toLocaleString('en-US')}</b></td><td style="${td};text-align:right;color:${GOLD_TEXT}">${changeText(a, c)}</td></tr>`,
      )
      .join('')}
    <tr><td style="${td}">Alert emails opened / clicked</td><td style="${td};text-align:right" colspan="2">${rate(n.alertEmailsOpened, n.alertEmailsSent)} / ${rate(n.alertEmailsClicked, n.alertEmailsSent)}</td></tr>
    <tr><td style="${td}">Saved searches with alerts on now</td><td style="${td};text-align:right" colspan="2">${data.activeAlertSearches.toLocaleString('en-US')}</td></tr>
  </table>
  ${trafficHtml(data.trafficEmail, td)}
  <div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
  ${sectionTitle('Most viewed homes')}
  ${
    data.topHomes.length
      ? `<ol style="padding-left:20px;margin:0;font-family:${SANS};font-size:15px;line-height:1.7;color:#333333">${data.topHomes
          .map(
            (h) =>
              `<li><a href="${site}/listing/${encodeURIComponent(h.mlsNumber)}" style="color:${GOLD_TEXT}">MLS ${esc(h.mlsNumber)}</a>: ${h.views} views by ${h.visitors} visitors</li>`,
          )
          .join('')}</ol>`
      : paragraph('No home views recorded.')
  }`
  const html = brandEmail({
    headline: `${tenant.brand.siteName} ${kindWord.toLowerCase()} stats`,
    body,
    why: 'Opens are a soft signal (Apple Mail and link scanners open emails too). Clicks matter most. Turn this email off in Admin > Emails.',
  })
  return { subject, html, text }
}

/**
 * Builds the report and emails every admin user. `dryRun` returns the email
 * without sending it.
 */
export async function sendAdminStatsReport(
  kind: ReportKind,
  opts: { dryRun?: boolean; now?: Date } = {},
): Promise<{ sent: number; skipped?: string; subject?: string; text?: string }> {
  if (!opts.dryRun && !(await emailEnabled('adminStatsReport'))) return { sent: 0, skipped: 'switched_off' }
  const data = await collectReport(kind, opts.now)
  const email = buildReportEmail(data, tenant.brand.siteUrl)
  if (opts.dryRun) return { sent: 0, skipped: 'dry_run', subject: email.subject, text: email.text }
  const admins = await AdminUserModel.find({}, { email: 1, firstName: 1 }).lean()
  let sent = 0
  for (const admin of admins) {
    if (!admin.email) continue
    await sendgridService.send({
      to: { email: admin.email, name: admin.firstName },
      fromName: tenant.brand.siteName,
      subject: email.subject,
      html: email.html,
      text: email.text,
      signInLinks: false, // staff email
    })
    sent++
  }
  return { sent, subject: email.subject }
}
