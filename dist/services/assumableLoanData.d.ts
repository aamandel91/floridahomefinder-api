/**
 * Assumable loan data extraction + amortization helpers for PDP calculator.
 *
 * PrivateRemarks are parsed in-process only and never returned in API payloads.
 */
import type RepliersListings from './repliers/listings.js';
import type { RplListingsSingle } from './repliers/listings.js';
export type LoanType = 'VA' | 'FHA' | 'Conventional' | 'Custom';
export type DetectionStatus = 'full' | 'partial' | 'manual';
export type Confidence = 'high' | 'medium' | 'low';
export type LoanDataSource = 'remarks' | 'estimated' | 'user-input';
export interface ParsedLoanInfo {
    loanType: LoanType | null;
    interestRate: number | null;
    currentBalance: number | null;
    balanceIsApproximate: boolean;
    originalTermMonths: number;
    confidence: Confidence;
    downPaymentPercent: number | null;
}
export interface ReverseCalcParams {
    currentBalance: number | null;
    interestRate: number | null;
    monthsElapsed: number | null;
    totalMonths?: number;
}
export interface SaleHistory {
    soldDate: string | null;
    soldPrice: number | null;
    listPrice?: number | null;
    lastStatus?: string | null;
    type?: string | null;
}
/**
 * True when a history row is a real purchase (not a lease / rent-like close).
 * Rejects Lsd/Lse and prices that look like monthly rent vs a home sale.
 */
export declare function isPurchaseSale(row: SaleHistory, opts?: {
    listPrice?: number | null;
}): boolean;
export interface LoanData {
    detectionStatus: DetectionStatus;
    confidence: Confidence;
    purchaseDate: string | null;
    purchasePrice: number | null;
    loanType: LoanType | null;
    interestRate: number | null;
    currentBalance: number | null;
    originalLoanAmount: number | null;
    downPaymentPercent: number | null;
    monthsElapsed: number | null;
    monthsRemaining: number | null;
    originalTermMonths: number;
    balanceIsApproximate: boolean;
    dataSource: LoanDataSource;
    /** Safe source flags only — never raw PrivateRemarks. */
    dataSources: Array<'listing_remarks' | 'purchase_history' | 'defaults'>;
    warnings: string[];
}
export interface AssumableLoanResponse {
    isAssumable: boolean;
    message?: string;
    loanData?: LoanData;
    listing?: {
        mlsNumber: string;
        listPrice: number;
        boardId: number;
        address: {
            streetNumber?: string;
            streetName?: string;
            streetSuffix?: string;
            city?: string;
            state?: string;
            zip?: string;
        };
    };
}
declare function listingTermsIncludeAssumable(raw: Record<string, unknown> | undefined): boolean;
export declare class AssumableLoanDataService {
    private readonly repliersListings;
    constructor(repliersListings: RepliersListings);
    getLoanDataForMls(mlsNumber: string, boardId: number): Promise<AssumableLoanResponse>;
    getLoanData(listing: RplListingsSingle): Promise<LoanData>;
    getPurchaseHistory(params: {
        streetNumber?: string;
        streetName?: string;
        city?: string;
        zip?: string;
        unitNumber?: string;
        streetSuffix?: string;
        mlsNumber?: string;
        boardId?: number;
    }): Promise<SaleHistory[]>;
    parseLoanFromRemarks(privateRemarks: string, publicRemarks: string): ParsedLoanInfo;
    /** Parse loan balance from free text, including `$443k` / `443,000` forms. */
    parseBalanceAmount(remarks: string): {
        amount: number | null;
        isApproximate: boolean;
    };
    calculateOriginalLoan(params: ReverseCalcParams): number | null;
    getDefaultDownPayment(loanType: LoanType | null): number;
    calculateMonthsElapsed(soldDate: string, now?: Date): number;
    /** Remaining balance given original principal and months paid. */
    calculateRemainingBalance(originalLoan: number, interestRate: number, totalMonths: number, monthsPaid: number): number | null;
}
export { listingTermsIncludeAssumable };
//# sourceMappingURL=assumableLoanData.d.ts.map