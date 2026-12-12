/**
 * Check if we can estimate down payment/loan type from:
 * 1. Reverse calculation from current balance (if mentioned)
 * 2. Public property records / county assessor data
 * 3. Free APIs
 */
import axios from 'axios'
import dotenv from 'dotenv'

dotenv.config({ path: './backend/.env' })

const REPLIERS_API_KEY = process.env.REPLIERS_API_KEY
const REPLIERS_BASE_URL = 'https://api.repliers.io'

// ============================================================================
// METHOD 1: Reverse Calculate from Current Balance (if mentioned in remarks)
// ============================================================================
async function reverseCalculateFromBalance() {
  console.log('═'.repeat(80))
  console.log('METHOD 1: REVERSE CALCULATE FROM CURRENT BALANCE')
  console.log('═'.repeat(80))
  console.log('\nIf remarks mention current balance + interest rate, we can estimate down payment\n')
  
  try {
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 20,
        fields: 'mlsNumber,address,listPrice,raw.PrivateRemarks,raw.PublicRemarks'
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: { indexes: null }
    })
    
    console.log(`Analyzing ${response.data.listings.length} assumable listings...\n`)
    
    const extractableListings = []
    
    for (const listing of response.data.listings) {
      const remarks = [
        listing.raw?.PrivateRemarks || '',
        listing.raw?.PublicRemarks || ''
      ].join(' ')
      
      // Extract balance
      const balanceMatches = remarks.match(/balance[:\s]+\$?([\d,]+)/i) ||
                            remarks.match(/\$?([\d,]+)\s+balance/i) ||
                            remarks.match(/loan\s+amount[:\s]+\$?([\d,]+)/i) ||
                            remarks.match(/approximate[ly]*\s+\$?([\d,]+)\s+balance/i)
      
      // Extract interest rate
      const rateMatches = remarks.match(/(\d+\.?\d*)\s*%/g)
      
      if (balanceMatches && rateMatches) {
        const currentBalance = parseInt(balanceMatches[1].replace(/,/g, ''))
        const interestRate = parseFloat(rateMatches[0].replace('%', ''))
        
        // Get purchase history
        try {
          const historyResponse = await axios.get(`${REPLIERS_BASE_URL}/listings/history`, {
            params: {
              boardId: 175,
              streetNumber: listing.address.streetNumber,
              streetName: listing.address.streetName,
              city: listing.address.city,
              zip: listing.address.zip,
              unitNumber: listing.address.unitNumber || undefined
            },
            headers: {
              'REPLIERS-API-KEY': REPLIERS_API_KEY
            }
          })
          
          const lastSale = historyResponse.data.history
            ?.filter(h => h.soldDate && h.soldPrice)
            ?.sort((a, b) => new Date(b.soldDate) - new Date(a.soldDate))[0]
          
          if (lastSale) {
            const purchasePrice = lastSale.soldPrice
            const purchaseDate = new Date(lastSale.soldDate)
            const monthsElapsed = Math.round((new Date() - purchaseDate) / (1000 * 60 * 60 * 24 * 30))
            
            // Reverse calculate original loan amount using amortization formula
            // P = current balance
            // We need to find original loan L
            // Using: Balance = L * [(1 + r)^n - (1 + r)^p] / [(1 + r)^n - 1]
            // Where r = monthly rate, n = total months (360), p = months paid
            
            const monthlyRate = interestRate / 100 / 12
            const totalMonths = 360 // Assume 30-year
            const monthsPaid = monthsElapsed
            
            // Simplified reverse calculation
            // This assumes standard 30-year amortization
            const factor1 = Math.pow(1 + monthlyRate, totalMonths)
            const factor2 = Math.pow(1 + monthlyRate, monthsPaid)
            
            const originalLoan = currentBalance * (factor1 - 1) / (factor1 - factor2)
            const estimatedDownPayment = purchasePrice - originalLoan
            const downPaymentPercent = (estimatedDownPayment / purchasePrice) * 100
            
            // Determine likely loan type
            let loanType = 'Unknown'
            if (downPaymentPercent < 1) {
              loanType = 'VA (0% down)'
            } else if (downPaymentPercent >= 1 && downPaymentPercent < 7) {
              loanType = 'FHA (3.5% down) or VA'
            } else if (downPaymentPercent >= 7 && downPaymentPercent < 15) {
              loanType = 'Conventional (10% down)'
            } else if (downPaymentPercent >= 15) {
              loanType = 'Conventional (20%+ down)'
            }
            
            extractableListings.push({
              mlsNumber: listing.mlsNumber,
              address: `${listing.address.city}`,
              purchasePrice,
              purchaseDate: purchaseDate.toLocaleDateString(),
              monthsElapsed,
              currentBalance,
              interestRate,
              originalLoan: Math.round(originalLoan),
              downPayment: Math.round(estimatedDownPayment),
              downPaymentPercent: downPaymentPercent.toFixed(1),
              loanType
            })
          }
        } catch (err) {
          // Skip if history not available
        }
      }
    }
    
    if (extractableListings.length > 0) {
      console.log(`✅ Found ${extractableListings.length} listings with enough data to estimate:\n`)
      
      extractableListings.forEach(item => {
        console.log('─'.repeat(80))
        console.log(`MLS: ${item.mlsNumber} | ${item.address}`)
        console.log(`Purchase: $${item.purchasePrice.toLocaleString()} on ${item.purchaseDate}`)
        console.log(`Current Balance: $${item.currentBalance.toLocaleString()} at ${item.interestRate}%`)
        console.log(`Months Elapsed: ${item.monthsElapsed}`)
        console.log()
        console.log(`📊 CALCULATED:`)
        console.log(`  Original Loan: $${item.originalLoan.toLocaleString()}`)
        console.log(`  Down Payment: $${item.downPayment.toLocaleString()} (${item.downPaymentPercent}%)`)
        console.log(`  Likely Type: ${item.loanType}`)
        console.log()
      })
    } else {
      console.log('❌ No listings have both balance + rate + purchase history')
      console.log('   Most listings only mention one or the other\n')
    }
    
    return extractableListings.length
    
  } catch (error) {
    console.error('Error:', error.message)
    return 0
  }
}

