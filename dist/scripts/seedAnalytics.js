import 'dotenv/config';
import mongoose from 'mongoose';
import { AnalyticsEventModel } from '../models/AnalyticsEvent.js';
const PAGES = ['/', '/search/map', '/area/boca-raton', '/area/coral-springs', '/area/palm-beach-gardens', '/club/boca-west-country-club', '/club/pga-national', '/club/eagle-trace-golf-club'];
function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}
function randomItem(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}
async function seed() {
    const uri = process.env.MONGODB_URI;
    if (!uri)
        throw new Error('MONGODB_URI is not set');
    console.log('Connecting to MongoDB…');
    await mongoose.connect(uri);
    console.log('Connected.');
    // Remove existing sample data
    await AnalyticsEventModel.deleteMany({});
    console.log('Cleared existing analytics events.');
    const events = [];
    const now = new Date();
    // Generate 60 days of data
    for (let daysAgo = 60; daysAgo >= 0; daysAgo--) {
        const date = new Date(now);
        date.setDate(date.getDate() - daysAgo);
        // Slightly more traffic on recent days
        const recencyMultiplier = daysAgo < 14 ? 1.4 : 1;
        const dailyVisitors = Math.round(randomInt(40, 120) * recencyMultiplier);
        const dailySearches = Math.round(randomInt(15, 55) * recencyMultiplier);
        const dailyPropertyViews = Math.round(randomInt(20, 80) * recencyMultiplier);
        const dailyInquiries = randomInt(0, 5);
        for (let i = 0; i < dailyVisitors; i++) {
            const eventDate = new Date(date);
            eventDate.setHours(randomInt(7, 22), randomInt(0, 59), randomInt(0, 59));
            events.push({ type: 'pageview', path: randomItem(PAGES), sessionId: `s${daysAgo}-${i}`, createdAt: eventDate, updatedAt: eventDate });
        }
        for (let i = 0; i < dailySearches; i++) {
            const eventDate = new Date(date);
            eventDate.setHours(randomInt(8, 22), randomInt(0, 59), randomInt(0, 59));
            events.push({ type: 'search', path: '/search/map', sessionId: `s${daysAgo}-${i}`, createdAt: eventDate, updatedAt: eventDate });
        }
        for (let i = 0; i < dailyPropertyViews; i++) {
            const eventDate = new Date(date);
            eventDate.setHours(randomInt(8, 22), randomInt(0, 59), randomInt(0, 59));
            events.push({ type: 'propertyView', path: '/listing/' + randomInt(1000, 9999), sessionId: `s${daysAgo}-${i}`, createdAt: eventDate, updatedAt: eventDate });
        }
        for (let i = 0; i < dailyInquiries; i++) {
            const eventDate = new Date(date);
            eventDate.setHours(randomInt(9, 18), randomInt(0, 59), randomInt(0, 59));
            events.push({ type: 'inquiry', path: '/contact', sessionId: `s${daysAgo}-${i}`, createdAt: eventDate, updatedAt: eventDate });
        }
    }
    await AnalyticsEventModel.insertMany(events);
    console.log(`\nSeeded ${events.length} analytics events across 60 days.`);
    await mongoose.disconnect();
}
seed().catch((err) => {
    console.error(err);
    process.exit(1);
});
//# sourceMappingURL=seedAnalytics.js.map