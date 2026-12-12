export interface VerifiedGoogleIdentity {
    email: string;
    emailVerified: boolean;
    name?: string;
    givenName?: string;
    familyName?: string;
    picture?: string;
    /** Google's stable user id (`sub`). */
    subject: string;
}
/**
 * Verify a Google ID token for our OAuth client. Throws on any signature,
 * issuer, audience or expiry problem — callers must treat a throw as a
 * failed sign-in, not as a server error.
 */
export declare function verifyGoogleIdToken(idToken: string, clientId: string): Promise<VerifiedGoogleIdentity>;
//# sourceMappingURL=googleIdToken.d.ts.map