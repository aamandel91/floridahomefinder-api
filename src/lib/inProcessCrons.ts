/**
 * In-process cron schedules for the backend web service.
 * Runs inside the same Render service as the HTTP server (no separate Cron Job).
 */
import cron, { type ScheduledTask } from 'node-cron'
import type { Logger } from 'pino'
import type { AppConfig } from '../config.js'
import { siteSavedSearchDigestService } from '../services/instances.js'
import { removeExpiredLeadTags } from '../services/leadTags.js'
import { processDueHomeValueUpdates } from '../services/homeValueSubscription.js'
import { processSearchInsights } from '../services/searchInsightJob.js'
import { processPushAlerts } from '../services/pushAlerts.js'
import { warmClubListings } from './warmClubListings.js'
import { syncLeadFields } from '../services/suresendLeadFields.js'
import { recordCronRun, trackScheduledJob } from './cronRuns.js'
import { processListingWebhookEvents } from '../services/repliersListingWebhooks.js'
import { refreshRecentAutoSearches } from '../services/autoSearch.js'
import { runSoldListingIndexSync } from '../services/soldListingIndex.js'
import { sendAdminStatsReport, type ReportKind } from '../services/adminStatsReport.js'
import { syncAllNeighborhoodPages } from '../services/neighborhoodPages.js'
import { syncZipProfiles, zipHazardsMissing } from '../services/zipProfiles.js'
import { syncTeamFromSureSend } from '../services/teamSureSendSync.js'
import { processSavedHomeAlerts } from '../services/savedHomeAlerts.js'
import { processOpenHouseEmails } from '../services/openHouseEmail.js'
import { processSoldAlerts } from '../services/soldAlerts.js'
import { getListingSitemapPage } from '../services/listingSitemap.js'
import { runReverseProspecting } from '../services/reverseProspecting.js'
import { processPendingDeliveries } from '../services/leadEvents.js'
import { runWhoToCall } from '../services/whoToCall.js'
import { refreshAlertTiming } from '../services/alertTiming.js'
import { runSeoHealth } from '../services/seoHealth.js'
import { runJustSoldPosts } from '../services/justSoldPosts.js'
import {
  DEFAULT_EMAIL_SCHEDULES,
  getEmailSchedules,
  jobCron,
  onEmailSchedulesChange,
  scheduleHour,
  storedEmailSchedules,
  type EmailScheduleJob,
  type EmailSchedules,
} from '../services/emailSchedules.js'

/** Email jobs whose day and time are set on Admin > Emails; rescheduled on save. */
const emailJobs = new Map<
  EmailScheduleJob,
  { name: string; expr: string; timezone: string; run: () => Promise<void>; task: ScheduledTask }
>()

function scheduleEmailJob(job: EmailScheduleJob, name: string, expr: string, timezone: string, run: () => Promise<void>): void {
  const task = cron.schedule(expr, run, { name, timezone, noOverlap: true })
  emailJobs.set(job, { name, expr, timezone, run, task })
}

async function applyEmailSchedules(schedules: EmailSchedules, logger: Logger): Promise<void> {
  for (const [job, entry] of emailJobs) {
    const expr = jobCron(job, schedules[job])
    if (expr === entry.expr) continue
    await entry.task.destroy()
    entry.task = cron.schedule(expr, entry.run, { name: entry.name, timezone: entry.timezone, noOverlap: true })
    entry.expr = expr
    logger.info({ data: { schedule: expr } }, `[cron] ${entry.name} rescheduled`)
  }
}

/** The admin time's hour: the send hour for leads without enough history. */
async function defaultHour(job: EmailScheduleJob): Promise<{ defaultHour: number }> {
  return { defaultHour: scheduleHour((await getEmailSchedules())[job]) }
}

/** The cron expression a job runs on right now (Admin > Scheduled Tasks), when it is an email job. */
export function liveEmailSchedule(name: string): string | undefined {
  for (const entry of emailJobs.values()) if (entry.name === name) return entry.expr
  return undefined
}

