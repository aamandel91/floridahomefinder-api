/**
 * Script to check for assumable loans and understand ListingContractDate
 * Usage: node backend/check-assumable-loans.js
 */

import axios from 'axios'
import dotenv from 'dotenv'

dotenv.config({ path: './backend/.env' })

const REPLIERS_API_KEY = process.env.REPLIERS_API_KEY
const REPLIERS_BASE_URL = 'https://api.repliers.io'

async function checkForAssumableLoans() {
  try {
    console.log('🔍 Searching for listings with AssumableYN field...\n')
    
    // First, let's try to filter for assumable loans specifically
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        resultsPerPage: 100, // Get more listings to find assumable ones
        type: 'sale',
        fields: [
          'mlsNumber',
          'address',
          'listPrice',
          'listDate',
          'raw.ListingTerms',
          'raw.AssumableYN',
          'raw.ListingContractDate',
          'raw.AvailabilityDate',
          'raw.ListingEntryDate'
        ].join(',')
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: {
        indexes: null
      }
    })

    console.log(`Total listings found: ${response.data.count}`)
    console.log(`Fetched: ${response.data.listings.length} listings\n`)
    
    // Count and analyze fields
    let hasListingTerms = 0
    let hasAssumableYN = 0
    let hasListingContractDate = 0
    let hasAvailabilityDate = 0
    let assumableYesCount = 0
    let assumableNoCount = 0
    let listingsWithAssumableInTerms = []
    
    const assumableListings = []
    const dateExamples = []
    
    response.data.listings.forEach(listing => {
      if (listing.raw) {
        if (listing.raw.ListingTerms) {
          hasListingTerms++
          if (listing.raw.ListingTerms.toLowerCase().includes('assumable')) {
            listingsWithAssumableInTerms.push({
              mlsNumber: listing.mlsNumber,
              listPrice: listing.listPrice,
              listingTerms: listing.raw.ListingTerms,
              assumableYN: listing.raw.AssumableYN || 'N/A'
            })
          }
        }
        
        if (listing.raw.AssumableYN !== undefined && listing.raw.AssumableYN !== null) {
          hasAssumableYN++
          if (listing.raw.AssumableYN === 'True' || listing.raw.AssumableYN === true) {
            assumableYesCount++
            assumableListings.push({
              mlsNumber: listing.mlsNumber,
              address: listing.address?.full || `${listing.address?.city}, ${listing.address?.state}`,
              listPrice: listing.listPrice,
              listingTerms: listing.raw.ListingTerms || 'N/A',
              assumableYN: listing.raw.AssumableYN
            })
          } else if (listing.raw.AssumableYN === 'False' || listing.raw.AssumableYN === false) {
            assumableNoCount++
          }
        }
        
        if (listing.raw.ListingContractDate) {
          hasListingContractDate++
        }
        
        if (listing.raw.AvailabilityDate) {
          hasAvailabilityDate++
        }
        
        // Collect date examples
        if (dateExamples.length < 5) {
          dateExamples.push({
            mlsNumber: listing.mlsNumber,
            listDate: listing.listDate,
            listingContractDate: listing.raw?.ListingContractDate || 'N/A',
            availabilityDate: listing.raw?.AvailabilityDate || 'N/A'
          })
        }
      }
    })
    
    console.log('=' .repeat(80))
    console.log('FIELD POPULATION STATISTICS')
    console.log('='.repeat(80))
    console.log(`Listings with raw.ListingTerms: ${hasListingTerms} / ${response.data.listings.length} (${((hasListingTerms/response.data.listings.length)*100).toFixed(1)}%)`)
    console.log(`Listings with raw.AssumableYN: ${hasAssumableYN} / ${response.data.listings.length} (${((hasAssumableYN/response.data.listings.length)*100).toFixed(1)}%)`)
    console.log(`Listings with raw.ListingContractDate: ${hasListingContractDate} / ${response.data.listings.length} (${((hasListingContractDate/response.data.listings.length)*100).toFixed(1)}%)`)
    console.log(`Listings with raw.AvailabilityDate: ${hasAvailabilityDate} / ${response.data.listings.length} (${((hasAvailabilityDate/response.data.listings.length)*100).toFixed(1)}%)`)
    
    console.log('\n' + '='.repeat(80))
    console.log('ASSUMABLE FIELD BREAKDOWN')
    console.log('='.repeat(80))
    console.log(`raw.AssumableYN = True: ${assumableYesCount}`)
    console.log(`raw.AssumableYN = False: ${assumableNoCount}`)
    console.log(`raw.AssumableYN not set: ${response.data.listings.length - hasAssumableYN}`)
    
    if (listingsWithAssumableInTerms.length > 0) {
      console.log('\n' + '='.repeat(80))
      console.log(`LISTINGS WITH "ASSUMABLE" IN ListingTerms (${listingsWithAssumableInTerms.length} found)`)
      console.log('='.repeat(80))
      listingsWithAssumableInTerms.forEach(l => {
        console.log(`\n${l.mlsNumber} - $${l.listPrice.toLocaleString()}`)
        console.log(`  ListingTerms: ${l.listingTerms}`)
        console.log(`  AssumableYN: ${l.assumableYN}`)
      })
    }
    
    if (assumableListings.length > 0) {
      console.log('\n' + '='.repeat(80))
      console.log(`LISTINGS WITH AssumableYN = TRUE (${assumableListings.length} found)`)
      console.log('='.repeat(80))
      assumableListings.forEach(l => {
        console.log(`\n${l.mlsNumber} - $${l.listPrice.toLocaleString()}`)
        console.log(`  Address: ${l.address}`)
        console.log(`  ListingTerms: ${l.listingTerms}`)
        console.log(`  AssumableYN: ${l.assumableYN}`)
      })
    } else {
      console.log('\n⚠️  No listings found with AssumableYN = True in this sample')
    }
    
    console.log('\n' + '='.repeat(80))
    console.log('DATE FIELD ANALYSIS')
    console.log('='.repeat(80))
    console.log('Understanding the relationship between dates:\n')
    dateExamples.forEach(ex => {
      console.log(`MLS: ${ex.mlsNumber}`)
      console.log(`  listDate (from API):        ${ex.listDate}`)
      console.log(`  ListingContractDate (raw):  ${ex.listingContractDate}`)
      console.log(`  AvailabilityDate (raw):     ${ex.availabilityDate}`)
      console.log()
    })
    
    console.log('📝 INTERPRETATION:')
    console.log('  • listDate: When the listing became active on MLS')
    console.log('  • ListingContractDate: Date seller signed listing agreement with agent')
    console.log('  • AvailabilityDate: Date property becomes available to buyers')
    console.log('  ➡️  ListingContractDate is NOT related to loan/financing dates')
    console.log('  ➡️  It refers to the listing contract between seller and realtor')
    
  } catch (error) {
    console.error('Error:', error.message)
    if (error.response) {
      console.error('Response status:', error.response.status)
      console.error('Response data:', JSON.stringify(error.response.data, null, 2))
    }
  }
}

