/**
 * Compare club stats active count vs listings pin sweep for one or more slugs.
 * Run: node --import tsx/esm src/scripts/verifyClubActiveInventory.ts boca-west-country-club
 */
import { findPublishedClubBySlug } from '../lib/findPublishedClubBySlug.js';
import { loadClubMarketInventory } from '../lib/clubMarketFromListings.js';
async function main() {
    const slugs = process.argv.slice(2).length
        ? process.argv.slice(2)
        : ['boca-west-country-club', 'ballenisles-country-club'];
    for (const slug of slugs) {
        const club = await findPublishedClubBySlug(slug);
        if (!club) {
            console.log(`${slug}: club not found`);
            continue;
        }
        const { active, sold } = await loadClubMarketInventory(club);
        const sold12 = sold.filter((row) => {
            const timestamps = row.timestamps;
            const closed = timestamps?.closedDate;
            if (!closed)
                return false;
            const d = new Date(closed);
            const yearAgo = new Date();
            yearAgo.setFullYear(yearAgo.getFullYear() - 1);
            return d >= yearAgo;
        }).length;
        const pace = sold12 / 12;
        const moi = pace > 0 ? (active.length / pace).toFixed(1) : 'n/a';
        console.log(JSON.stringify({
            slug,
            activeCount: active.length,
            soldTrailing12: sold12,
            soldPerMonth: pace.toFixed(1),
            monthsOfSupply: moi,
            activePagesNeeded: Math.ceil(active.length / 100),
        }, null, 2));
    }
    process.exit(0);
}
main().catch((err) => {
    console.error(err);
    process.exit(1);
});
//# sourceMappingURL=verifyClubActiveInventory.js.map