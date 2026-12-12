/**
 * Script to fetch raw Repliers listing data and inspect loan/financing fields
 * Usage: node backend/check-raw-loans.js
 */

import axios from 'axios'
import dotenv from 'dotenv'

dotenv.config({ path: './backend/.env' })

const REPLIERS_API_KEY = process.env.REPLIERS_API_KEY
const REPLIERS_BASE_URL = 'https://api.repliers.io'

async function fetchRawListings() {
  try {
    console.log('Fetching active listings with raw loan/financing fields...\n')
    
    // Fetch active listings with specific raw fields for loan/financing data
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177], // BeachesMLS and SEF/Miami MLS
        listingStatus: 'active',
        resultsPerPage: 5,
        type: 'sale',
        // Request raw MLS fields related to loans/financing
        fields: [
          'mlsNumber',
          'address',
          'listPrice',
          'raw.ListingTerms',
          'raw.FinancingTerms', 
          'raw.AssumableYN',
          'raw.LeaseConsideredYN',
          'raw.NewConstructionYN',
          'raw.ListingContractDate',
          'raw.AvailabilityDate',
          'raw.InternetAddressDisplayYN',
          'raw.InternetEntireListingDisplayYN',
          'raw.WaterfrontYN',
          'raw.PoolPrivateYN',
          'raw.AssociationFee',
          'raw.AssociationFeeFrequency',
          'raw.AssociationFeeIncludes',
          'raw.HOAFee',
          'raw.CustomProperty_Restrictions'
        ].join(',')
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: {
        indexes: null // Array params without brackets
      }
    })

    console.log(`Total listings found: ${response.data.count}`)
    console.log(`Page: ${response.data.page} of ${response.data.numPages}\n`)
    
    console.log('='.repeat(80))
    console.log('RAW LISTING DATA (first 10 listings)')
    console.log('='.repeat(80))
    
    // Print the full raw response for inspection
    console.log('\n--- FULL RESPONSE STRUCTURE ---')
    console.log(JSON.stringify(response.data, null, 2))
    
    console.log('\n\n--- INDIVIDUAL LISTINGS WITH LOAN/FINANCING DATA ---\n')
    
    if (response.data.listings && response.data.listings.length > 0) {
      response.data.listings.forEach((listing, index) => {
        console.log(`\n${'─'.repeat(80)}`)
        console.log(`Listing ${index + 1}: ${listing.mlsNumber}`)
        console.log(`${'─'.repeat(80)}`)
        console.log(`Address: ${listing.address?.full || 'N/A'}`)
        console.log(`List Price: $${listing.listPrice}`)
        
        // Check for raw object
        if (listing.raw) {
          console.log('\n📋 RAW FIELDS:')
          console.log(JSON.stringify(listing.raw, null, 2))
        } else {
          console.log('\n⚠️  No "raw" object found in listing')
        }
        
        // Check for specific loan-related fields at root level
        const loanFields = [
          'raw',
          'listingTerms', 
          'financingTerms',
          'assumableYN',
          'leaseConsideredYN'
        ]
        
        console.log('\n🔍 LOAN-RELATED FIELDS (root level):')
        loanFields.forEach(field => {
          if (listing[field] !== undefined) {
            console.log(`  ${field}: ${JSON.stringify(listing[field])}`)
          }
        })
        
        // Check mlsExtras if it exists
        if (listing.mlsExtras) {
          console.log('\n📦 MLS EXTRAS:')
          console.log(JSON.stringify(listing.mlsExtras, null, 2))
        }
      })
    } else {
      console.log('No listings returned')
    }
    
    console.log('\n\n' + '='.repeat(80))
    console.log('ANALYSIS COMPLETE')
    console.log('='.repeat(80))
    
    return response.data.listings
    
  } catch (error) {
    console.error('Error fetching listings:', error.message)
    if (error.response) {
      console.error('Response status:', error.response.status)
      console.error('Response data:', JSON.stringify(error.response.data, null, 2))
    }
    return []
  }
}

// Also try a single listing detail fetch
async function fetchSingleListingRaw(mlsNumber) {
  if (!mlsNumber) {
    console.log('\n\nSkipping single listing fetch (no MLS number provided)')
    return
  }
  
  try {
    console.log(`\n\n${'='.repeat(80)}`)
    console.log(`FETCHING SINGLE LISTING: ${mlsNumber}`)
    console.log('='.repeat(80))
    
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings/${mlsNumber}`, {
      params: {
        boardId: 175
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      }
    })

    console.log('\n--- COMPLETE RAW RESPONSE ---')
    console.log(JSON.stringify(response.data, null, 2))
    
    // Look for any field containing "loan", "financ", "terms", "assumable"
    console.log('\n\n--- SEARCHING FOR LOAN/FINANCING KEYWORDS ---')
    const searchObject = (obj, path = '') => {
      Object.keys(obj).forEach(key => {
        const fullPath = path ? `${path}.${key}` : key
        const value = obj[key]
        
        if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
          searchObject(value, fullPath)
        } else if (key.toLowerCase().includes('loan') || 
                   key.toLowerCase().includes('financ') || 
                   key.toLowerCase().includes('terms') || 
                   key.toLowerCase().includes('assumable') ||
                   key.toLowerCase().includes('cash')) {
          console.log(`  ${fullPath}: ${JSON.stringify(value)}`)
        }
      })
    }
    
    searchObject(response.data)
    
  } catch (error) {
    console.error(`Error fetching single listing ${mlsNumber}:`, error.message)
    if (error.response) {
      console.error('Response status:', error.response.status)
      console.error('Response data:', error.response.data)
    }
  }
}

// Run both fetches
async function main() {
  const listings = await fetchRawListings()
  
  // If we got listings, fetch details for the first one
  if (listings && listings.length > 0) {
    const firstMlsNumber = listings[0].mlsNumber
    await fetchSingleListingRaw(firstMlsNumber)
  }
}

main().catch(console.error)
