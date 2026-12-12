export declare const AssetTypesArray: readonly ["image-favorites"];
export type AssetType = (typeof AssetTypesArray)[number];
export interface Assets {
    'image-favorites': Record<string, never>;
}
export declare class AssetsRepository {
    createAsset(id: string, email: string, type: AssetType, data: Assets[AssetType]): Promise<(import("mongoose").FlattenMaps<import("../models/Asset.js").IAsset> & Required<{
        _id: import("mongoose").Types.ObjectId;
    }> & {
        __v: number;
    })[] | (import("../models/Asset.js").IAsset & Required<{
        _id: import("mongoose").Types.ObjectId;
    }> & {
        __v: number;
    })[]>;
    getAssets(email: string, type: AssetType): import("mongoose").Query<(import("mongoose").FlattenMaps<import("../models/Asset.js").IAsset> & Required<{
        _id: import("mongoose").Types.ObjectId;
    }> & {
        __v: number;
    })[], import("mongoose").Document<unknown, {}, import("../models/Asset.js").IAsset, {}, {}> & import("../models/Asset.js").IAsset & Required<{
        _id: import("mongoose").Types.ObjectId;
    }> & {
        __v: number;
    }, {}, import("../models/Asset.js").IAsset, "find", {}>;
    removeAsset(id: string, type: AssetType, email: string): Promise<{
        deletedCount?: number;
    }>;
}
//# sourceMappingURL=assets.d.ts.map