// ============================================================================
// METHOD 2: Check if Repliers has tax/assessment data that might help
// ============================================================================
async function checkTaxRecords() {
  console.log('\n' + '═'.repeat(80))
  console.log('METHOD 2: TAX RECORDS & ASSESSMENT DATA')
  console.log('═'.repeat(80))
  console.log('\nProperty tax records sometimes include mortgage/lien information\n')
  
  try {
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: 175,
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 1,
        fields: 'mlsNumber,taxes,raw.ParcelNumber,raw.TaxAnnualAmount,raw.TaxYear,address'
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: { indexes: null }
    })
    
    const listing = response.data.listings[0]
    if (listing) {
      console.log(`Sample listing: ${listing.mlsNumber}`)
      console.log(`Taxes:`, listing.taxes)
      console.log(`Parcel #:`, listing.raw?.ParcelNumber || 'Not available')
      console.log()
      console.log('💡 Property tax records typically show:')
      console.log('   • Assessed value')
      console.log('   • Tax amount')
      console.log('   • Parcel ID')
      console.log('   ❌ But NOT mortgage details (private)')
    }
  } catch (error) {
    console.error('Error:', error.message)
  }
}

// ============================================================================
// METHOD 3: Research free public records APIs
// ============================================================================
async function researchPublicRecordsAPIs() {
  console.log('\n' + '═'.repeat(80))
  console.log('METHOD 3: FREE PUBLIC RECORDS APIs')
  console.log('═'.repeat(80))
  
  console.log('\n📋 FLORIDA PUBLIC PROPERTY RECORDS:\n')
  
  console.log('1. COUNTY PROPERTY APPRAISER (Free, Public)')
  console.log('   • Each Florida county maintains property records')
  console.log('   • Available data:')
  console.log('     ✓ Sale history (deed transfers)')
  console.log('     ✓ Sale prices')
  console.log('     ✓ Sale dates')
  console.log('     ❌ Mortgage amounts (not always public)')
  console.log('     ❌ Loan type (not recorded)')
  console.log('   • Examples:')
  console.log('     - Broward: bcpa.net')
  console.log('     - Miami-Dade: miamidade.county-taxes.com')
  console.log('     - Palm Beach: pbcgov.org/papa')
  console.log('   • No unified API - each county different')
  console.log()
  
  console.log('2. COUNTY CLERK OF COURT (Free, Public)')
  console.log('   • Records all deeds and mortgages')
  console.log('   • Available data:')
  console.log('     ✓ Deed amounts (sometimes)')
  console.log('     ✓ Mortgage documents recorded')
  console.log('     ✓ Lender names')
  console.log('     ❌ Exact loan amounts (redacted in many cases)')
  console.log('     ❌ Interest rates (private)')
  console.log('   • Access: Usually requires scraping PDFs')
  console.log()
  
  console.log('3. ATTOM DATA API (Commercial - has free tier)')
  console.log('   • Website: https://api.gateway.attomdata.com')
  console.log('   • Free tier: 1,000 calls/month')
  console.log('   • Available data:')
  console.log('     ✓ Property details')
  console.log('     ✓ Sale history')
  console.log('     ✓ AVM (automated valuation)')
  console.log('     ? Mortgage data (varies by plan)')
  console.log('   • Cost: $0 (free tier) to $$$')
  console.log()
  
  console.log('4. REALTOR.COM / ZILLOW APIs')
  console.log('   • RapidAPI has scraper APIs')
  console.log('   • Available data:')
  console.log('     ✓ Listing details')
  console.log('     ✓ Sale history')
  console.log('     ❌ Mortgage details (not public)')
  console.log('   • Cost: Free tier limited, then $$')
  console.log()
  
  console.log('5. COUNTY TAX COLLECTOR APIs')
  console.log('   • Some counties offer APIs for tax data')
  console.log('   • Available data:')
  console.log('     ✓ Current taxes')
  console.log('     ✓ Assessment history')
  console.log('     ✓ Property characteristics')
  console.log('     ❌ Mortgage information (not their domain)')
  console.log()
}

