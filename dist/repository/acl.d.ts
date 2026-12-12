import { UserRole } from '../constants.js';
export declare class AclRepository {
    getUserAcl(email: string): Promise<import("mongoose").FlattenMaps<import("../models/Acl.js").IAcl> & Required<{
        _id: import("mongoose").Types.ObjectId;
    }> & {
        __v: number;
    }>;
    setUserAcl(email: string, role: UserRole, orgId?: string): Promise<import("mongoose").FlattenMaps<import("../models/Acl.js").IAcl> & Required<{
        _id: import("mongoose").Types.ObjectId;
    }> & {
        __v: number;
    }>;
    deleteUserAcl(email: string): Promise<{
        deletedCount?: number;
    }>;
}
//# sourceMappingURL=acl.d.ts.map