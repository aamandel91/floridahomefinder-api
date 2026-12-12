import { Request, Response, NextFunction } from 'express'
import { UserRole } from '../constants.js'

export function requireRole(...roles: (UserRole | string | number)[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const userRole = req.user?.role
    if (userRole === undefined) {
      res.status(401).json({ message: 'Unauthorized' })
      return
    }
    const allowed = roles.some(r => String(r) === String(userRole) || Number(r) === Number(userRole))
    if (!allowed) {
      res.status(403).json({ message: 'Forbidden' })
      return
    }
    next()
  }
}
