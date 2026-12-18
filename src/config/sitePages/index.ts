import { CONVENTIONAL_LOANS_MARKDOWN } from './conventionalLoans.js'
import { FHA_LOANS_MARKDOWN } from './fhaLoans.js'
import { MORTGAGE_RATES_MARKDOWN } from './mortgageRates.js'
import {
  AFFORDABILITY_CALCULATOR_MARKDOWN,
  MORTGAGE_CALCULATOR_MARKDOWN,
  MORTGAGE_HUB_MARKDOWN,
} from './mortgageTools.js'
import { VA_LOANS_MARKDOWN } from './vaLoans.js'

/**
 * Built-in content pages (Admin > Content Pages). An admin edit is saved in
 * the SitePage collection and replaces the built-in copy; "Reset" deletes it.
 * Admins can also add pages. The text is Markdown; `{LENDER}` becomes the
 * mortgage partner set in Admin > Buttons & Offers. On a line of its own,
 * `{RATES}` draws this week's Freddie Mac rates with the rate history chart and
 * `{LOAN_COMPARE}` the FHA / VA / conventional chart for a $500,000 home.
 *
 * Only sections the website has a route for can hold pages.
 */
export const SITE_PAGE_SECTIONS = ['mortgage'] as const
export type SitePageSection = (typeof SITE_PAGE_SECTIONS)[number]

/** Tool drawn above the text. */
export const SITE_PAGE_WIDGETS = ['none', 'rates', 'payment-calculator', 'affordability-calculator'] as const
export type SitePageWidget = (typeof SITE_PAGE_WIDGETS)[number]

export interface SitePageContent {
  /** URL path without the leading slash: "mortgage" (section hub) or "mortgage/fha-loans-florida". */
  path: string
  /** The H1. */
  title: string
  /** Google title; blank = title. */
  metaTitle: string
  metaDescription: string
  /** One or two sentences for the hub's card and the "more guides" list. */
  summary: string
  widget: SitePageWidget
  /** Sort order in lists (low first). */
  order: number
  markdown: string
  published: boolean
}

export const DEFAULT_SITE_PAGES: SitePageContent[] = [
  {
    path: 'mortgage',
    title: 'Mortgage Guides for South Florida Home Buyers',
    metaTitle: 'South Florida Mortgage Guides, Rates & Calculators',
    metaDescription:
      'FHA, VA and conventional loan guides, this week\'s mortgage rates, and payment calculators with South Florida property taxes, insurance and HOA fees.',
    summary: '',
    widget: 'none',
    order: 0,
    markdown: MORTGAGE_HUB_MARKDOWN,
    published: true,
  },
  {
    path: 'mortgage/current-mortgage-rates-florida',
    title: 'Current Mortgage Rates in Florida',
    metaTitle: 'Current Mortgage Rates in Florida | 30-Year, FHA, VA & More',
    metaDescription:
      'See current mortgage rate trends in Florida and learn how credit score, loan type, and down payment affect your interest rate. Updated rate guidance and examples.',
    summary: "This week's 30-year and 15-year averages, and what moves the rate you'd actually get.",
    widget: 'rates',
    order: 10,
    markdown: MORTGAGE_RATES_MARKDOWN,
    published: true,
  },
  {
    path: 'mortgage/mortgage-calculator-florida',
    title: 'South Florida Mortgage Calculator',
    metaTitle: 'Mortgage Calculator With Florida Taxes, Insurance & HOA',
    metaDescription:
      'Estimate your full monthly payment in Broward, Palm Beach, Miami-Dade, Martin or St. Lucie: principal, interest, property tax with homestead, insurance, PMI and HOA.',
    summary: 'Your full monthly payment, with South Florida property taxes, insurance, PMI and HOA.',
    widget: 'payment-calculator',
    order: 20,
    markdown: MORTGAGE_CALCULATOR_MARKDOWN,
    published: true,
  },
  {
    path: 'mortgage/how-much-house-can-i-afford-florida',
    title: 'How Much House Can I Afford in South Florida?',
    metaTitle: 'How Much House Can I Afford in Florida? Affordability Calculator',
    metaDescription:
      'Enter your income, debts and down payment to see a comfortable and a stretch home price in South Florida, with taxes, insurance and HOA included.',
    summary: 'A comfortable price and a stretch price from your income, debts and down payment.',
    widget: 'affordability-calculator',
    order: 30,
    markdown: AFFORDABILITY_CALCULATOR_MARKDOWN,
    published: true,
  },
  {
    path: 'mortgage/fha-loans-florida',
    title: 'FHA Loans in Florida. The Ultimate Guide',
    metaTitle: 'FHA Loans in Florida | 3.5% Down Payment Options',
    metaDescription:
      'Learn how FHA loans work in Florida, including minimum credit score, 3.5% down payment requirements, loan limits, and mortgage insurance details.',
    summary: '3.5% down, credit rules, mortgage insurance, loan limits, and FHA condo approval.',
    widget: 'none',
    order: 40,
    markdown: FHA_LOANS_MARKDOWN,
    published: true,
  },
  {
    path: 'mortgage/va-loans-florida',
    title: 'VA Loans in Florida. 0% Down Mortgage for Veterans',
    metaTitle: 'VA Loans in Florida | 0% Down for Veterans',
    metaDescription:
      'Explore VA loan benefits in Florida including zero down payment, no PMI, funding fee details, and eligibility requirements for veterans and active duty service members.',
    summary: '0% down, no monthly PMI, the funding fee chart, eligibility, and VA condo approval.',
    widget: 'none',
    order: 50,
    markdown: VA_LOANS_MARKDOWN,
    published: true,
  },
  {
    path: 'mortgage/conventional-mortgage-florida',
    title: 'Conventional Loans in Florida. The Complete Guide',
    metaTitle: 'Conventional Mortgage in Florida | Down Payment & Credit Guide',
    metaDescription:
      'Understand how conventional loans work in Florida including down payment options, PMI rules, credit score requirements, and when conventional makes sense.',
    summary: 'Down payments from 3%, how PMI works and comes off, credit scores, and condo rules.',
    widget: 'none',
    order: 60,
    markdown: CONVENTIONAL_LOANS_MARKDOWN,
    published: true,
  },
]
