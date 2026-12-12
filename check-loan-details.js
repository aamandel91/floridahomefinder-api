/**
 * Script to find loan details for assumable loan calculator
 * We need: start date, term, interest rate, balance, original amount
 * Usage: node backend/check-loan-details.js
 */

import axios from 'axios'
import dotenv from 'dotenv'

dotenv.config({ path: './backend/.env' })

const REPLIERS_API_KEY = process.env.REPLIERS_API_KEY
const REPLIERS_BASE_URL = 'https://api.repliers.io'

async function searchForLoanFields() {
  try {
    console.log('🔍 Searching for loan detail fields in assumable listings...\n')
    
    // Get a few assumable loan listings with ALL raw fields
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 5
        // Don't specify fields - get everything to see all available raw fields
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: {
        indexes: null
      }
    })
    
    console.log(`Found ${response.data.count} total assumable listings`)
    console.log(`Analyzing first ${response.data.listings.length} listings...\n`)
    
    // Collect all raw field names across all listings
    const allRawFields = new Set()
    const loanRelatedFields = new Set()
    
    response.data.listings.forEach(listing => {
      if (listing.raw) {
        Object.keys(listing.raw).forEach(key => {
          allRawFields.add(key)
          
          // Check if field might be loan-related
          const lowerKey = key.toLowerCase()
          if (lowerKey.includes('loan') || 
              lowerKey.includes('mortgage') ||
              lowerKey.includes('financ') ||
              lowerKey.includes('assumable') ||
              lowerKey.includes('interest') ||
              lowerKey.includes('rate') ||
              lowerKey.includes('balance') ||
              lowerKey.includes('payment') ||
              lowerKey.includes('term') ||
              lowerKey.includes('origination')) {
            loanRelatedFields.add(key)
          }
        })
      }
    })
    
    console.log('=' .repeat(80))
    console.log('LOAN-RELATED RAW FIELDS FOUND')
    console.log('='.repeat(80))
    
    if (loanRelatedFields.size > 0) {
      Array.from(loanRelatedFields).sort().forEach(field => {
        console.log(`  ✓ raw.${field}`)
      })
    } else {
      console.log('  ⚠️  No obvious loan-related fields found')
    }
    
    // Show sample values for assumable listings
    console.log('\n' + '='.repeat(80))
    console.log('SAMPLE ASSUMABLE LISTINGS - ALL RAW FIELDS')
    console.log('='.repeat(80))
    
    response.data.listings.forEach((listing, index) => {
      console.log(`\n${'─'.repeat(80)}`)
      console.log(`Listing ${index + 1}: ${listing.mlsNumber} - $${listing.listPrice?.toLocaleString()}`)
      console.log(`Address: ${listing.address?.full || listing.address?.streetNumber} ${listing.address?.streetName}, ${listing.address?.city}`)
      console.log(`${'─'.repeat(80)}`)
      
      if (listing.raw) {
        console.log('\nALL RAW FIELDS:')
        const sortedKeys = Object.keys(listing.raw).sort()
        sortedKeys.forEach(key => {
          const value = listing.raw[key]
          const displayValue = typeof value === 'string' && value.length > 100 
            ? value.substring(0, 100) + '...' 
            : value
          console.log(`  ${key}: ${JSON.stringify(displayValue)}`)
        })
      } else {
        console.log('  No raw fields')
      }
    })
    
    // List all unique raw fields found
    console.log('\n' + '='.repeat(80))
    console.log(`ALL UNIQUE RAW FIELDS (${allRawFields.size} total)`)
    console.log('='.repeat(80))
    console.log(Array.from(allRawFields).sort().join('\n'))
    
  } catch (error) {
    console.error('Error:', error.message)
    if (error.response) {
      console.error('Response status:', error.response.status)
      console.error('Response data:', JSON.stringify(error.response.data, null, 2))
    }
  }
}

// Try to fetch with specific loan-related field requests
async function trySpecificLoanFields() {
  try {
    console.log('\n\n' + '='.repeat(80))
    console.log('TESTING SPECIFIC LOAN FIELD REQUESTS')
    console.log('='.repeat(80))
    
    const potentialLoanFields = [
      'raw.LoanAmount',
      'raw.LoanBalance', 
      'raw.LoanInterestRate',
      'raw.LoanTerm',
      'raw.LoanType',
      'raw.LoanOriginationDate',
      'raw.MortgageAmount',
      'raw.MortgageBalance',
      'raw.MortgageRate',
      'raw.MortgagePayment',
      'raw.FinancingAmount',
      'raw.InterestRate',
      'raw.PaymentAmount',
      'raw.OriginalLoanAmount',
      'raw.CurrentLoanBalance',
      'raw.MonthlyPayment',
      'raw.RemainingBalance',
      'raw.LoanToValue',
      'raw.AssumableMortgage',
      'raw.AssumableAmount',
      'raw.AssumableBalance',
      'raw.ExistingLoanAmount',
      'raw.ExistingLoanBalance',
      'raw.ExistingMortgageAmount',
      'raw.ExistingMortgageBalance',
      'raw.SellerFinancing'
    ]
    
    console.log('\nTrying to fetch the following fields:')
    potentialLoanFields.forEach(f => console.log(`  ${f}`))
    
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 3,
        fields: ['mlsNumber', 'listPrice', 'address', ...potentialLoanFields].join(',')
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: {
        indexes: null
      }
    })
    
    console.log(`\nFetched ${response.data.listings.length} listings`)
    
    response.data.listings.forEach((listing, index) => {
      console.log(`\nListing ${index + 1}: ${listing.mlsNumber}`)
      if (listing.raw && Object.keys(listing.raw).length > 0) {
        console.log('  Found raw fields:')
        Object.keys(listing.raw).forEach(key => {
          console.log(`    ${key}: ${listing.raw[key]}`)
        })
      } else {
        console.log('  ⚠️  None of the requested loan fields returned data')
      }
    })
    
  } catch (error) {
    console.error('Error in specific field test:', error.message)
  }
}

async function main() {
  await searchForLoanFields()
  await trySpecificLoanFields()
  
  console.log('\n\n' + '='.repeat(80))
  console.log('SUMMARY: ASSUMABLE LOAN CALCULATOR DATA')
  console.log('='.repeat(80))
  console.log('\n📋 WHAT WE NEED:')
  console.log('  1. ❓ Loan Start Date / Origination Date')
  console.log('  2. ❓ Loan Term (e.g., 30 years)')
  console.log('  3. ❓ Interest Rate')
  console.log('  4. ❓ Original Loan Amount')
  console.log('  5. ❓ Current Loan Balance')
  console.log('  6. ❓ Monthly Payment')
  console.log('\n🔍 FINDINGS:')
  console.log('  Check the output above to see which fields are actually available.')
  console.log('\n💡 IF NOT AVAILABLE IN MLS:')
  console.log('  → Buyers typically need to contact listing agent for loan details')
  console.log('  → Consider adding manual input fields in your calculator')
  console.log('  → Some states require sellers to disclose loan details in disclosures')
}

main().catch(console.error)
