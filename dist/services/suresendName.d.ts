/**
 * S-40: a name counts as "provided" only when a real one was sent.
 * A lone token equal to the email prefix (e.g. `jane` for jane@x.com) is a
 * fabricated name legacy clients used to send — treat it as no name, so an
 * update never overwrites a contact's real first/last name with it.
 */
export declare function resolveProvidedName(input: {
    name?: string;
    firstName?: string;
    lastName?: string;
}, email: string): {
    firstName?: string;
    lastName?: string;
} | undefined;
//# sourceMappingURL=suresendName.d.ts.map