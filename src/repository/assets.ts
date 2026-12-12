import { AssetModel } from '../models/Asset.js'

export const AssetTypesArray = ['image-favorites'] as const
export type AssetType = (typeof AssetTypesArray)[number]

export interface Assets {
  'image-favorites': Record<string, never>
}

export class AssetsRepository {
  async createAsset(
    id: string,
    email: string,
    type: AssetType,
    data: Assets[AssetType],
  ) {
    const existing = await AssetModel.findOne({ assetId: id, email, type }).lean()
    if (existing) {
      return [existing]
    }
    const created = await AssetModel.create({ assetId: id, email, type, data })
    return [created.toObject()]
  }

  getAssets(email: string, type: AssetType) {
    return AssetModel.find({ type, email }).lean()
  }

  removeAsset(
    id: string,
    type: AssetType,
    email: string,
  ): Promise<{ deletedCount?: number }> {
    return AssetModel.deleteOne({ assetId: id, type, email })
  }
}
