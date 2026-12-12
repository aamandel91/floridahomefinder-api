import { type LeadActivity } from './leadActivity.js';
/**
 * Ruuster parity — "share".
 *
 * Logged-in leads sharing a listing (native share sheet or copy-link) are a
 * strong intent signal: the event lands on the SureSend timeline with the
 * listing and the share method.
 */
export declare const SHARE_METHODS: readonly ["share_sheet", "copy_link"];
export type ShareMethod = (typeof SHARE_METHODS)[number];
export declare function isShareMethod(value: unknown): value is ShareMethod;
export declare function buildShareActivity(input: {
    email: string;
    mlsNumber: string;
    method: ShareMethod;
    address?: string;
    price?: number;
}): LeadActivity;
//# sourceMappingURL=shareActivity.d.ts.map