// ============================================================================
// METHOD 4: Test one county property appraiser (example)
// ============================================================================
async function testPalmBeachPropertyAppraiser() {
  console.log('\n' + '═'.repeat(80))
  console.log('METHOD 4: TEST PALM BEACH COUNTY PROPERTY APPRAISER')
  console.log('═'.repeat(80))
  console.log('\nTrying to access public property data...\n')
  
  // Sample property in Palm Beach Gardens (from our assumable listing)
  // Address: 19 Lexington Lane B, Palm Beach Gardens, FL 33418
  
  console.log('🔍 Attempting to query Palm Beach County Property Appraiser API...')
  console.log('   Address: 19 Lexington Lane B, Palm Beach Gardens')
  console.log()
  
  // Try a few potential API endpoints
  const endpoints = [
    'https://www.pbcgov.org/papa/api/property',
    'https://www.pbcgov.org/api/property',
    'https://api.pbcgov.org/property'
  ]
  
  for (const endpoint of endpoints) {
    try {
      console.log(`Testing: ${endpoint}`)
      const response = await axios.get(endpoint, {
        params: {
          address: '19 LEXINGTON LANE',
          city: 'PALM BEACH GARDENS'
        },
        timeout: 3000
      })
      console.log('✅ Success! Response:', response.data)
      return
    } catch (error) {
      console.log(`❌ ${error.code || error.message}`)
    }
  }
  
  console.log()
  console.log('💡 REALITY CHECK:')
  console.log('   • Most county websites require web scraping (no clean API)')
  console.log('   • Data is public but access is intentionally difficult')
  console.log('   • Would need to build scrapers for each county')
  console.log('   • Even then, mortgage amounts often not shown publicly')
}

// ============================================================================
// MAIN
// ============================================================================
async function main() {
  const foundWithReverseCalc = await reverseCalculateFromBalance()
  await checkTaxRecords()
  await researchPublicRecordsAPIs()
  await testPalmBeachPropertyAppraiser()
  
  console.log('\n\n' + '═'.repeat(80))
  console.log('FINAL RECOMMENDATION: BEST APPROACH')
  console.log('═'.repeat(80))
  
  console.log('\n✅ WHAT WORKS:')
  console.log(`   • ${foundWithReverseCalc > 0 ? '✓' : '×'} Reverse calculation when balance + rate mentioned`)
  console.log(`     Found: ${foundWithReverseCalc} listings with enough data`)
  console.log()
  
  console.log('❌ WHAT DOESN\'T WORK:')
  console.log('   • Free APIs for mortgage amounts (data not public)')
  console.log('   • County records (require scraping, often incomplete)')
  console.log('   • Commercial APIs (expensive, still limited mortgage data)')
  console.log()
  
  console.log('💡 RECOMMENDED SOLUTION:')
  console.log()
  console.log('   1️⃣  PARSE REMARKS (Primary Method)')
  console.log('      • Extract: loan type, balance, rate when mentioned')
  console.log('      • ~20-30% of assumable listings have this data')
  console.log('      • When found: auto-fill calculator + show "verified" badge')
  console.log()
  console.log('   2️⃣  SMART DEFAULTS (Fallback)')
  console.log('      • User selects loan type from dropdown')
  console.log('      • Pre-set down payment based on type:')
  console.log('        - VA: 0%')
  console.log('        - FHA: 3.5%')
  console.log('        - Conventional: 20%')
  console.log('        - Custom: user enters %')
  console.log()
  console.log('   3️⃣  REVERSE CALCULATION (When possible)')
  console.log('      • If balance mentioned but not down payment')
  console.log('      • Calculate backwards from balance + time + rate')
  console.log('      • Show as "estimated" with disclaimer')
  console.log()
  console.log('   4️⃣  CONTACT AGENT (Always)')
  console.log('      • Add "Verify with listing agent" button')
  console.log('      • Link to agent contact info')
  console.log('      • Show disclaimer: "Calculator for estimation only"')
  console.log()
  
  console.log('📊 EXPECTED ACCURACY:')
  console.log('   • 20-30% of listings: Can auto-fill from remarks')
  console.log('   • 70-80% of listings: User selects manually')
  console.log('   • All listings: Get accurate purchase date + price from history')
  console.log()
  
  console.log('🎯 THIS APPROACH PROVIDES:')
  console.log('   ✓ No external API costs')
  console.log('   ✓ No web scraping needed')
  console.log('   ✓ Works with existing Repliers data')
  console.log('   ✓ Smart auto-fill when data available')
  console.log('   ✓ Reasonable estimates otherwise')
  console.log('   ✓ Clear transparency with users')
}

main().catch(console.error)
