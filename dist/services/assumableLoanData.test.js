import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AssumableLoanDataService, isPurchaseSale, listingTermsIncludeAssumable, } from './assumableLoanData.js';
function makeService() {
    // Pure unit tests — Repliers client unused for parse/math helpers.
    return new AssumableLoanDataService({});
}
describe('AssumableLoanDataService.parseLoanFromRemarks', () => {
    const service = makeService();
    it('should extract VA loan from remarks', () => {
        const result = service.parseLoanFromRemarks('Assumable VA loan at 2.65%. Balance $313,000.', '');
        assert.equal(result.loanType, 'VA');
        assert.equal(result.interestRate, 2.65);
        assert.equal(result.currentBalance, 313000);
        assert.equal(result.confidence, 'high');
        assert.equal(result.downPaymentPercent, 0);
    });
    it('should extract FHA loan and loan amount phrasing', () => {
        const result = service.parseLoanFromRemarks('', 'Assumable FHA loan available. Loan amount $515,000 at 5.875%.');
        assert.equal(result.loanType, 'FHA');
        assert.equal(result.interestRate, 5.875);
        assert.equal(result.currentBalance, 515000);
        assert.equal(result.downPaymentPercent, 3.5);
    });
    it('should parse approx $443k balance from public description copy', () => {
        const result = service.parseLoanFromRemarks('', 'Take advantage of an assumable 5.375% loan. Balance on it is approx. $443k.');
        assert.equal(result.interestRate, 5.375);
        assert.equal(result.currentBalance, 443000);
        assert.equal(result.balanceIsApproximate, true);
        assert.equal(result.confidence, 'medium');
    });
    it('should extract conventional loan type', () => {
        const result = service.parseLoanFromRemarks('Conventional assumable mortgage at 3.25%. Current balance $280,000.', '');
        assert.equal(result.loanType, 'Conventional');
        assert.equal(result.interestRate, 3.25);
        assert.equal(result.currentBalance, 280000);
        assert.equal(result.downPaymentPercent, 20);
    });
    it('should return low confidence when no data found', () => {
        const result = service.parseLoanFromRemarks('Beautiful pool home.', 'Updated kitchen.');
        assert.equal(result.loanType, null);
        assert.equal(result.interestRate, null);
        assert.equal(result.currentBalance, null);
        assert.equal(result.confidence, 'low');
    });
    it('should ignore cap rate percentages', () => {
        const result = service.parseLoanFromRemarks('', 'Investment opportunity with 8% cap rate. Assumable financing available.');
        assert.equal(result.interestRate, null);
    });
    it('should reject isolated high rates without loan context', () => {
        const result = service.parseLoanFromRemarks('', 'Great rental. 8% return.');
        assert.equal(result.interestRate, null);
    });
    it('should parse 15-year term from remarks', () => {
        const result = service.parseLoanFromRemarks('', 'Assumable FHA loan at 4.5% on a 15-year mortgage. Balance $210,000.');
        assert.equal(result.originalTermMonths, 180);
    });
    it('should prefer private remarks content when public also has numbers', () => {
        const result = service.parseLoanFromRemarks('VA loan at 2.65%. Balance $313,000.', 'Listed at 4% below market with great HOA.');
        assert.equal(result.loanType, 'VA');
        assert.equal(result.interestRate, 2.65);
        assert.equal(result.currentBalance, 313000);
    });
});
describe('AssumableLoanDataService.calculateOriginalLoan', () => {
    const service = makeService();
    it('should calculate original loan from balance', () => {
        const original = service.calculateOriginalLoan({
            currentBalance: 313000,
            interestRate: 2.65,
            monthsElapsed: 76,
            totalMonths: 360,
        });
        assert.ok(original != null);
        assert.ok(Math.abs(original - 368466) < 100);
    });
    it('should return null when inputs are incomplete', () => {
        assert.equal(service.calculateOriginalLoan({
            currentBalance: 313000,
            interestRate: null,
            monthsElapsed: 76,
        }), null);
        assert.equal(service.calculateOriginalLoan({
            currentBalance: null,
            interestRate: 2.65,
            monthsElapsed: 76,
        }), null);
    });
});
describe('AssumableLoanDataService.calculateRemainingBalance', () => {
    const service = makeService();
    it('round-trips with calculateOriginalLoan', () => {
        const original = 368466;
        const rate = 2.65;
        const monthsPaid = 76;
        const balance = service.calculateRemainingBalance(original, rate, 360, monthsPaid);
        assert.ok(balance != null);
        const back = service.calculateOriginalLoan({
            currentBalance: balance,
            interestRate: rate,
            monthsElapsed: monthsPaid,
        });
        assert.ok(back != null);
        assert.ok(Math.abs(back - original) < 5);
    });
});
describe('AssumableLoanDataService helpers', () => {
    const service = makeService();
    it('getDefaultDownPayment by loan type', () => {
        assert.equal(service.getDefaultDownPayment('VA'), 0);
        assert.equal(service.getDefaultDownPayment('FHA'), 3.5);
        assert.equal(service.getDefaultDownPayment('Conventional'), 20);
        assert.equal(service.getDefaultDownPayment(null), 20);
    });
    it('calculateMonthsElapsed from sold date', () => {
        const now = new Date('2026-07-14T00:00:00.000Z');
        const months = service.calculateMonthsElapsed('2020-03-14T00:00:00.000Z', now);
        // ~76 months between Mar 2020 and Jul 2026
        assert.ok(months >= 74 && months <= 78);
    });
    it('listingTermsIncludeAssumable', () => {
        assert.equal(listingTermsIncludeAssumable({ ListingTerms: 'Cash,Conventional,Assumable' }), true);
        assert.equal(listingTermsIncludeAssumable({ ListingTerms: ['Cash', 'Assumable'] }), true);
        assert.equal(listingTermsIncludeAssumable({ ListingTerms: 'Cash,Conventional' }), false);
        assert.equal(listingTermsIncludeAssumable(undefined), false);
    });
    it('isPurchaseSale rejects leases and rent-like closes', () => {
        assert.equal(isPurchaseSale({
            soldDate: '2023-06-23',
            soldPrice: 6000,
            listPrice: 6200,
            lastStatus: 'Lsd',
        }), false);
        assert.equal(isPurchaseSale({
            soldDate: '2020-03-14',
            soldPrice: 400000,
            listPrice: 410000,
            lastStatus: 'Sld',
        }), true);
        assert.equal(isPurchaseSale({
            soldDate: '2023-06-23',
            soldPrice: 6000,
            listPrice: 6200,
            lastStatus: 'Sld',
        }, { listPrice: 1_200_000 }), false);
    });
});
//# sourceMappingURL=assumableLoanData.test.js.map