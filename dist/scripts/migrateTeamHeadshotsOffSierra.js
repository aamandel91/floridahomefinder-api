/**
 * Rewrite team headshots still pointing at Sierra (assets.site-static.com)
 * to self-hosted files under the frontend public/images/team/ tree.
 *
 * Run after deploying the matching frontend assets:
 *   npx tsx src/scripts/migrateTeamHeadshotsOffSierra.ts
 * Or: npm run migrate:team-headshots
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { TeamMemberModel } from '../models/TeamMember.js';
const SIERRA_TO_LOCAL = {
    'https://assets.site-static.com/agentsitephotos/1805/agent_1604_01_lrg.jpg': '/images/team/andy-mandel.jpg',
    'https://assets.site-static.com/agentsitephotos/1805/agent_9676_lrg.jpg': '/images/team/stanley-eugene.jpg',
};
const uri = process.env.MONGODB_URI;
if (!uri) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
}
await mongoose.connect(uri);
let updated = 0;
for (const [from, to] of Object.entries(SIERRA_TO_LOCAL)) {
    const result = await TeamMemberModel.updateMany({ headshotUrl: from }, { $set: { headshotUrl: to } });
    if (result.modifiedCount > 0) {
        console.log(`Updated ${result.modifiedCount} row(s): ${from} → ${to}`);
        updated += result.modifiedCount;
    }
}
const leftover = await TeamMemberModel.countDocuments({
    headshotUrl: /site-static\.com|sierrastatic\.com/i,
});
if (leftover > 0) {
    console.warn(`Warning: ${leftover} team member(s) still reference Sierra CDN headshots.`);
}
console.log(`Done. Rewrote ${updated} headshot URL(s).`);
await mongoose.disconnect();
//# sourceMappingURL=migrateTeamHeadshotsOffSierra.js.map