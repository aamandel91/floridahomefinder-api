import { AclModel } from '../models/Acl.js';
export class AclRepository {
    async getUserAcl(email) {
        return AclModel.findOne({ email: email.toLowerCase() }).lean();
    }
    async setUserAcl(email, role, orgId) {
        return AclModel.findOneAndUpdate({ email: email.toLowerCase() }, { email: email.toLowerCase(), role, orgId, createdAt: new Date() }, { upsert: true, new: true }).lean();
    }
    async deleteUserAcl(email) {
        return AclModel.deleteOne({ email: email.toLowerCase() });
    }
}
//# sourceMappingURL=acl.js.map