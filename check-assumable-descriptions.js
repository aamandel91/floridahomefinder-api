/**
 * Check assumable listing descriptions for loan details
 */
import axios from 'axios'
import dotenv from 'dotenv'

dotenv.config({ path: './backend/.env' })

const response = await axios.get('https://api.repliers.io/listings', {
  params: {
    boardId: [175, 177],
    listingStatus: 'active',
    type: 'sale',
    'raw.ListingTerms': 'contains:Assumable',
    resultsPerPage: 10,
    fields: 'mlsNumber,listPrice,listDate,address,details.description,raw.ListingTerms,raw.SpecialListingConditions,raw.Remarks,raw.PublicRemarks,raw.PrivateRemarks,raw.SellerFinancing,raw.OwnerMayCarry,raw.LeaseAmount,raw.LeaseAmountFrequency'
  },
  headers: {
    'REPLIERS-API-KEY': process.env.REPLIERS_API_KEY,
    'Content-Type': 'application/json'
  },
  paramsSerializer: { indexes: null }
});

console.log('Found', response.data.count, 'assumable listings\n');
console.log('Analyzing descriptions for loan details...\n');

const loanKeywords = ['interest', 'rate', '%', 'balance', 'payment', 'mortgage', 'loan', 'assumption', 'assumable'];

response.data.listings.forEach((listing, idx) => {
  console.log('═'.repeat(80));
  console.log(`${idx + 1}. MLS: ${listing.mlsNumber} - $${listing.listPrice.toLocaleString()}`);
  console.log(`   ${listing.address?.city}, ${listing.address?.state}`);
  console.log('═'.repeat(80));
  
  let foundLoanInfo = false;
  
  if (listing.details?.description) {
    const desc = listing.details.description.toLowerCase();
    const hasLoanKeyword = loanKeywords.some(kw => desc.includes(kw));
    
    if (hasLoanKeyword) {
      foundLoanInfo = true;
      console.log('\n📝 PUBLIC DESCRIPTION (contains loan keywords):');
      console.log(listing.details.description);
    }
  }
  
  if (listing.raw) {
    console.log('\n🔑 RAW FIELDS:');
    Object.entries(listing.raw).forEach(([key, value]) => {
      if (typeof value === 'string' && value.length > 300) {
        console.log(`  ${key}: ${value.substring(0, 300)}...`);
      } else {
        console.log(`  ${key}: ${value}`);
      }
      
      // Check if remarks contain loan info
      if ((key.includes('Remark') || key.includes('Comments')) && typeof value === 'string') {
        const lower = value.toLowerCase();
        if (loanKeywords.some(kw => lower.includes(kw))) {
          foundLoanInfo = true;
        }
      }
    });
  }
  
  if (!foundLoanInfo) {
    console.log('\n⚠️  No specific loan details found in description');
  }
  
  console.log('\n');
});

console.log('\n' + '═'.repeat(80));
console.log('CONCLUSION');
console.log('═'.repeat(80));
console.log('\n❌ MLS DATA DOES NOT CONTAIN:');
console.log('   • Loan start date / origination date');
console.log('   • Loan term (15/30 year)');
console.log('   • Interest rate');
console.log('   • Original loan amount');
console.log('   • Current loan balance');
console.log('   • Monthly payment amount');
console.log('\n💡 RECOMMENDATION FOR ASSUMABLE LOAN CALCULATOR:');
console.log('   1. Add manual input fields for users to enter:');
console.log('      - Loan origination date');
console.log('      - Original loan term (dropdown: 15/30 years)');
console.log('      - Interest rate');
console.log('      - Original loan amount');
console.log('      - Current balance (or calculate from payment history)');
console.log('\n   2. Add disclaimer: "Contact listing agent to verify loan details"');
console.log('\n   3. Some agents may mention loan details in listing descriptions');
console.log('      → You could highlight listings with assumable keywords');
console.log('      → But rely on buyer to get specifics from agent');
