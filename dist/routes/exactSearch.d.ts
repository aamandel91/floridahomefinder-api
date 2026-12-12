import { NextFunction, Request, Response } from 'express';
import joi from 'joi';
declare const router: import("express-serve-static-core").Router;
export declare const exactRequestSchema: joi.ObjectSchema<any>;
export declare const handleExactSearch: (req: Request, res: Response, next: NextFunction) => Promise<Response<any, Record<string, any>>>;
export default router;
//# sourceMappingURL=exactSearch.d.ts.map