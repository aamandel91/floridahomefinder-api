import { Request, Response, NextFunction } from 'express';
import { UserRole } from '../constants.js';
export declare function requireRole(...roles: (UserRole | string | number)[]): (req: Request, res: Response, next: NextFunction) => void;
//# sourceMappingURL=role.d.ts.map