import { AssetModel } from '../models/Asset.js';
export const AssetTypesArray = ['image-favorites'];
export class AssetsRepository {
    async createAsset(id, email, type, data) {
        const existing = await AssetModel.findOne({ assetId: id, email, type }).lean();
        if (existing) {
            return [existing];
        }
        const created = await AssetModel.create({ assetId: id, email, type, data });
        return [created.toObject()];
    }
    getAssets(email, type) {
        return AssetModel.find({ type, email }).lean();
    }
    removeAsset(id, type, email) {
        return AssetModel.deleteOne({ assetId: id, type, email });
    }
}
//# sourceMappingURL=assets.js.map