/**
 * When false, /api/stats/club omits MOI, marketCondition, and supply copy.
 * Matches frontend NEXT_PUBLIC_CLUB_SHOW_SUPPLY_METRICS (default: show).
 */
import type { CountyStatsResult } from '../services/stats.js';
export declare const CLUB_SHOW_SUPPLY_METRICS: boolean;
/** Strip supply fields from a club stats payload (cached or live). */
export declare function applyClubSupplyVisibility(result: CountyStatsResult): void;
//# sourceMappingURL=clubMarketFlags.d.ts.map