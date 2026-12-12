import { UserRole } from '../constants.js';
export declare const howSimilar: (pattern: Record<string, unknown>, target: Record<string, unknown>) => number;
export declare const normalizePhoneNumber: (phone: string | null | undefined) => string | undefined;
export declare const normalizeEmail: (email: string | null | undefined) => string | undefined;
export declare const secureFubAvmLink: (clientUrl: string, clientId: string | number, salt?: string) => string | undefined;
export declare function calcSignature(clientId: string | number, salt: string): string;
export declare function maybeClientId(clientId: string | number | null | undefined): number | undefined;
export declare function maybeRole(role: number | string | null | undefined): UserRole | undefined;
//# sourceMappingURL=utils.d.ts.map