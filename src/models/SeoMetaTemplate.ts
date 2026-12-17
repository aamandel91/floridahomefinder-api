import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface ISeoMetaTemplate extends Document {
  pageType: string
  titleTemplate: string
  descriptionTemplate: string
  enabled: boolean
  updatedAt: Date
  updatedByUserId?: string
}

export const DEFAULT_SEO_TEMPLATES: Array<{
  pageType: string
  titleTemplate: string
  descriptionTemplate: string
}> = [
  {
    pageType: 'city',
    titleTemplate: '{COUNT} Homes for Sale in {CITY}, {STATE} ({YEAR})',
    descriptionTemplate:
      '{COUNT} homes for sale in {CITY}, {STATE}[, median list price {MEDIAN_PRICE}].[ Last 12 months: homes sold at a median {MEDIAN_SOLD_PRICE} after {DAYS_ON_MARKET} days on market.] Updated every 15 minutes.',
  },
  {
    pageType: 'city_subtype',
    titleTemplate: '{COUNT} {SUBTYPE_PLURAL} {INTENT_TITLE} in {CITY}, {STATE} ({YEAR})',
    descriptionTemplate:
      '{COUNT} {SUBTYPE_PLURAL} {INTENT} in {CITY}, {STATE_FULL}. Every MLS listing, updated every 15 minutes.',
  },
  {
    pageType: 'neighborhood',
    titleTemplate: '{NEIGHBORHOOD} Homes for Sale in {CITY}, {STATE}',
    descriptionTemplate:
      'Browse homes for sale in {NEIGHBORHOOD}, {CITY}, {STATE_FULL}. View photos, prices, and property details on {BRAND}.',
  },
  {
    pageType: 'zipcode',
    titleTemplate: '{COUNT} Homes for Sale in {CITY}, {STATE} {ZIP} ({YEAR})',
    descriptionTemplate:
      '{COUNT} homes for sale in {CITY}, {STATE} {ZIP}[, median list price {MEDIAN_PRICE}].[ Last 12 months: homes sold at a median {MEDIAN_SOLD_PRICE} after {DAYS_ON_MARKET} days on market.] Updated every 15 minutes.',
  },
  {
    pageType: 'property_type',
    titleTemplate: '{SUBTYPE_PLURAL} {INTENT_TITLE} in {MARKET} ({YEAR})',
    descriptionTemplate:
      'Browse {SUBTYPE_PLURAL} {INTENT} across {MARKET}. View photos, prices, and property details. Every MLS listing, updated every 15 minutes.',
  },
  {
    pageType: 'county',
    titleTemplate: 'Homes for Sale in {COUNTY} County, {STATE}',
    descriptionTemplate:
      'Browse homes for sale in {COUNTY} County, {STATE_FULL}. View photos, prices, and property details on {BRAND}.',
  },
  {
    pageType: 'school_elementary',
    titleTemplate: '{COUNT} Homes Near {SCHOOL} Elementary School | {CITY}, {STATE}',
    descriptionTemplate:
      'Browse {COUNT} homes for sale near {SCHOOL} Elementary School in {CITY}, {STATE_FULL}. View photos, prices, and property details on {BRAND}.',
  },
  {
    pageType: 'school_middle',
    titleTemplate: '{COUNT} Homes Near {SCHOOL} Middle School | {CITY}, {STATE}',
    descriptionTemplate:
      'Browse {COUNT} homes for sale near {SCHOOL} Middle School in {CITY}, {STATE_FULL}. View photos, prices, and property details on {BRAND}.',
  },
  {
    pageType: 'school_high',
    titleTemplate: '{COUNT} Homes Near {SCHOOL} High School | {CITY}, {STATE}',
    descriptionTemplate:
      'Browse {COUNT} homes for sale near {SCHOOL} High School in {CITY}, {STATE_FULL}. View photos, prices, and property details on {BRAND}.',
  },
  {
    pageType: 'school_district',
    titleTemplate: '{COUNT} Homes in the {SCHOOL_DISTRICT} School District',
    descriptionTemplate:
      'Browse {COUNT} homes for sale in the {SCHOOL_DISTRICT} school district. View photos, prices, and property details on {BRAND}.',
  },
  {
    pageType: 'popular_search',
    titleTemplate: '{POPULAR_SEARCH}',
    descriptionTemplate:
      'Browse listings matching {POPULAR_SEARCH}. View photos, prices, and property details on {BRAND}.',
  },
  {
    pageType: 'mls_neighborhood',
    titleTemplate: '{COUNT} {NEIGHBORHOOD} Homes for Sale, {CITY} FL ({MONTH_YEAR})',
    descriptionTemplate:
      '{COUNT} homes for sale in {NEIGHBORHOOD}, {CITY}, {STATE}.[ {SOLD_COUNT} sold in the last 12 months at a median {MEDIAN_SOLD_PRICE} ({PRICE_PER_SQFT}/sq ft) after {DAYS_ON_MARKET} days on market.] Schools, recent sales and FAQ.',
  },
  {
    pageType: 'condo_building',
    titleTemplate: '{BUILDING} Condos for Sale, {CITY} FL ({MONTH_YEAR})',
    descriptionTemplate:
      '{COUNT} condos for sale at {BUILDING}[, {ADDRESS}], {CITY}, {STATE}.[ {SOLD_COUNT} sold in the last {SALES_WINDOW}, median {MEDIAN_SOLD_PRICE}.] Units, HOA fees, recent sales and building facts, updated daily from the MLS.',
  },
]

const SeoMetaTemplateSchema = new Schema<ISeoMetaTemplate>(
  {
    pageType: { type: String, required: true, unique: true, maxlength: 64 },
    titleTemplate: { type: String, required: true },
    descriptionTemplate: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    updatedAt: { type: Date, default: Date.now },
    updatedByUserId: { type: String },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

SeoMetaTemplateSchema.index({ pageType: 1 })

export const SeoMetaTemplateModel: Model<ISeoMetaTemplate> =
  mongoose.models['SeoMetaTemplate'] ||
  mongoose.model<ISeoMetaTemplate>('SeoMetaTemplate', SeoMetaTemplateSchema)

export async function seedDefaultSeoMetaTemplates(): Promise<void> {
  const templateCount = await SeoMetaTemplateModel.countDocuments()
  if (templateCount === 0) {
    await SeoMetaTemplateModel.insertMany(
      DEFAULT_SEO_TEMPLATES.map((t) => ({
        ...t,
        enabled: true,
        updatedAt: new Date(),
      })),
    )
    console.log('[Seed] SEO meta templates created')
  }
}
