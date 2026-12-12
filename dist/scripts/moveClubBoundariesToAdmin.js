/**
 * Store the former hard-coded PGA National outline on the club record when
 * admin has not drawn one. Boca West already has an admin polygon; the old
 * code rectangle is not written back.
 *
 * Run: node --import tsx/esm src/scripts/moveClubBoundariesToAdmin.ts
 */
import dns from 'node:dns';
import 'dotenv/config';
import mongoose from 'mongoose';
import { ClubModel } from '../models/Club.js';
import { clubExcludePreset, outerRings } from '../lib/clubBoundary.js';
dns.setServers(['8.8.8.8', '1.1.1.1']);
/** [lng, lat]. Used only when the club record has no ring. */
const FALLBACK_RINGS = {
    'pga-national': [
        [-80.1405, 26.8382],
        [-80.1985, 26.8382],
        [-80.145, 26.809],
        [-80.1405, 26.8382],
    ],
};
async function main() {
    const uri = process.env.MONGODB_URI;
    if (!uri)
        throw new Error('MONGODB_URI is not set');
    await mongoose.connect(uri);
    const admiralsExclude = clubExcludePreset('admirals-cove');
    if (admiralsExclude) {
        await ClubModel.updateOne({ slug: 'admirals-cove' }, { $set: { excludeBoundary: admiralsExclude } });
        console.log('admirals-cove: Moores Landing exclude refreshed on the club');
    }
    for (const [slug, ring] of Object.entries(FALLBACK_RINGS)) {
        const club = await ClubModel.findOne({ slug }).lean();
        if (!club) {
            console.log(`${slug}: not in the database`);
            continue;
        }
        const stored = outerRings(club.repliersFilters?.map).length > 0 ||
            outerRings(club.boundary).length > 0;
        if (stored) {
            console.log(`${slug}: admin boundary kept`);
            continue;
        }
        await ClubModel.updateOne({ slug }, { $set: { boundary: [ring] } });
        console.log(`${slug}: boundary saved on the club`);
    }
    await mongoose.disconnect();
}
main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
//# sourceMappingURL=moveClubBoundariesToAdmin.js.map