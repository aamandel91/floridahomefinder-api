/**
 * Club market numbers from the same homes the club listings endpoint shows.
 *
 * One active search and one sold search (paged only when a club has more than
 * 100 rows). Both go through listingsService, so a club page that already
 * loaded active listings shares that Redis entry instead of calling Repliers
 * again. Extra pages are cached with the search, and the finished dashboard
 * is cached by StatsService.
 */
import { effectiveClubBoundary, filterListingsToClubBoundary, resolveClubExcludeBoundary, } from './clubBoundary.js';
import { excludeNeighborhoodPatterns, excludeZips, withCorrectedNeighborhoods, } from './clubListingCorrections.js';
import { dedupeListingsByAddress } from './listingAddressDedup.js';
import { isClubHomeListing, withClubSaleHomeClassFilters } from './clubHomeInventory.js';
const PAGE_SIZE = 100;
/** Paged sweep cap — matches club listings pin sweep (clubs >300 actives are rare). */
const MAX_ACTIVE_PAGES = 4;
/** 24 months of closings. Page 2+ is cached, not repeated on every page view. */
const MAX_SOLD_PAGES = 4;
export async function loadClubMarketInventory(club) {
    const { listingsService } = await import('../services/instances.js');
    const { buildRepliersParams, isClubListingRow } = await import('../routes/clubs.js');
    const boundary = effectiveClubBoundary(club);
    const filters = withClubSaleHomeClassFilters(withCorrectedNeighborhoods(club.slug, {
        ...(club.repliersFilters ?? {}),
    }));
    const postFilter = {
        boundary,
        excludeBoundary: resolveClubExcludeBoundary(club),
        excludeNeighborhoods: excludeNeighborhoodPatterns(club.slug),
        excludeZips: excludeZips(club.slug),
    };
    const search = (params) => listingsService.search(params);
    const collect = async (listingStatus, maxPages, extra) => {
        const base = {
            ...buildRepliersParams({ ...filters, listingStatus }, { resultsPerPage: PAGE_SIZE, boundary }),
            ...extra,
        };
        const rows = [];
        let page = 1;
        let numPages = 1;
        while (page <= numPages && page <= maxPages) {
            const result = await search(page === 1 ? base : { ...base, pageNum: page });
            const batch = result?.listings ?? [];
            numPages = Number(result?.numPages ?? 1) || 1;
            if (!batch.length)
                break;
            const filtered = filterListingsToClubBoundary(batch, postFilter);
            for (const row of filtered.listings) {
                if (isClubListingRow(row, listingStatus) &&
                    isClubHomeListing(row)) {
                    rows.push(row);
                }
            }
            page += 1;
        }
        return dedupeListingsByAddress(rows);
    };
    // Same sold query as /clubs/slug/:slug/listings?listingStatus=sold (no date
    // filter). The 12- and 24-month windows are applied in computeClubMarket.
    const [active, sold] = await Promise.all([
        collect('active', MAX_ACTIVE_PAGES),
        collect('sold', MAX_SOLD_PAGES),
    ]);
    return { active, sold };
}
export function computeClubMarket(input) {
    const now = input.now ?? new Date();
    const currentStart = addDays(now, -365);
    const priorStart = addDays(now, -730);
    const newCurrentStart = addDays(now, -30);
    const newPriorStart = addDays(now, -60);
    const active = input.active;
    const soldCurrent = input.sold.filter((row) => inRange(closedAt(row), currentStart, now));
    const soldPrior = input.sold.filter((row) => inRange(closedAt(row), priorStart, currentStart));
    const listPrices = nums(active.map((row) => money(row.listPrice)));
    const medianList = median(listPrices);
    const avgListPsf = average(positive(active.map(listPsf)));
    const soldPrices = nums(soldCurrent.map((row) => money(row.soldPrice)));
    const soldPricesPrior = nums(soldPrior.map((row) => money(row.soldPrice)));
    const medianSold = median(soldPrices);
    const medianSoldPrior = median(soldPricesPrior);
    const doms = nums(soldCurrent.map((row) => cumulativeDom(row)));
    const domsPrior = nums(soldPrior.map((row) => cumulativeDom(row)));
    let above = 0;
    let below = 0;
    let compared = 0;
    const saleToListRatios = [];
    for (const row of soldCurrent) {
        const soldPrice = money(row.soldPrice);
        const listPrice = money(row.listPrice);
        if (soldPrice == null || listPrice == null || listPrice <= 0 || soldPrice <= 0)
            continue;
        compared += 1;
        saleToListRatios.push((soldPrice / listPrice) * 100);
        if (soldPrice > listPrice)
            above += 1;
        else if (soldPrice < listPrice)
            below += 1;
    }
    const saleToList = saleToListRatios.length ? round1(average(saleToListRatios)) : null;
    const newKeys = new Set();
    const newPriorKeys = new Set();
    for (const row of [...active, ...input.sold]) {
        const listed = listedAt(row);
        if (!listed)
            continue;
        const key = String(row.mlsNumber ?? '') || `${listed.getTime()}`;
        if (inRange(listed, newCurrentStart, now))
            newKeys.add(key);
        else if (inRange(listed, newPriorStart, newCurrentStart))
            newPriorKeys.add(key);
    }
    const sold12 = soldCurrent.length;
    const soldPrior12 = soldPrior.length;
    const pace = sold12 > 0 ? sold12 / 12 : null;
    const pacePrior = soldPrior12 > 0 ? soldPrior12 / 12 : null;
    const activeCount = active.length;
    const timeline = buildTimeline(input.sold, active, now);
    return {
        activeCount,
        medianListPrice: roundMoney(medianList),
        avgListPsf: roundMoney(avgListPsf),
        sold12,
        soldPrior12,
        medianSold: roundMoney(medianSold),
        medianSoldPrior: roundMoney(medianSoldPrior),
        avgDom: roundMoney(average(doms)),
        avgDomPrior: roundMoney(average(domsPrior)),
        avgSoldPsf: roundMoney(average(positive(soldCurrent.map(soldPsf)))),
        avgSoldPsfPrior: roundMoney(average(positive(soldPrior.map(soldPsf)))),
        dollarVolume: roundMoney(soldPrices.length ? soldPrices.reduce((a, b) => a + b, 0) : null),
        dollarVolumePrior: roundMoney(soldPricesPrior.length ? soldPricesPrior.reduce((a, b) => a + b, 0) : null),
        saleToList,
        aboveAskingPct: compared ? round1((above / compared) * 100) : null,
        belowAskingPct: compared ? round1((below / compared) * 100) : null,
        newListings: newKeys.size,
        newListingsPrior: newPriorKeys.size,
        soldPerMonth: pace != null ? round1(pace) : null,
        soldPerMonthPrior: pacePrior != null ? round1(pacePrior) : null,
        moi: pace != null && pace > 0 ? round1(activeCount / pace) : null,
        moiPrior: pacePrior != null && pacePrior > 0 ? round1(activeCount / pacePrior) : null,
        absorption: activeCount > 0 && pace != null ? round1((pace / activeCount) * 100) : null,
        absorptionPrior: activeCount > 0 && pacePrior != null ? round1((pacePrior / activeCount) * 100) : null,
        priceTrend: timelineTrend(timeline, now, 0),
        priceTrendPrior: timelineTrend(timeline, now, 3),
        timeline,
    };
}
/**
 * Days from the original listing entry (fallback: list date) to the closing
 * date (fallback: sold date). Repliers `daysOnMarket` is days since the last
 * status change, which is a handful of days on a lot of closed clubs.
 */
