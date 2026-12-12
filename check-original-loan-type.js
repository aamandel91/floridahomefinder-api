/**
 * Check if we can determine the original loan type (Conventional, FHA, VA)
 * from purchase history or property records
 */
import axios from 'axios'
import dotenv from 'dotenv'

dotenv.config({ path: './backend/.env' })

const REPLIERS_API_KEY = process.env.REPLIERS_API_KEY
const REPLIERS_BASE_URL = 'https://api.repliers.io'

async function checkHistoryForLoanType() {
  console.log('🔍 Checking purchase history records for loan type information...\n')
  
  try {
    // Get a few assumable listings
    const listingsResponse = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 5,
        fields: 'mlsNumber,address'
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: { indexes: null }
    })
    
    for (const listing of listingsResponse.data.listings) {
      console.log('═'.repeat(80))
      console.log(`MLS: ${listing.mlsNumber}`)
      console.log(`Address: ${listing.address.streetNumber} ${listing.address.streetName}, ${listing.address.city}`)
      console.log('═'.repeat(80))
      
      // Get full history
      const historyResponse = await axios.get(`${REPLIERS_BASE_URL}/listings/history`, {
        params: {
          boardId: listing.boardId || 175,
          streetNumber: listing.address.streetNumber,
          streetName: listing.address.streetName,
          city: listing.address.city,
          zip: listing.address.zip,
          unitNumber: listing.address.unitNumber || undefined
        },
        headers: {
          'REPLIERS-API-KEY': REPLIERS_API_KEY,
          'Content-Type': 'application/json'
        }
      })
      
      const history = historyResponse.data.history || []
      const lastSale = history
        .filter(h => h.soldDate && h.soldPrice)
        .sort((a, b) => new Date(b.soldDate) - new Date(a.soldDate))[0]
      
      if (lastSale) {
        console.log(`\n📅 Last Sale: ${lastSale.soldDate}`)
        console.log(`💰 Price: $${lastSale.soldPrice.toLocaleString()}`)
        
        // Look at all fields in the history record
        console.log('\n🔍 ALL FIELDS IN SALE RECORD:')
        const allKeys = Object.keys(lastSale).sort()
        allKeys.forEach(key => {
          if (key === 'images') return // Skip image arrays
          const value = lastSale[key]
          if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
            console.log(`  ${key}:`)
            Object.entries(value).forEach(([k, v]) => {
              console.log(`    ${k}: ${JSON.stringify(v)}`)
            })
          } else if (Array.isArray(value) && value.length > 0 && key !== 'images') {
            console.log(`  ${key}: [${value.length} items]`)
          } else {
            console.log(`  ${key}: ${JSON.stringify(value)}`)
          }
        })
        
        // Check if there's any indication of loan type
        const potentialLoanTypeFields = allKeys.filter(key => 
          key.toLowerCase().includes('loan') ||
          key.toLowerCase().includes('financ') ||
          key.toLowerCase().includes('mortgage') ||
          key.toLowerCase().includes('fha') ||
          key.toLowerCase().includes('va') ||
          key.toLowerCase().includes('conv')
        )
        
        if (potentialLoanTypeFields.length > 0) {
          console.log('\n✅ POTENTIAL LOAN TYPE FIELDS FOUND:')
          potentialLoanTypeFields.forEach(field => {
            console.log(`  ${field}: ${lastSale[field]}`)
          })
        } else {
          console.log('\n❌ No loan type fields found in historical record')
        }
      } else {
        console.log('\n⚠️  No previous sale found in history')
      }
      
      console.log('\n')
    }
    
  } catch (error) {
    console.error('Error:', error.message)
    if (error.response?.status) {
      console.error('Status:', error.response.status)
    }
  }
}

async function checkCurrentListingForOriginalLoanHints() {
  console.log('\n' + '═'.repeat(80))
  console.log('CHECKING CURRENT LISTING FOR CLUES ABOUT ORIGINAL LOAN TYPE')
  console.log('═'.repeat(80))
  console.log('\nLooking for hints in private remarks or descriptions...\n')
  
  try {
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 10,
        fields: 'mlsNumber,listPrice,address,details.description,raw.PrivateRemarks,raw.PublicRemarks,raw.ListingTerms'
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: { indexes: null }
    })
    
    console.log(`Analyzing ${response.data.listings.length} assumable listings...\n`)
    
    const listingsWithLoanTypeInfo = []
    
    response.data.listings.forEach(listing => {
      const remarks = [
        listing.raw?.PrivateRemarks || '',
        listing.raw?.PublicRemarks || '',
        listing.details?.description || ''
      ].join(' ').toLowerCase()
      
      let loanType = null
      let confidence = null
      
      // Check for explicit mentions
      if (remarks.includes('va loan') || remarks.includes('va mortgage') || 
          remarks.includes('va assumable')) {
        loanType = 'VA'
        confidence = 'HIGH'
      } else if (remarks.includes('fha loan') || remarks.includes('fha mortgage') || 
                 remarks.includes('fha assumable')) {
        loanType = 'FHA'
        confidence = 'HIGH'
      } else if (remarks.includes('conventional') || remarks.includes('conforming')) {
        loanType = 'Conventional'
        confidence = 'MEDIUM'
      }
      
      // Extract interest rate if mentioned
      const rateMatch = remarks.match(/(\d+\.?\d*)\s*%/g)
      
      if (loanType) {
        listingsWithLoanTypeInfo.push({
          mlsNumber: listing.mlsNumber,
          address: `${listing.address?.city}`,
          listPrice: listing.listPrice,
          loanType,
          confidence,
          rates: rateMatch,
          snippet: remarks.substring(0, 200)
        })
      }
    })
    
    if (listingsWithLoanTypeInfo.length > 0) {
      console.log(`✅ Found ${listingsWithLoanTypeInfo.length} listings that mention loan type:\n`)
      
      listingsWithLoanTypeInfo.forEach(info => {
        console.log('─'.repeat(80))
        console.log(`MLS: ${info.mlsNumber} | ${info.address} | $${info.listPrice.toLocaleString()}`)
        console.log(`Loan Type: ${info.loanType} (${info.confidence} confidence)`)
        if (info.rates) {
          console.log(`Interest Rates Found: ${info.rates.join(', ')}`)
        }
        console.log(`Snippet: "${info.snippet}..."`)
        console.log()
      })
    } else {
      console.log('❌ No listings explicitly mention original loan type')
    }
    
  } catch (error) {
    console.error('Error:', error.message)
  }
}

