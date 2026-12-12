/**
 * Upsert the published Mandel Team roster into team members.
 *
 * Source: the public agent directory at floridahomefinder.com/agents.
 * Headshots are self-hosted under the frontend public/images/team/ tree
 * (not Sierra assets.site-static.com). Profiles without a headshot and a
 * 150-word bio stay on the roster but remain noindex (see frontend isIndexWorthy).
 *
 * Run: npm run seed:team
 * Existing Sierra URLs: npm run migrate:team-headshots
 */
import 'dotenv/config';
//# sourceMappingURL=seedTeamMembers.d.ts.map