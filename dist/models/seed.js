import { OrganizationModel } from './Organization.js';
import { SeoMetaTemplateModel, DEFAULT_SEO_TEMPLATES } from './SeoMetaTemplate.js';
import { AdminSettingModel } from './AdminSetting.js';
export async function seedDatabase() {
    const orgCount = await OrganizationModel.countDocuments();
    if (orgCount === 0) {
        await OrganizationModel.create({
            name: 'Default Organization',
            slug: 'default',
            plan: 'enterprise',
            status: 'active',
            primaryDomain: 'localhost',
            settings: {},
            primaryColor: '#1976d2',
            secondaryColor: '#dc004e',
        });
        console.log('[Seed] Default organization created');
    }
    const templateCount = await SeoMetaTemplateModel.countDocuments();
    if (templateCount === 0) {
        await SeoMetaTemplateModel.insertMany(DEFAULT_SEO_TEMPLATES.map((t) => ({
            ...t,
            enabled: true,
            updatedAt: new Date(),
        })));
        console.log('[Seed] SEO meta templates created');
    }
    const settingCount = await AdminSettingModel.countDocuments();
    if (settingCount === 0) {
        await AdminSettingModel.insertMany([
            {
                key: 'ppc_registration_required',
                value: { enabled: true, sources: ['ppc', 'cpc', 'paid'], viewThreshold: 1 },
                description: 'Force registration on first property view for paid traffic sources',
            },
            {
                key: 'organic_registration_optional',
                value: { enabled: true, viewThreshold: 4 },
                description: 'Show optional registration modal for organic traffic after 4th property view',
            },
            {
                key: 'search_area',
                value: {
                    zones: [],
                    bounds: { minLng: -81.2, maxLng: -79.9, minLat: 25.05, maxLat: 27.65 },
                    selectedCounties: [
                        'Miami-Dade',
                        'Broward',
                        'Palm Beach',
                        'Martin',
                        'St Johns',
                        'Washington',
                    ],
                    selectedCities: [],
                },
                description: 'Admin-configured geographic search area (counties and cities)',
            },
        ]);
        console.log('[Seed] Admin settings created');
    }
}
//# sourceMappingURL=seed.js.map