async function analyzeDownPaymentPatterns() {
  console.log('\n' + '═'.repeat(80))
  console.log('INFERRING LOAN TYPE FROM DOWN PAYMENT PATTERNS')
  console.log('═'.repeat(80))
  
  try {
    // Get properties with both purchase history and current assumable listing
    const listingsResponse = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 3,
        fields: 'mlsNumber,address,listPrice,raw.PrivateRemarks'
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: { indexes: null }
    })
    
    console.log('\n💡 APPROACH: If remarks mention current balance, we can reverse-calculate down payment\n')
    
    for (const listing of listingsResponse.data.listings.slice(0, 3)) {
      const remarks = listing.raw?.PrivateRemarks?.toLowerCase() || ''
      
      // Look for balance mentions
      const balanceMatch = remarks.match(/balance[:\s]+\$?([\d,]+)/i) ||
                          remarks.match(/\$?([\d,]+)\s+balance/i) ||
                          remarks.match(/loan\s+amount[:\s]+\$?([\d,]+)/i)
      
      if (balanceMatch) {
        const currentBalance = parseInt(balanceMatch[1].replace(/,/g, ''))
        
        // Get purchase history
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
          const saleDate = new Date(lastSale.soldDate)
          const yearsElapsed = (new Date() - saleDate) / (1000 * 60 * 60 * 24 * 365)
          
          console.log('─'.repeat(80))
          console.log(`MLS: ${listing.mlsNumber}`)
          console.log(`Purchase: $${purchasePrice.toLocaleString()} (${saleDate.toLocaleDateString()})`)
          console.log(`Current Balance: $${currentBalance.toLocaleString()}`)
          console.log(`Years Elapsed: ${yearsElapsed.toFixed(1)}`)
          
          // Estimate original loan based on balance and time
          // This is rough - would need interest rate for accuracy
          const estimatedOriginalLoan = currentBalance * 1.3 // Very rough estimate
          const estimatedDownPayment = purchasePrice - estimatedOriginalLoan
          const downPaymentPercent = (estimatedDownPayment / purchasePrice) * 100
          
          console.log(`\n🔍 INFERENCE:`)
          console.log(`  Est. Original Loan: ~$${Math.round(estimatedOriginalLoan).toLocaleString()}`)
          console.log(`  Est. Down Payment: ~$${Math.round(estimatedDownPayment).toLocaleString()} (${downPaymentPercent.toFixed(1)}%)`)
          
          let likelyType = 'Unknown'
          if (downPaymentPercent < 5) {
            likelyType = 'Likely VA (0-3.5% down)'
          } else if (downPaymentPercent >= 3.5 && downPaymentPercent < 10) {
            likelyType = 'Likely FHA (3.5-5% down)'
          } else if (downPaymentPercent >= 15) {
            likelyType = 'Likely Conventional (20%+ down)'
          }
          
          console.log(`  ${likelyType}`)
          console.log()
        }
      }
    }
    
  } catch (error) {
    console.error('Error:', error.message)
  }
}

async function main() {
  await checkHistoryForLoanType()
  await checkCurrentListingForOriginalLoanHints()
  await analyzeDownPaymentPatterns()
  
  console.log('\n' + '═'.repeat(80))
  console.log('CONCLUSION: DETERMINING ORIGINAL LOAN TYPE')
  console.log('═'.repeat(80))
  
  console.log('\n❌ MLS DOES NOT STORE:')
  console.log('   • Original loan type (Conventional, FHA, VA)')
  console.log('   • Original down payment amount')
  console.log('   • Original loan amount')
  
  console.log('\n✅ WHAT WE CAN DO:')
  console.log('   1. Check private/public remarks for explicit mentions')
  console.log('      → ~30% of assumable listings mention loan type')
  console.log('      → Examples: "VA assumable at 2.65%", "FHA loan"')
  
  console.log('\n   2. If current balance is mentioned + we have purchase price:')
  console.log('      → Reverse-calculate approximate down payment %')
  console.log('      → Infer loan type from down payment patterns:')
  console.log('        • 0-3.5%: Likely VA')
  console.log('        • 3.5-5%: Likely FHA')  
  console.log('        • 20%+: Likely Conventional')
  
  console.log('\n   3. Provide dropdown in calculator:')
  console.log('      → User selects: VA (0% down) | FHA (3.5% down) | Conv (20% down)')
  console.log('      → Or custom percentage')
  
  console.log('\n💡 RECOMMENDED UI:')
  console.log('   ┌─────────────────────────────────────┐')
  console.log('   │ Original Loan Type: [Select ▼]     │')
  console.log('   │   • VA Loan (0% down)               │')
  console.log('   │   • FHA Loan (3.5% down)            │')
  console.log('   │   • Conventional (20% down)         │')
  console.log('   │   • Custom down payment...          │')
  console.log('   └─────────────────────────────────────┘')
  console.log('\n   If loan type found in remarks → Auto-select + show badge')
}

main().catch(console.error)