export function cumulativeDom(row) {
    const start = listedAt(row);
    const end = closedAt(row);
    if (!start || !end)
        return null;
    const days = Math.round((utcDay(end) - utcDay(start)) / 86_400_000);
    if (!Number.isFinite(days) || days < 0 || days > 3650)
        return null;
    return days;
}
function buildTimeline(sold, active, now) {
    const months = [];
    for (let i = 23; i >= 0; i--) {
        const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        const key = monthKey(cursor);
        const inMonth = sold.filter((row) => {
            const closed = closedAt(row);
            return closed ? monthKey(closed) === key : false;
        });
        const listed = [...active, ...sold].filter((row) => {
            const listedOn = listedAt(row);
            return listedOn ? monthKey(listedOn) === key : false;
        });
        const prices = nums(inMonth.map((row) => money(row.soldPrice)));
        months.push({
            month: key,
            newListings: listed.length,
            soldCount: inMonth.length,
            medianSoldPrice: roundMoney(median(prices)),
            avgDom: roundMoney(average(nums(inMonth.map(cumulativeDom)))),
            soldPriceSqft: roundMoney(average(positive(inMonth.map(soldPsf)))),
        });
    }
    return months;
}
/** Average of monthly medians for a 3-month block. offset 0 = last 3 complete months. */
function timelineTrend(timeline, now, offset) {
    const complete = timeline.filter((month) => month.month < monthKey(now));
    const slice = complete.slice(-(3 + offset), offset === 0 ? undefined : -offset);
    const medians = slice
        .map((month) => month.medianSoldPrice)
        .filter((n) => n != null && n > 0);
    const value = average(medians);
    return value != null ? Math.round(value) : null;
}
function listedAt(row) {
    const timestamps = row.timestamps;
    return parseDate(timestamps?.listingEntryDate) ?? parseDate(row.listDate);
}
function closedAt(row) {
    const timestamps = row.timestamps;
    return parseDate(timestamps?.closedDate) ?? parseDate(row.soldDate);
}
function listPsf(row) {
    return pricePerSqft(money(row.listPrice), sqftOf(row));
}
function soldPsf(row) {
    return pricePerSqft(money(row.soldPrice), sqftOf(row));
}
function pricePerSqft(price, sqft) {
    if (price == null || sqft == null || price <= 0 || sqft <= 100)
        return null;
    return price / sqft;
}
function sqftOf(row) {
    const details = row.details;
    return money(details?.sqft);
}
function money(value) {
    const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    return Number.isFinite(n) ? n : null;
}
function parseDate(value) {
    if (typeof value !== 'string' || !value)
        return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}
function utcDay(date) {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
function addDays(date, days) {
    return new Date(date.getTime() + days * 86_400_000);
}
function inRange(date, start, end) {
    if (!date)
        return false;
    const t = date.getTime();
    return t >= start.getTime() && t < end.getTime();
}
function monthKey(date) {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
function nums(values) {
    return values.filter((n) => n != null && Number.isFinite(n) && n >= 0);
}
function positive(values) {
    return values.filter((n) => n != null && n > 0);
}
function median(values) {
    if (!values.length)
        return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function average(values) {
    if (!values.length)
        return null;
    return values.reduce((sum, n) => sum + n, 0) / values.length;
}
function round1(n) {
    return Math.round(n * 10) / 10;
}
function roundMoney(n) {
    return n == null ? null : Math.round(n);
}
//# sourceMappingURL=clubMarketFromListings.js.map