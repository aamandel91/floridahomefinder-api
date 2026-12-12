import { type LeadActivity } from './leadActivity.js';
/**
 * Return-visit tracking (Ruuster `lead.login` parity).
 *
 * Only first-time sign-ups used to reach SureSend. Now the first successful
 * login (password, Google, Facebook, magic link) in any rolling 24h window
 * per lead fires: a `login` event, the `Website Return Visit` tag, and a
 * call task for the agent assigned to the person in SureSend (tasks created
 * on a person route to their assigned user automatically).
 *
 * Dedupe: an atomic findOneAndUpdate claims the 24h slot before any SureSend
 * call, so concurrent logins / magic-link double-clicks can never
 * double-fire, and a SureSend outage just moves delivery to the retry queue.
 */
export declare const RETURN_VISIT_WINDOW_MS: number;
export type ReturnVisitProvider = 'password' | 'google' | 'facebook' | 'magic-link';
/** Pure window check — exported for tests. */
export declare function returnVisitDue(lastReturnVisitAt: Date | null | undefined, now?: Date): boolean;
/** Pure activity builder — exported for tests. */
export declare function buildReturnVisitActivity(input: {
    email: string;
    name?: string;
    provider: ReturnVisitProvider;
}): LeadActivity;
/**
 * Claim this user's 24h return-visit slot and fire the CRM activity.
 * Never throws and never blocks the login response — call with `void`.
 */
export declare function recordReturnVisit(userId: string, provider: ReturnVisitProvider): Promise<void>;
//# sourceMappingURL=returnVisit.d.ts.map