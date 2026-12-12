import Keyv from 'keyv'
import dayjs from 'dayjs'

export class BlocklistRepository {
  constructor(private db: Keyv) {}

  create(jti: string, exp: number) {
    return this.db.set(jti, exp, dayjs.unix(exp).diff())
  }

  async isRevoked(jti: string) {
    return this.db.has(jti)
  }

  cleanupExpired() {
    return true
  }
}
