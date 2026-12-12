import 'dotenv/config';
import mongoose from 'mongoose';
import { AreaModel } from '../models/Area.js';
const AREAS = [
    {
        name: 'Boca Raton',
        slug: 'boca-raton',
        // FLAG(sierra-do-not-migrate): Sierra city CMS copy — do not use as-is.
        // Bad claims: "23 miles of coastline"; "nation's #1-ranked" club; "PGA Tour" wording.
        // FLAG(unsourced-claim): "One of South Florida's most prestigious communities" /
        // "unparalleled lifestyle" — remove/replace when replacement copy arrives.
        description: 'One of South Florida\'s most prestigious communities, Boca Raton is renowned for its world-class country clubs, pristine beaches, upscale shopping, and luxury real estate. From gated golf estates to oceanfront condos, Boca Raton offers an unparalleled lifestyle.',
        imageUrl: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?w=1200&q=80&auto=format&fit=crop',
        features: [
            'Golf Course',
            'Tennis Courts',
            'Pickleball Courts',
            'Resort-Style Pool',
            'Fitness Center',
            'Clubhouse',
            'Restaurant & Bar',
            'Spa & Wellness',
            'Marina / Boat Slips',
            'Security Gate',
            'Walking & Biking Trails',
            'Concierge Services',
        ],
        repliersFilters: {
            city: ['Boca Raton'],
        },
        featured: true,
        orderIndex: 0,
        status: 'published',
        metaTitle: 'Boca Raton Real Estate | Luxury Homes & Country Clubs',
        metaDescription: 'Explore luxury homes, golf communities, and country clubs in Boca Raton, FL. Browse the latest listings updated in real time.',
    },
    {
        name: 'Palm Beach Gardens',
        slug: 'palm-beach-gardens',
        // FLAG(unsourced-claim): remove/replace — was "the golf capital of Florida"
        // (awaiting replacement copy).
        description: 'Palm Beach Gardens is home to PGA National and dozens of private clubs. With planned communities, schools, and a vibrant dining scene, it attracts families and retirees seeking an active, resort-style lifestyle.',
        imageUrl: 'https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=1200&q=80&auto=format&fit=crop',
        features: [
            'Golf Course',
            'Tennis & Pickleball',
            'Resort Pool & Lap Pool',
            'Fitness Center',
            'Clubhouse & Dining',
            'Dog Park',
            'Gated Community',
            'Walking Trails',
            'Sports Courts',
            'Kids Recreation Area',
        ],
        repliersFilters: {
            city: ['Palm Beach Gardens'],
        },
        featured: true,
        orderIndex: 1,
        status: 'published',
        metaTitle: 'Palm Beach Gardens Real Estate | Golf Communities & Homes',
        metaDescription: 'Find homes in Palm Beach Gardens, FL. Browse golf communities, gated neighborhoods, and luxury real estate near PGA National.',
    },
    {
        name: 'Coral Springs',
        slug: 'coral-springs',
        // FLAG(sierra-do-not-migrate): Sierra city CMS copy — do not use as-is.
        // Bad claims: Heron Bay "championship golf course"; Turtle Run "eastern Coral Springs"
        // (it is western); Miami listed as both ~30 and ~45 minutes away.
        description: 'Coral Springs is a master-planned city in Broward County celebrated for its family-friendly neighborhoods, top-rated schools, and abundant parks. With a mix of gated communities, golf courses, and country clubs, it offers exceptional value for families and active adults.',
        imageUrl: 'https://images.unsplash.com/photo-1560518883-ce09059eeffa?w=1200&q=80&auto=format&fit=crop',
        features: [
            'Golf Course',
            'Tennis Courts',
            'Community Pool',
            'Fitness Center',
            'Clubhouse',
            'Playground & Parks',
            'Basketball Courts',
            'Security Gate',
            'Walking Trails',
            'Community Events',
        ],
        repliersFilters: {
            city: ['Coral Springs'],
        },
        featured: true,
        orderIndex: 2,
        status: 'published',
        metaTitle: 'Coral Springs Real Estate | Homes, Golf & Gated Communities',
        metaDescription: 'Search homes for sale in Coral Springs, FL. Discover gated communities, golf estates, and family-friendly neighborhoods in Broward County.',
    },
];
async function seed() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        throw new Error('MONGODB_URI is not set in environment variables');
    }
    console.log('Connecting to MongoDB…');
    await mongoose.connect(uri);
    console.log('Connected.');
    for (const area of AREAS) {
        const existing = await AreaModel.findOne({ slug: area.slug });
        if (existing) {
            console.log(`  ↳ Updating existing area: ${area.name}`);
            await AreaModel.findOneAndUpdate({ slug: area.slug }, { $set: area }, { new: true });
        }
        else {
            console.log(`  ↳ Creating new area: ${area.name}`);
            await AreaModel.create(area);
        }
    }
    console.log('\nDone seeding areas.');
    await mongoose.disconnect();
}
seed().catch((err) => {
    console.error(err);
    process.exit(1);
});
//# sourceMappingURL=seedAreas.js.map