/**
 * Legacy `/areas` router.
 *
 * The Area entity is now the admin-managed City. The full implementation
 * lives in `citiesAdmin.ts`; this module re-exports it so existing callers
 * (`/areas/*`, the frontend `APIAreas` client, MCP tools) keep working while
 * new code uses `/cities`.
 */
export { default } from './citiesAdmin.js';
//# sourceMappingURL=areas.d.ts.map