// Try to search specifically for assumable loans using ListingTerms filter
async function searchAssumableLoansDirectly() {
  try {
    console.log('\n\n' + '='.repeat(80))
    console.log('ATTEMPTING DIRECT SEARCH FOR ASSUMABLE LOANS')
    console.log('='.repeat(80))
    console.log('Searching with filter: raw.ListingTerms contains "Assumable"\n')
    
    const response = await axios.get(`${REPLIERS_BASE_URL}/listings`, {
      params: {
        boardId: [175, 177],
        listingStatus: 'active',
        type: 'sale',
        'raw.ListingTerms': 'contains:Assumable',
        resultsPerPage: 10,
        fields: [
          'mlsNumber',
          'address',
          'listPrice',
          'raw.ListingTerms',
          'raw.AssumableYN'
        ].join(',')
      },
      headers: {
        'REPLIERS-API-KEY': REPLIERS_API_KEY,
        'Content-Type': 'application/json'
      },
      paramsSerializer: {
        indexes: null
      }
    })
    
    console.log(`Found ${response.data.count} listings with "Assumable" in ListingTerms\n`)
    
    if (response.data.listings.length > 0) {
      console.log('Sample assumable loan listings:')
      response.data.listings.slice(0, 5).forEach(listing => {
        console.log(`\n${listing.mlsNumber} - $${listing.listPrice.toLocaleString()}`)
        console.log(`  Address: ${listing.address?.full || listing.address?.city}`)
        console.log(`  ListingTerms: ${listing.raw?.ListingTerms || 'N/A'}`)
        console.log(`  AssumableYN: ${listing.raw?.AssumableYN || 'Not set'}`)
      })
    } else {
      console.log('⚠️  No listings found with "Assumable" in ListingTerms')
    }
    
  } catch (error) {
    console.error('Error in direct search:', error.message)
    if (error.response) {
      console.error('Response status:', error.response.status)
    }
  }
}

async function main() {
  await checkForAssumableLoans()
  await searchAssumableLoansDirectly()
  
  console.log('\n\n' + '='.repeat(80))
  console.log('SUMMARY')
  console.log('='.repeat(80))
  console.log('1. raw.AssumableYN may not be widely populated in the MLS data')
  console.log('2. Use raw.ListingTerms field instead - look for "Assumable" in the string')
  console.log('3. ListingContractDate is the date seller signed with agent (NOT loan-related)')
  console.log('4. For loan terms, rely on raw.ListingTerms field')
}

main().catch(console.error)