export function startInProcessCrons(config: AppConfig, logger: Logger): void {
  const digest = config.cron.savedSearchDigest
  const tagSweep = config.cron.leadTagSweep
  const homeValue = config.cron.homeValueUpdates
  const insights = config.cron.searchInsights

  // Start the listing sitemap walk a minute after boot, so /all-listings and
  // the sitemap have an inventory before visitors ask (the first read only
  // starts the walk and answers 503 until it finishes).
  if (process.env.NODE_ENV === 'production') {
    setTimeout(() => {
      getListingSitemapPage(1, 500, config.settings.defaults.boardId).catch(() => {
        logger.info('[cron] listing sitemap walk started')
      })
    }, 60_000)
  }

  // Push alerts: every 5 minutes; the job itself sends only 7 AM to 10 PM ET
  // and only once VAPID keys are set on the service.
  if (process.env.NODE_ENV === 'production' && process.env['CRON_PUSH_ALERTS_ENABLED'] !== 'false') {
    cron.schedule(
      '*/5 * * * *',
      async () => {
        try {
          const result = await trackScheduledJob('push-alerts', () => processPushAlerts())
          logger.info({ data: result }, '[cron] push-alerts done')
        } catch (err) {
          logger.error({ err }, '[cron] push-alerts failed')
        }
      },
      { name: 'push-alerts', noOverlap: true },
    )
    logger.info('[cron] push-alerts scheduled every 5 minutes')
  }

  // Repliers listing webhooks -> Elasticsearch: every minute. Only runs that
  // had events are recorded, so the Jobs page isn't 1,440 empty rows a day.
  if (process.env.NODE_ENV === 'production' && process.env['CRON_REPLIERS_WEBHOOKS_ENABLED'] !== 'false') {
    cron.schedule(
      '* * * * *',
      async () => {
        const startedAt = new Date()
        try {
          const result = await processListingWebhookEvents()
          if (result.events === 0) return
          const finishedAt = new Date()
          await recordCronRun({
            job: 'repliers-listing-webhooks', source: 'backend', status: result.failed ? 'failed' : 'ok',
            trigger: 'schedule', startedAt, finishedAt, durationMs: finishedAt.getTime() - startedAt.getTime(),
          })
          logger.info({ data: result }, '[cron] repliers-listing-webhooks done')
        } catch (err) {
          logger.error({ err }, '[cron] repliers-listing-webhooks failed')
        }
      },
      { name: 'repliers-listing-webhooks', noOverlap: true },
    )
    logger.info('[cron] repliers-listing-webhooks scheduled every minute')
  }

  // SEO page health: Mondays 7 AM Eastern (Search Console + thin pages).
  if (process.env.NODE_ENV === 'production' && process.env['CRON_SEO_HEALTH_ENABLED'] !== 'false') {
    cron.schedule(
      '0 7 * * 1',
      async () => {
        try {
          const r = await trackScheduledJob('seo-health', () => runSeoHealth())
          logger.info({ data: { searchConsole: r.searchConsole, almost: r.almostPage1.length, slipping: r.slipping.length, thin: r.thinHidden.length } }, '[cron] seo-health done')
        } catch (err) {
          logger.error({ err }, '[cron] seo-health failed')
        }
      },
      { name: 'seo-health', noOverlap: true, timezone: 'America/New_York' },
    )
    logger.info('[cron] seo-health scheduled Mondays 7 AM ET')
  }

  // Just sold blog posts for the team's closings: Tuesdays 8 AM Eastern.
  if (process.env.NODE_ENV === 'production' && process.env['CRON_JUST_SOLD_POSTS_ENABLED'] !== 'false') {
    cron.schedule(
      '0 8 * * 2',
      async () => {
        try {
          const r = await trackScheduledJob('just-sold-posts', () => runJustSoldPosts())
          logger.info({ data: { checked: r.checked, created: r.created.length, skipped: r.skipped.length } }, '[cron] just-sold-posts done')
        } catch (err) {
          logger.error({ err }, '[cron] just-sold-posts failed')
        }
      },
      { name: 'just-sold-posts', noOverlap: true, timezone: 'America/New_York' },
    )
    logger.info('[cron] just-sold-posts scheduled Tuesdays 8 AM ET')
  }

  // Alert timing: learn each lead's send hour and hot status, hourly, just
  // before the hourly digest run at :30.
  if (process.env.NODE_ENV === 'production' && process.env['CRON_ALERT_TIMING_ENABLED'] !== 'false') {
    cron.schedule(
      '20 * * * *',
      async () => {
        try {
          const result = await trackScheduledJob('alert-timing', () => refreshAlertTiming())
          logger.info({ data: result }, '[cron] alert-timing done')
        } catch (err) {
          logger.error({ err }, '[cron] alert-timing failed')
        }
      },
      { name: 'alert-timing', noOverlap: true },
    )
    logger.info('[cron] alert-timing scheduled hourly at :20')
  }

  // Instant saved-search alerts: every 10 minutes.
  if (process.env.NODE_ENV === 'production' && process.env['CRON_INSTANT_SEARCH_ALERTS_ENABLED'] !== 'false') {
    cron.schedule(
      '*/10 * * * *',
      async () => {
        try {
          const result = await trackScheduledJob('instant-search-alerts', () =>
            siteSavedSearchDigestService.processInstantDigests(),
          )
          logger.info({ data: result }, '[cron] instant-search-alerts done')
        } catch (err) {
          logger.error({ err }, '[cron] instant-search-alerts failed')
        }
      },
      { name: 'instant-search-alerts', noOverlap: true },
    )
    logger.info('[cron] instant-search-alerts scheduled every 10 minutes')
  }

  // Saved-home alerts (price drop, under contract, sold, back on market):
  // hourly at :40, 8 AM to 8 PM Eastern, so nobody gets one overnight.
  if (process.env.NODE_ENV === 'production' && process.env['CRON_SAVED_HOME_ALERTS_ENABLED'] !== 'false') {
    cron.schedule(
      '40 8-20 * * *',
      async () => {
        try {
          const result = await trackScheduledJob('saved-home-alerts', () => processSavedHomeAlerts())
          logger.info({ data: result }, '[cron] saved-home-alerts done')
        } catch (err) {
          logger.error({ err }, '[cron] saved-home-alerts failed')
        }
      },
      { name: 'saved-home-alerts', timezone: 'America/New_York', noOverlap: true },
    )
    logger.info('[cron] saved-home-alerts scheduled hourly at :40, 8 AM-8 PM ET')
  }

  // "Email me when homes here sell": Mondays, each owner in their usual hour
  // (default 6:30 AM Eastern; day and default time on Admin > Emails).
  if (process.env.NODE_ENV === 'production' && process.env['CRON_SOLD_ALERTS_ENABLED'] !== 'false') {
    scheduleEmailJob('soldAlerts', 'sold-alerts', jobCron('soldAlerts', DEFAULT_EMAIL_SCHEDULES.soldAlerts), 'America/New_York', async () => {
      try {
        const bestHour = await defaultHour('soldAlerts')
        const result = await trackScheduledJob('sold-alerts', () => processSoldAlerts({ bestHour }))
        logger.info({ data: result }, '[cron] sold-alerts done')
      } catch (err) {
        logger.error({ err }, '[cron] sold-alerts failed')
      }
    })
    logger.info('[cron] sold-alerts scheduled Mondays, each owner at their usual hour (default 6:30 AM ET; editable in admin)')
  }

  // Friday open house email, each buyer in their usual hour (default 9 AM
  // Eastern; day and default time on Admin > Emails). Counts only until
  // OPEN_HOUSE_EMAILS_LIVE=1 and SureSend is configured (see openHouseEmail.ts).
  if (process.env.NODE_ENV === 'production' && process.env['CRON_OPEN_HOUSE_EMAILS_ENABLED'] !== 'false') {
    scheduleEmailJob('openHouseEmails', 'open-house-emails', jobCron('openHouseEmails', DEFAULT_EMAIL_SCHEDULES.openHouseEmails), 'America/New_York', async () => {
      try {
        const bestHour = await defaultHour('openHouseEmails')
        const result = await trackScheduledJob('open-house-emails', () => processOpenHouseEmails({ bestHour }))
        logger.info({ data: result }, '[cron] open-house-emails done')
      } catch (err) {
        logger.error({ err }, '[cron] open-house-emails failed')
      }
    })
    logger.info('[cron] open-house-emails scheduled Fridays, each buyer at their usual hour (default 9 AM ET; editable in admin)')
  }

  // Admin stats email: weekly on Monday and monthly on the 1st, 8 AM ET.
  if (process.env.NODE_ENV === 'production' && process.env['CRON_ADMIN_STATS_ENABLED'] !== 'false') {
    const reports: [ReportKind, string][] = [
      ['weekly', '0 8 * * 1'],
      ['monthly', '0 8 1 * *'],
    ]
    for (const [kind, schedule] of reports) {
      const run = async () => {
        try {
          const result = await trackScheduledJob(`admin-stats-${kind}`, () => sendAdminStatsReport(kind))
          logger.info({ data: result }, `[cron] admin-stats-${kind} done`)
        } catch (err) {
          logger.error({ err }, `[cron] admin-stats-${kind} failed`)
        }
      }
      if (kind === 'weekly') scheduleEmailJob('adminStatsWeekly', 'admin-stats-weekly', schedule, 'America/New_York', run)
      else cron.schedule(schedule, run, { name: `admin-stats-${kind}`, timezone: 'America/New_York', noOverlap: true })
    }
    logger.info('[cron] admin stats emails scheduled (Mon 8 AM, 1st 8 AM ET)')
  }

  if (insights.enabled && cron.validate(insights.schedule)) {
    cron.schedule(
      insights.schedule,
      async () => {
        try {
          const result = await trackScheduledJob('search-insights', () => processSearchInsights(insights.limit))
          logger.info({ data: result }, '[cron] search-insights done')
        } catch (err) {
          logger.error({ err }, '[cron] search-insights failed')
        }
      },
      { name: 'search-insights', timezone: insights.timezone, noOverlap: true },
    )
    logger.info({ data: { schedule: insights.schedule } }, '[cron] search-insights scheduled')
  } else {
    logger.info('[cron] search-insights disabled')
  }

  if (tagSweep.enabled) {
    if (cron.validate(tagSweep.schedule)) {
      cron.schedule(
        tagSweep.schedule,
        async () => {
          try {
            logger.info('[cron] lead-tag-sweep starting')
            const result = await trackScheduledJob('lead-tag-sweep', () => removeExpiredLeadTags(tagSweep.limit))
            logger.info({ data: result }, '[cron] lead-tag-sweep done')
          } catch (err) {
            logger.error({ err }, '[cron] lead-tag-sweep failed')
          }
        },
        {
          name: 'lead-tag-sweep',
          timezone: tagSweep.timezone,
          noOverlap: true,
        },
      )
      logger.info(
        {
          data: {
            schedule: tagSweep.schedule,
            timezone: tagSweep.timezone,
            limit: tagSweep.limit,
          },
        },
        '[cron] lead-tag-sweep scheduled',
      )
    } else {
      logger.error(
        { data: { schedule: tagSweep.schedule } },
        '[cron] invalid lead-tag-sweep schedule — not starting',
      )
    }
  } else {
    logger.info('[cron] lead-tag-sweep disabled')
  }

  // One club at a time, production only. A dev server warm stampedes Repliers
  // and the listings route then hangs. Local warming is the HTTP cron.
  if (process.env.NODE_ENV === 'production') {
    // Hourly, not every 15 min: the 15-min club cache expired between runs,
    // so every run re-fetched every club from Repliers whether or not anyone
    // visited. Visitors still refresh a club on demand after 15 minutes.
    cron.schedule(
      '5 * * * *',
      async () => {
        try {
          logger.info('[cron] club-listings-warm starting')
          const result = await trackScheduledJob('club-listings-warm', () => warmClubListings())
          logger.info(
            { data: { warmed: result.warmed, errors: result.errors, durationMs: result.durationMs } },
            '[cron] club-listings-warm done',
          )
        } catch (err) {
          logger.error({ err }, '[cron] club-listings-warm failed')
        }
      },
      { name: 'club-listings-warm', noOverlap: true },
    )
    logger.info('[cron] club-listings-warm scheduled hourly at :05')

    // Stored sold-homes index for the sold sitemap: recent sales once a day,
    // then a few older months each hour until it reaches 2016.
    cron.schedule(
      '50 * * * *',
      async () => {
        try {
          const result = await trackScheduledJob('sold-listing-index', () => runSoldListingIndexSync())
          logger.info(
            { data: { recent: result.recent, months: result.months.length, backfilledFrom: result.backfilledFrom, totalRows: result.totalRows, stoppedForSize: result.stoppedForSize } },
            '[cron] sold-listing-index done',
          )
        } catch (err) {
          logger.error({ err }, '[cron] sold-listing-index failed')
        }
      },
      { name: 'sold-listing-index', noOverlap: true },
    )
    logger.info('[cron] sold-listing-index scheduled hourly at :50')

    // Reverse prospecting: yesterday's new listings and price drops matched to
    // leads, 7:30 AM ET. Dry run unless REVERSE_PROSPECTING_LIVE=1.
    cron.schedule(
      '30 7 * * *',
      async () => {
        try {
          const result = await trackScheduledJob('reverse-prospecting', () => runReverseProspecting())
          logger.info({ data: result }, '[cron] reverse-prospecting done')
        } catch (err) {
          logger.error({ err }, '[cron] reverse-prospecting failed')
        }
      },
      { name: 'reverse-prospecting', timezone: 'America/New_York', noOverlap: true },
    )
    logger.info('[cron] reverse-prospecting scheduled daily at 7:30 AM ET')

    // Lead webhooks: send due deliveries and retries every minute.
    cron.schedule(
      '* * * * *',
      async () => {
        try {
          await processPendingDeliveries()
        } catch (err) {
          logger.error({ err }, '[cron] lead-webhooks failed')
        }
      },
      { name: 'lead-webhooks', noOverlap: true },
    )
    logger.info('[cron] lead-webhooks scheduled every minute')

    // Who to call: today's list with the default rules, 7:15 AM ET (reads only).
    cron.schedule(
      '15 7 * * *',
      async () => {
        try {
          const result = await trackScheduledJob('who-to-call', () => runWhoToCall())
          logger.info({ data: result.summary }, '[cron] who-to-call done')
        } catch (err) {
          logger.error({ err }, '[cron] who-to-call failed')
        }
      },
      { name: 'who-to-call', timezone: 'America/New_York', noOverlap: true },
    )
    logger.info('[cron] who-to-call scheduled daily at 7:15 AM ET')

    // /team roster follows the SureSend user list, nightly at midnight ET.
    cron.schedule(
      '0 0 * * *',
      async () => {
        try {
          const result = await trackScheduledJob('team-suresend-sync', () => syncTeamFromSureSend())
          logger.info({ data: { users: result.users, changes: result.changes.length } }, '[cron] team-suresend-sync done')
        } catch (err) {
          logger.error({ err }, '[cron] team-suresend-sync failed')
        }
      },
      { name: 'team-suresend-sync', timezone: 'America/New_York', noOverlap: true },
    )
    logger.info('[cron] team-suresend-sync scheduled nightly at midnight ET')

    // Neighborhood pages: new MLS spellings become suggestions, stats refresh.
    cron.schedule(
      '20 4 * * *',
      async () => {
        try {
          const result = await trackScheduledJob('neighborhood-pages-sync', () => syncAllNeighborhoodPages())
          logger.info({ data: { cities: Array.isArray(result) ? result.length : 0 } }, '[cron] neighborhood-pages-sync done')
        } catch (err) {
          logger.error({ err }, '[cron] neighborhood-pages-sync failed')
        }
      },
      { name: 'neighborhood-pages-sync', noOverlap: true },
    )
    logger.info('[cron] neighborhood-pages-sync scheduled daily at 4:20')

    // ZIP code hub: market numbers nightly; flood shares on Sundays.
    cron.schedule(
      '40 4 * * *',
      async () => {
        try {
          const hazards = new Date().getDay() === 0 || (await zipHazardsMissing())
          const result = await trackScheduledJob('zip-profiles-sync', () => syncZipProfiles({ hazards }))
          logger.info({ data: result }, '[cron] zip-profiles-sync done')
        } catch (err) {
          logger.error({ err }, '[cron] zip-profiles-sync failed')
        }
      },
      { name: 'zip-profiles-sync', noOverlap: true },
    )
    logger.info('[cron] zip-profiles-sync scheduled daily at 4:40 (flood on Sundays)')
    // First deploy: fill the hub once instead of waiting for 4:40.
    setTimeout(() => {
      void zipHazardsMissing()
        .then((missing) => (missing ? trackScheduledJob('zip-profiles-sync', () => syncZipProfiles({ hazards: true })) : null))
        .catch((err) => logger.error({ err }, '[cron] zip-profiles first fill failed'))
    }, 120_000)

    // "Homes picked for you": nightly, before the 6:30 AM saved-search digest.
    cron.schedule(
      '30 3 * * *',
      async () => {
        try {
          const result = await trackScheduledJob('auto-search', () => refreshRecentAutoSearches())
          logger.info(
            { data: { checked: result.checked, created: result.created, updated: result.updated, dryRun: result.dryRun } },
            '[cron] auto-search done',
          )
        } catch (err) {
          logger.error({ err }, '[cron] auto-search failed')
        }
      },
      { name: 'auto-search', timezone: 'America/New_York', noOverlap: true },
    )
    logger.info('[cron] auto-search scheduled 3:30 AM ET')
  }

  if (homeValue.enabled) {
    // Each day, every hour: each owner's due update goes out in their usual
    // hour (time set on Admin > Emails for owners without enough history).
    const expr = jobCron('homeValueUpdates', DEFAULT_EMAIL_SCHEDULES.homeValueUpdates)
    scheduleEmailJob('homeValueUpdates', 'home-value-updates', expr, homeValue.timezone, async () => {
      try {
        logger.info('[cron] home-value-updates starting')
        const bestHour = await defaultHour('homeValueUpdates')
        const result = await trackScheduledJob('home-value-updates', () => processDueHomeValueUpdates(homeValue.limit, { bestHour }))
        logger.info({ data: result }, '[cron] home-value-updates done')
      } catch (err) {
        logger.error({ err }, '[cron] home-value-updates failed')
      }
    })
    logger.info({ data: { schedule: expr, timezone: homeValue.timezone, limit: homeValue.limit } }, '[cron] home-value-updates scheduled')
  } else {
    logger.info('[cron] home-value-updates disabled')
  }

  // "FHF | ..." SureSend fields. Writes to live contacts, so it only runs
  // when LEAD_FIELD_SYNC_LIVE=1. Dry runs go through POST /cron/lead-field-sync.
  const fieldSync = config.cron.leadFieldSync
  if (fieldSync.live && cron.validate(fieldSync.schedule)) {
    cron.schedule(
      fieldSync.schedule,
      async () => {
        try {
          const result = await syncLeadFields({ live: true, limit: fieldSync.limit })
          const { samples: _samples, ...summary } = result
          logger.info({ data: summary }, '[cron] lead-field-sync done')
        } catch (err) {
          logger.error({ err }, '[cron] lead-field-sync failed')
        }
      },
      { name: 'lead-field-sync', noOverlap: true },
    )
    logger.info({ data: { schedule: fieldSync.schedule } }, '[cron] lead-field-sync scheduled (LIVE)')
  } else {
    logger.info('[cron] lead-field-sync not live')
  }

  // Send times saved on Admin > Emails replace the built-in ones above.
  onEmailSchedulesChange((s) => void applyEmailSchedules(s, logger).catch((err) => logger.error({ err }, '[cron] email reschedule failed')))
  void storedEmailSchedules()
    .then((s) => (s ? applyEmailSchedules(s, logger) : undefined))
    .catch((err) => logger.error({ err }, '[cron] could not read email send times'))

  if (!digest.enabled) {
    logger.info('[cron] saved-search-digest disabled')
    return
  }

  if (!cron.validate(digest.schedule)) {
    logger.error(
      { data: { schedule: digest.schedule } },
      '[cron] invalid saved-search-digest schedule — not starting',
    )
    return
  }

  cron.schedule(
    digest.schedule,
    async () => {
      try {
        logger.info('[cron] saved-search-digest starting')
        const result = await trackScheduledJob('saved-search-digest', () =>
          siteSavedSearchDigestService.processAllDueDigests(digest.limit),
        )
        logger.info({ data: result }, '[cron] saved-search-digest done')
      } catch (err) {
        logger.error({ err }, '[cron] saved-search-digest failed')
      }
    },
    {
      name: 'saved-search-digest',
      timezone: digest.timezone,
      noOverlap: true,
    },
  )

  logger.info(
    {
      data: {
        schedule: digest.schedule,
        timezone: digest.timezone,
        limit: digest.limit,
      },
    },
    '[cron] saved-search-digest scheduled',
  )
}
