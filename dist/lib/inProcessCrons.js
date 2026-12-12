/**
 * In-process cron schedules for the backend web service.
 * Runs inside the same Render service as the HTTP server (no separate Cron Job).
 */
import cron from 'node-cron';
import { siteSavedSearchDigestService } from '../services/instances.js';
import { removeExpiredLeadTags } from '../services/leadTags.js';
import { processDueHomeValueUpdates } from '../services/homeValueSubscription.js';
import { warmClubListings } from './warmClubListings.js';
export function startInProcessCrons(config, logger) {
    const digest = config.cron.savedSearchDigest;
    const tagSweep = config.cron.leadTagSweep;
    const homeValue = config.cron.homeValueUpdates;
    if (tagSweep.enabled) {
        if (cron.validate(tagSweep.schedule)) {
            cron.schedule(tagSweep.schedule, async () => {
                try {
                    logger.info('[cron] lead-tag-sweep starting');
                    const result = await removeExpiredLeadTags(tagSweep.limit);
                    logger.info({ data: result }, '[cron] lead-tag-sweep done');
                }
                catch (err) {
                    logger.error({ err }, '[cron] lead-tag-sweep failed');
                }
            }, {
                name: 'lead-tag-sweep',
                timezone: tagSweep.timezone,
                noOverlap: true,
            });
            logger.info({
                data: {
                    schedule: tagSweep.schedule,
                    timezone: tagSweep.timezone,
                    limit: tagSweep.limit,
                },
            }, '[cron] lead-tag-sweep scheduled');
        }
        else {
            logger.error({ data: { schedule: tagSweep.schedule } }, '[cron] invalid lead-tag-sweep schedule — not starting');
        }
    }
    else {
        logger.info('[cron] lead-tag-sweep disabled');
    }
    // One club at a time, production only. A dev server warm stampedes Repliers
    // and the listings route then hangs. Local warming is the HTTP cron.
    if (process.env.NODE_ENV === 'production') {
        cron.schedule('*/15 * * * *', async () => {
            try {
                logger.info('[cron] club-listings-warm starting');
                const result = await warmClubListings();
                logger.info({ data: { warmed: result.warmed, errors: result.errors, durationMs: result.durationMs } }, '[cron] club-listings-warm done');
            }
            catch (err) {
                logger.error({ err }, '[cron] club-listings-warm failed');
            }
        }, { name: 'club-listings-warm', noOverlap: true });
        logger.info('[cron] club-listings-warm scheduled every 15 minutes');
    }
    if (homeValue.enabled) {
        if (cron.validate(homeValue.schedule)) {
            cron.schedule(homeValue.schedule, async () => {
                try {
                    logger.info('[cron] home-value-updates starting');
                    const result = await processDueHomeValueUpdates(homeValue.limit);
                    logger.info({ data: result }, '[cron] home-value-updates done');
                }
                catch (err) {
                    logger.error({ err }, '[cron] home-value-updates failed');
                }
            }, {
                name: 'home-value-updates',
                timezone: homeValue.timezone,
                noOverlap: true,
            });
            logger.info({
                data: {
                    schedule: homeValue.schedule,
                    timezone: homeValue.timezone,
                    limit: homeValue.limit,
                },
            }, '[cron] home-value-updates scheduled');
        }
        else {
            logger.error({ data: { schedule: homeValue.schedule } }, '[cron] invalid home-value-updates schedule — not starting');
        }
    }
    else {
        logger.info('[cron] home-value-updates disabled');
    }
    if (!digest.enabled) {
        logger.info('[cron] saved-search-digest disabled');
        return;
    }
    if (!cron.validate(digest.schedule)) {
        logger.error({ data: { schedule: digest.schedule } }, '[cron] invalid saved-search-digest schedule — not starting');
        return;
    }
    cron.schedule(digest.schedule, async () => {
        try {
            logger.info('[cron] saved-search-digest starting');
            const result = await siteSavedSearchDigestService.processDueDigests(digest.limit);
            logger.info({ data: result }, '[cron] saved-search-digest done');
        }
        catch (err) {
            logger.error({ err }, '[cron] saved-search-digest failed');
        }
    }, {
        name: 'saved-search-digest',
        timezone: digest.timezone,
        noOverlap: true,
    });
    logger.info({
        data: {
            schedule: digest.schedule,
            timezone: digest.timezone,
            limit: digest.limit,
        },
    }, '[cron] saved-search-digest scheduled');
}
//# sourceMappingURL=inProcessCrons.js.map