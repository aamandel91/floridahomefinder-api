import 'dotenv/config';
import mongoose from 'mongoose';
import { ClubModel } from '../models/Club.js';
import { AreaModel } from '../models/Area.js';
const CLUBS_BY_AREA_SLUG = {
    'boca-raton': [
        {
            name: 'Boca West Country Club',
            slug: 'boca-west-country-club',
            // FLAG(unsourced-claim): remove/replace — was "one of the largest private
            // residential country clubs in the United States" (awaiting replacement copy).
            description: 'Boca West offers four championship golf courses, 27 tennis courts, two clubhouses, and a full-service spa. Residents enjoy a full resort lifestyle.',
            imageUrl: 'https://images.unsplash.com/photo-1587174486073-ae5e5cff23aa?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Tennis Courts', 'Pickleball Courts', 'Resort-Style Pool', 'Fitness Center', 'Clubhouse', 'Restaurant & Bar', 'Spa & Wellness'],
            // Club boundary ([lng, lat] ring) — without it this club fell back to
            // the bare Boca Raton city filter and showed city-wide listings/stats.
            // Perimeter: Glades Rd (N, west portion), Jog Rd (E), Turnpike (W);
            // the NE step at [-80.160, 26.383] keeps Woodfield Hunt Club out.
            boundary: [[
                    [-80.1705, 26.369],
                    [-80.1461, 26.369],
                    [-80.1461, 26.383],
                    [-80.16, 26.3835],
                    [-80.16, 26.394],
                    [-80.1705, 26.394],
                    [-80.1705, 26.369],
                ]],
            repliersFilters: { city: ['Boca Raton'] },
            featured: true,
            orderIndex: 0,
            status: 'published',
            metaTitle: 'Boca West Country Club Homes for Sale',
            // FLAG(unsourced-claim): "premier" / "world-class" — awaiting replacement copy.
            metaDescription: 'Browse homes for sale inside Boca West Country Club, with four golf courses and resort amenities in Boca Raton.',
        },
        {
            name: 'Woodfield Country Club',
            slug: 'woodfield-country-club',
            description: 'Woodfield Country Club is an exclusive gated community featuring a Tom Fazio-designed championship golf course, multiple pools, tennis & pickleball, and a stunning clubhouse. Known for its strong community spirit and top-rated Boca school district.',
            imageUrl: 'https://images.unsplash.com/photo-1535131749006-b7f58c99034b?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Tennis Courts', 'Pickleball Courts', 'Resort-Style Pool', 'Fitness Center', 'Clubhouse', 'Restaurant & Bar', 'Security Gate'],
            repliersFilters: { city: ['Boca Raton'], neighborhood: ['KENSINGTON AT WOODFIELD COUNTRY CLUB'] },
            featured: true,
            orderIndex: 1,
            status: 'published',
            metaTitle: 'Woodfield Country Club Homes for Sale | Boca Raton',
            metaDescription: 'Explore luxury homes in Woodfield Country Club, Boca Raton, a gated golf community with a Tom Fazio course, pools, and top-rated schools.',
        },
        {
            name: 'St. Andrews Country Club',
            slug: 'st-andrews-country-club',
            // FLAG(unsourced-claim): "widely regarded as one of Florida's finest private clubs"
            // — remove/replace when replacement copy arrives.
            description: 'St. Andrews Country Club is synonymous with luxury living in Boca Raton. With two championship golf courses, a spectacular 90,000 sq ft clubhouse, and an unrivaled array of dining and social events, it is widely regarded as one of Florida\'s finest private clubs.',
            imageUrl: 'https://images.unsplash.com/photo-1593111774240-d529f12cf4bb?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Tennis Courts', 'Resort-Style Pool', 'Fitness Center', 'Clubhouse', 'Restaurant & Bar', 'Spa & Wellness', 'Security Gate', 'Concierge Services'],
            repliersFilters: { city: ['Boca Raton'] },
            featured: false,
            orderIndex: 2,
            status: 'published',
            metaTitle: 'St. Andrews Country Club Real Estate | Boca Raton',
            // FLAG(unsourced-claim): "one of Florida's most prestigious private clubs".
            metaDescription: 'Discover luxury homes at St. Andrews Country Club in Boca Raton, home to two championship golf courses and one of Florida\'s most prestigious private clubs.',
        },
    ],
    'palm-beach-gardens': [
        {
            name: 'PGA National Resort & Spa',
            slug: 'pga-national',
            // FLAG(unsourced-claim): remove/replace — was "one of the most celebrated
            // golf destinations in the world" and outdated "home to the Honda Classic"
            // (event is now the Cognizant Classic); awaiting replacement copy.
            description: 'PGA National features five championship courses. Residents enjoy a full-service resort experience including multiple pools, spa, tennis, and direct access to the Champion Course.',
            imageUrl: 'https://images.unsplash.com/photo-1571902943202-507ec2618e8f?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Tennis & Pickleball', 'Resort Pool & Lap Pool', 'Fitness Center', 'Clubhouse & Dining', 'Gated Community', 'Walking Trails'],
            // South of PGA Boulevard, west of the Turnpike, east of the Beeline.
            // Admin can redraw this; nothing in code replaces it.
            boundary: [[
                    [-80.1405, 26.8382],
                    [-80.1985, 26.8382],
                    [-80.145, 26.809],
                    [-80.1405, 26.8382],
                ]],
            repliersFilters: {
                city: ['Palm Beach Gardens'],
                neighborhood: [
                    'PGA NATIONAL GOLF CLUB ESTATES 1',
                    'PGA RESORT COMMUNITY 3',
                    'PGA RESORT COMMUNITY 4',
                    'PGA RESORT COMMUNITY OF EAGLETON',
                    'PGA RESORT COMMUNITY OF EAGLETON ESTATES',
                    'PGA RESORT COMMUNITY OF HEATHER RUN',
                    'PGA PATIO HOMES',
                    'Glengary - PGA National',
                    'Glenwood at PGA National',
                    'PGA National - Resort Villas',
                    'BARCLAY CLUB AT PGA NATL',
                ],
            },
            featured: true,
            orderIndex: 0,
            status: 'published',
            metaTitle: 'PGA National Homes for Sale | Palm Beach Gardens',
            // FLAG(unsourced-claim): was "one of the world's most famous golf communities".
            metaDescription: 'Find homes inside PGA National in Palm Beach Gardens, with five championship courses and resort amenities.',
        },
        {
            name: 'Mirasol Country Club',
            slug: 'mirasol-country-club',
            // FLAG(unsourced-claim): "One of Palm Beach County's most sought-after addresses"
            // — remove/replace when replacement copy arrives.
            description: 'Mirasol Country Club is a luxury gated community in Palm Beach Gardens featuring two Arthur Hills-designed golf courses, an impressive clubhouse, resort-style pools, and a vibrant social calendar. One of Palm Beach County\'s most sought-after addresses.',
            imageUrl: 'https://images.unsplash.com/photo-1622547748225-3fc4abd2cca0?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Tennis & Pickleball', 'Resort Pool & Lap Pool', 'Fitness Center', 'Clubhouse & Dining', 'Gated Community', 'Sports Courts'],
            repliersFilters: { city: ['Palm Beach Gardens'] },
            featured: true,
            orderIndex: 1,
            status: 'published',
            metaTitle: 'Mirasol Country Club Homes | Palm Beach Gardens',
            metaDescription: 'Browse luxury homes in Mirasol Country Club, Palm Beach Gardens, a prestigious gated community with two championship golf courses and top-tier amenities.',
        },
        {
            name: 'Ballenisles Country Club',
            slug: 'ballenisles-country-club',
            description: 'BallenIsles Country Club is a premier country club community offering three championship golf courses, 15 Har-Tru tennis courts, a full fitness center, and a vibrant social scene. Located in the heart of Palm Beach Gardens, it attracts buyers seeking the ultimate club lifestyle.',
            imageUrl: 'https://images.unsplash.com/photo-1575429198097-0414ec08e8cd?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Tennis & Pickleball', 'Resort Pool & Lap Pool', 'Fitness Center', 'Clubhouse & Dining', 'Gated Community'],
            repliersFilters: { city: ['Palm Beach Gardens'] },
            featured: false,
            orderIndex: 2,
            status: 'published',
            metaTitle: 'BallenIsles Country Club Homes for Sale',
            metaDescription: 'Explore homes in BallenIsles Country Club, with three championship golf courses, tennis, and an active lifestyle community in Palm Beach Gardens, FL.',
        },
    ],
    'coral-springs': [
        {
            name: 'Eagle Trace Golf Club',
            slug: 'eagle-trace-golf-club',
            description: 'Eagle Trace is a prestigious gated country club community in Coral Springs, featuring a Joe Lee-designed championship golf course. The community is known for its well-maintained homes, active social scene, and excellent value for a premier country club lifestyle.',
            imageUrl: 'https://images.unsplash.com/photo-1568702846914-96b305d2aaeb?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Tennis Courts', 'Community Pool', 'Fitness Center', 'Clubhouse', 'Security Gate'],
            repliersFilters: { city: ['Coral Springs'], neighborhood: ['EAGLE TRACE', 'GEORGETOWN AT EAGLE TRACE'] },
            featured: true,
            orderIndex: 0,
            status: 'published',
            metaTitle: 'Eagle Trace Golf Club Homes | Coral Springs',
            metaDescription: 'Browse homes for sale in Eagle Trace Golf Club, Coral Springs, a premier gated country club community with a Joe Lee championship golf course.',
        },
        {
            name: 'Cypress Head',
            slug: 'cypress-head-coral-springs',
            description: 'Cypress Head is a sought-after gated community in Coral Springs with a beautiful golf course, community pool, and well-manicured streets. Perfect for families and active adults looking for a peaceful country club setting at an accessible price point.',
            imageUrl: 'https://images.unsplash.com/photo-1560520031-3a4dc4e9de0c?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Community Pool', 'Security Gate', 'Walking Trails', 'Community Events'],
            repliersFilters: { city: ['Coral Springs'], neighborhood: ['CYPRESS RUN', 'CYPRESS GLEN', 'CYPRESS POINTE AT CORAL SPRINGS'] },
            featured: true,
            orderIndex: 1,
            status: 'published',
            metaTitle: 'Cypress Head Homes for Sale | Coral Springs',
            metaDescription: 'Discover homes in Cypress Head, Coral Springs, a family-friendly gated golf community with beautiful courses, pools, and a welcoming community atmosphere.',
        },
        {
            name: 'Heron Bay',
            slug: 'heron-bay-coral-springs',
            // FLAG(unsourced-claim): "one of Coral Springs' largest and most popular…"
            // — remove/replace when replacement copy arrives.
            description: 'Heron Bay is one of Coral Springs\' largest and most popular gated master-planned communities, featuring multiple villages, two golf courses, several clubhouses, sports courts, and resort-style pools. Ideal for families seeking top-rated schools and an active lifestyle.',
            imageUrl: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=1200&q=80&auto=format&fit=crop',
            amenities: ['Golf Course', 'Tennis Courts', 'Community Pool', 'Fitness Center', 'Clubhouse', 'Playground & Parks', 'Basketball Courts', 'Security Gate', 'Walking Trails'],
            repliersFilters: { city: ['Coral Springs'], neighborhood: ['HERON BAY FOUR'] },
            featured: false,
            orderIndex: 2,
            status: 'published',
            metaTitle: 'Heron Bay Homes for Sale | Coral Springs',
            // FLAG(unsourced-claim): "one of Broward County's most popular…".
            metaDescription: 'Find homes in Heron Bay, Coral Springs, one of Broward County\'s most popular gated master-planned communities with golf, pools, and top-rated schools.',
        },
    ],
};
async function seed() {
    const uri = process.env.MONGODB_URI;
    if (!uri)
        throw new Error('MONGODB_URI is not set');
    console.log('Connecting to MongoDB…');
    await mongoose.connect(uri);
    console.log('Connected.\n');
    for (const [areaSlug, clubs] of Object.entries(CLUBS_BY_AREA_SLUG)) {
        const area = await AreaModel.findOne({ slug: areaSlug });
        if (!area) {
            console.warn(`  ⚠ Area not found for slug: ${areaSlug}, skipping.`);
            continue;
        }
        console.log(`Area: ${area.name} (${area._id})`);
        for (const club of clubs) {
            const existing = await ClubModel.findOne({ slug: club.slug });
            if (existing) {
                console.log(`  ↳ Updating: ${club.name}`);
                await ClubModel.findOneAndUpdate({ slug: club.slug }, { $set: { ...club, areaId: area._id } });
            }
            else {
                console.log(`  ↳ Creating: ${club.name}`);
                await ClubModel.create({ ...club, areaId: area._id });
            }
        }
    }
    console.log('\nDone seeding clubs.');
    await mongoose.disconnect();
}
seed().catch((err) => {
    console.error(err);
    process.exit(1);
});
//# sourceMappingURL=seedClubs.js.map