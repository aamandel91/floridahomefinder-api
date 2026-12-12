/**
 * Check property purchase history to find loan origination dates
 * and original purchase prices
 */
import axios from 'axios'
import dotenv from 'dotenv'

dotenv.config({ path: './backend/.env' })

const REPLIERS_API_KEY = process.env.REPLIERS_API_KEY
const REPLIERS_BASE_URL = 'https://api.repliers.io'

async function getAssumableListingsWithHistory() {
  console.log('🔍 Fetching assumable listings with full history data...\n')
  
  try {
    // Get assumable listings with history/comparables fields
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 5,
        // Don't specify fields - get everything including history & comparables
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: { indexes: null }
    })
    
    console.log(`Found ${response.data.count} assumable listings\n`)
    console.log('Analyzing purchase history...\n')
    
    for (const listing of response.data.listings) {
      console.log('═'.repeat(80))
      console.log(`MLS: ${listing.mlsNumber} - $${listing.listPrice?.toLocaleString()}`)
      console.log(`Address: ${listing.address?.streetNumber} ${listing.address?.streetName}, ${listing.address?.city}`)
      console.log('═'.repeat(80))
      
      // Check for history array
      if (listing.history && Array.isArray(listing.history) && listing.history.length > 0) {
        console.log('\n📜 LISTING HISTORY:')
        listing.history.forEach((record, idx) => {
          console.log(`\n  ${idx + 1}. Event:`)
          console.log(`     Status: ${record.status} / ${record.lastStatus}`)
          console.log(`     List Price: $${record.listPrice?.toLocaleString() || 'N/A'}`)
          console.log(`     Sold Price: $${record.soldPrice?.toLocaleString() || 'N/A'}`)
          console.log(`     Sold Date: ${record.soldDate || 'N/A'}`)
          console.log(`     List Date: ${record.listDate || 'N/A'}`)
        })
      } else {
        console.log('\n⚠️  No history array in listing object')
      }
      
      // Check for comparables (might contain previous sales)
      if (listing.comparables && Array.isArray(listing.comparables) && listing.comparables.length > 0) {
        console.log('\n📊 COMPARABLES:')
        listing.comparables.slice(0, 3).forEach((comp, idx) => {
          console.log(`\n  ${idx + 1}. Comparable:`)
          console.log(`     Address: ${comp.address?.full || 'N/A'}`)
          console.log(`     Sold Price: $${comp.soldPrice?.toLocaleString() || 'N/A'}`)
          console.log(`     Sold Date: ${comp.soldDate || 'N/A'}`)
        })
      }
      
      console.log('\n')
    }
    
  } catch (error) {
    console.error('Error:', error.message)
    if (error.response) {
      console.error('Status:', error.response.status)
    }
  }
}

async function testHistoryEndpoint() {
  console.log('\n' + '═'.repeat(80))
  console.log('TESTING DEDICATED /listings/history ENDPOINT')
  console.log('═'.repeat(80))
  console.log('\nThis endpoint gets full property history by address...\n')
  
  try {
    // Try with a specific address from an assumable listing
    // First get one assumable listing
    const listingResponse = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 1,
        fields: 'mlsNumber,address'
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: { indexes: null }
    })
    
    const listing = listingResponse.data.listings[0]
    if (!listing) {
      console.log('No listings found')
      return
    }
    
    console.log(`Testing with: ${listing.address.streetNumber} ${listing.address.streetName}, ${listing.address.city}`)
    console.log(`MLS: ${listing.mlsNumber}\n`)
    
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
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      }
    })
    
    console.log('✅ HISTORY ENDPOINT RESPONSE:')
    console.log(JSON.stringify(historyResponse.data, null, 2))
    
    if (historyResponse.data.history && historyResponse.data.history.length > 0) {
      console.log('\n' + '─'.repeat(80))
      console.log('PROPERTY TRANSACTION HISTORY:')
      console.log('─'.repeat(80))
      
      historyResponse.data.history
        .filter(h => h.soldDate) // Only show actual sales
        .sort((a, b) => new Date(b.soldDate) - new Date(a.soldDate)) // Most recent first
        .forEach((sale, idx) => {
          console.log(`\n${idx + 1}. SALE:`)
          console.log(`   Date: ${sale.soldDate}`)
          console.log(`   Price: $${sale.soldPrice?.toLocaleString()}`)
          console.log(`   Days on Market: ${sale.daysOnMarket || 'N/A'}`)
          console.log(`   Status: ${sale.status} / ${sale.lastStatus}`)
          
          // Calculate years ago
          const saleDate = new Date(sale.soldDate)
          const yearsAgo = ((new Date() - saleDate) / (1000 * 60 * 60 * 24 * 365)).toFixed(1)
          console.log(`   📅 ${yearsAgo} years ago`)
        })
    }
    
  } catch (error) {
    console.error('Error:', error.message)
    if (error.response) {
      console.error('Status:', error.response.status)
      console.error('Data:', JSON.stringify(error.response.data, null, 2))
    }
  }
}

async function main() {
  await getAssumableListingsWithHistory()
  await testHistoryEndpoint()
  
  console.log('\n\n' + '═'.repeat(80))
  console.log('SUMMARY: LOAN ORIGINATION FROM PURCHASE HISTORY')
  console.log('═'.repeat(80))
  console.log('\n💡 IF HISTORY SHOWS LAST SALE:')
  console.log('   • Last sale date = Likely mortgage origination date')
  console.log('   • Last sale price = Can estimate original loan amount')
  console.log('   • Typical down payment: 20% (conventional) or 3.5-5% (FHA/VA)')
  console.log('   • Original loan ≈ Sale price × (1 - down payment %)')
  console.log('\n📊 EXAMPLE CALCULATION:')
  console.log('   Property sold: Jan 15, 2021 for $400,000')
  console.log('   Assuming 20% down: Original loan = $320,000')
  console.log('   Today: Nov 23, 2026 (5.86 years)')
  console.log('   If 30-year at 2.75%: Remaining balance ≈ $280,000')
  console.log('\n✅ WITH PURCHASE HISTORY WE CAN:')
  console.log('   1. Auto-fill loan origination date')
  console.log('   2. Estimate original loan amount')
  console.log('   3. Calculate remaining balance')
  console.log('   4. Only need user to provide: interest rate')
}

main().catch(console.error)
