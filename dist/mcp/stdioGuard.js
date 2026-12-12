/**
 * Stdio transport guard — MUST be the first import of the stdio entrypoint.
 *
 * Over stdio, stdout is the JSON-RPC channel: any stray console.log (e.g. the
 * "[DB] Connected" line in providers/db.ts) corrupts the protocol. Redirect
 * all console methods to stderr before any other module is evaluated.
 */
console.log = (...args) => console.error(...args);
console.info = (...args) => console.error(...args);
console.warn = (...args) => console.error(...args);
console.debug = (...args) => console.error(...args);
export {};
//# sourceMappingURL=stdioGuard.js.map