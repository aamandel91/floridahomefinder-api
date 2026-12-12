import { type ITeamMember, type TeamTenantScope } from '../models/TeamMember.js';
declare const router: import("express-serve-static-core").Router;
export declare function formatTeamMember(doc: ITeamMember | Record<string, unknown>): {
    id: string;
    tenant_scope: TeamTenantScope;
    slug: string;
    full_name: string;
    title: string;
    license_number: string;
    headshot_url: string;
    bio: string;
    phone_e164: string;
    email: string;
    languages: string[];
    service_area_city_slugs: string[];
    club_slugs: string[];
    social_links: Record<string, string>;
    repliers_agent_ids: string[];
    sort_order: number;
    active: boolean;
    updated_at: string;
};
export default router;
//# sourceMappingURL=team.d.ts.map