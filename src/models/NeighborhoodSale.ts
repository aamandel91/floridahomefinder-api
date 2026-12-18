import mongoose, { Schema, Model } from 'mongoose'

/**
 * One row per MLS sale in the last ~2 years, for neighborhood and condo
 * building page stats (services/neighborhoodSales.ts). Keyed by MLS number,
 * so a sale carried by both boards (175 and 177) is stored once.
 */
export interface INeighborhoodSale {
  _id: string
  /** MLS city as listed, lower case. */
  city: string
  /** MLS neighborhood name as listed (address.neighborhood). */
  neighborhood: string
  soldPrice: number
  /** YYYY-MM-DD */
  soldDate: string
}

const NeighborhoodSaleSchema = new Schema<INeighborhoodSale>(
  {
    _id: { type: String, required: true },
    city: { type: String, required: true },
    neighborhood: { type: String, required: true },
    soldPrice: { type: Number, required: true },
    soldDate: { type: String, required: true },
  },
  { collection: 'neighborhood_sales', versionKey: false },
)

NeighborhoodSaleSchema.index({ city: 1, soldDate: -1 })
NeighborhoodSaleSchema.index({ soldDate: 1 })

export const NeighborhoodSaleModel: Model<INeighborhoodSale> =
  mongoose.models['NeighborhoodSale'] ||
  mongoose.model<INeighborhoodSale>('NeighborhoodSale', NeighborhoodSaleSchema)

/** How far back the store is complete. */
export interface INeighborhoodSaleState {
  _id: string
  /** Oldest sold date (YYYY-MM-DD) the store is complete from. */
  filledFrom?: string
  syncedAt?: Date
}

const NeighborhoodSaleStateSchema = new Schema<INeighborhoodSaleState>(
  {
    _id: { type: String, required: true },
    filledFrom: { type: String },
    syncedAt: { type: Date },
  },
  { collection: 'neighborhood_sales_state', versionKey: false },
)

export const NeighborhoodSaleStateModel: Model<INeighborhoodSaleState> =
  mongoose.models['NeighborhoodSaleState'] ||
  mongoose.model<INeighborhoodSaleState>('NeighborhoodSaleState', NeighborhoodSaleStateSchema)
