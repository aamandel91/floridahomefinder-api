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
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { TeamMemberModel } from '../models/TeamMember.js';
const here = dirname(fileURLToPath(import.meta.url));
const roster = JSON.parse(readFileSync(resolve(here, 'data/teamRoster.json'), 'utf8'));
const uri = process.env.MONGODB_URI;
if (!uri) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
}
await mongoose.connect(uri);
let upserted = 0;
for (const member of roster) {
    const slug = String(member.slug);
    await TeamMemberModel.updateOne({ slug }, {
        $set: {
            tenantScope: member.tenant_scope,
            slug,
            fullName: member.full_name,
            title: member.title,
            licenseNumber: member.license_number ?? '',
            headshotUrl: member.headshot_url ?? null,
            bio: member.bio ?? null,
            phoneE164: member.phone_e164 ?? null,
            email: member.email ?? null,
            languages: member.languages ?? [],
            serviceAreaCitySlugs: member.service_area_city_slugs ?? [],
            clubSlugs: member.club_slugs ?? [],
            socialLinks: member.social_links ?? {},
            repliersAgentIds: member.repliers_agent_ids ?? [],
            sortOrder: member.sort_order ?? 0,
            active: member.active !== false,
        },
    }, { upsert: true });
    upserted += 1;
}
const active = await TeamMemberModel.countDocuments({ active: true });
console.log(`Upserted ${upserted} team members. Active roster: ${active}.`);
await mongoose.disconnect();
//# sourceMappingURL=seedTeamMembers.js.map