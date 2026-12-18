import { AclModel } from '../models/Acl.js'
import { UserRole } from '../constants.js'

export class AclRepository {
  async getUserAcl(email: string) {
    return AclModel.findOne({ email: email.toLowerCase() }).lean()
  }

  async setUserAcl(email: string, role: UserRole, orgId?: string) {
    return AclModel.findOneAndUpdate(
      { email: email.toLowerCase() },
      { email: email.toLowerCase(), role, orgId, createdAt: new Date() },
      { upsert: true, returnDocument: 'after' }
    ).lean()
  }

  async deleteUserAcl(email: string): Promise<{ deletedCount?: number }> {
    return AclModel.deleteOne({ email: email.toLowerCase() })
  }
}
