import crypto from 'node:crypto';
import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
export function normalizeHomeValueAddress(address) {
    const parts = [
        address.streetNumber,
        address.streetName,
        address.streetSuffix,
        address.unitNumber,
        address.city,
        address.zip,
        address.state ?? 'FL',
    ]
        .map((p) => String(p || '').trim().toLowerCase())
        .filter(Boolean);
    if (parts.length)
        return parts.join('|');
    return String(address.fullText || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
}
const ComparableSchema = new Schema({
    mlsNumber: String,
    address: String,
    soldPrice: Number,
    beds: Number,
    baths: Number,
    sqft: Number,
    soldDate: String,
    distanceMi: Number,
    photoUrl: String,
    score: Number,
}, { _id: false });
const HomeValueSubscriptionSchema = new Schema({
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, trim: true },
    phone: { type: String, trim: true },
    siteUserId: { type: String, trim: true, index: true },
    normalizedAddress: { type: String, required: true },
    address: {
        fullText: String,
        streetNumber: String,
        streetName: String,
        streetSuffix: String,
        unitNumber: String,
        city: String,
        zip: String,
        state: String,
    },
    details: {
        propertyType: String,
        numBedrooms: Number,
        numBathrooms: Number,
        sqft: Number,
        yearBuilt: Number,
        swimmingPool: String,
    },
    lat: Number,
    long: Number,
    lastValue: Number,
    lastLow: Number,
    lastHigh: Number,
    lastComparables: [ComparableSchema],
    lastReportToken: String,
    lastSentAt: Date,
    nextSendAt: { type: Date, required: true },
    biweeklyOptIn: { type: Boolean, default: false },
    optInAt: { type: Date, required: true, default: Date.now },
    unsubscribedAt: { type: Date, default: null },
    status: {
        type: String,
        enum: ['active', 'unsubscribed', 'failed'],
        required: true,
        default: 'active',
    },
    suresendLeadId: String,
    unsubscribeToken: {
        type: String,
        required: true,
        default: () => crypto.randomBytes(24).toString('hex'),
    },
    lastError: String,
}, {
    timestamps: true,
    collection: 'home_value_subscriptions',
    ...defaultSchemaOptions,
});
HomeValueSubscriptionSchema.index({ status: 1, nextSendAt: 1 });
HomeValueSubscriptionSchema.index({ unsubscribeToken: 1 }, { unique: true });
HomeValueSubscriptionSchema.index({ email: 1, normalizedAddress: 1 }, {
    unique: true,
    partialFilterExpression: { status: 'active' },
});
export const HomeValueSubscriptionModel = mongoose.models['HomeValueSubscription'] ||
    mongoose.model('HomeValueSubscription', HomeValueSubscriptionSchema);
//# sourceMappingURL=HomeValueSubscription.js.map