import { tenant } from '../config/tenant.config.js'
import type { Club } from '../types/club.js'
import type { ClubDocument, ClubKeyFacts } from '../types/clubContent.js'
import { redactGatedClubDocuments } from './clubDocumentsPublic.js'
import { clubFeeSeasonLabel, syncClubMetaTitleFeeSeason } from './clubFeeSeason.js'
import { formatFeesVerifiedOn } from './formatFeesVerifiedOn.js'
import { breadcrumbSchema, faqSchema, placeSchema } from './clubStructuredData.js'
import { hasTemplatePlaceholder, scrubClubPlaceholders, stringHasClubPlaceholder } from './clubTemplatePlaceholder.js'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function clubCentroid(club: Club): { lat: number; lng: number } | null {
  const rings =
    club.repliersFilters?.map?.length
      ? club.repliersFilters.map
      : club.boundary?.length
        ? club.boundary
        : null
  if (!rings?.[0]?.length) return null
  const ring = rings[0]
  let sumLat = 0
  let sumLng = 0
  for (const [lng, lat] of ring) {
    sumLat += lat
    sumLng += lng
  }
  return { lat: sumLat / ring.length, lng: sumLng / ring.length }
}

function hasKeyFacts(facts: ClubKeyFacts | null | undefined): boolean {
  if (!facts) return false
  return Object.values(facts).some((v) => {
    const text = String(v ?? '').trim()
    return text && !stringHasClubPlaceholder(text)
  })
}

function hasRealFeeContent(club: Club): boolean {
  const dues = club.duesRange?.trim() ?? ''
  if (dues && !stringHasClubPlaceholder(dues) && /\d/.test(dues)) return true
  return (club.feeRows ?? []).some((row) => {
    const amount = row.amount?.trim() ?? ''
    const fee = row.fee?.trim() ?? ''
    return (amount && /\d/.test(amount)) || (fee && /\d/.test(fee) && !stringHasClubPlaceholder(fee))
  })
}

function buildSectionsVisible(club: Club): Record<string, boolean> {
  return {
    overview:
      Boolean(club.aiSummary?.trim()) || hasKeyFacts(club.keyFacts) || (club.highlights?.length ?? 0) > 0,
    video: (club.videos?.length ?? 0) > 0,
    living:
      Boolean(club.guideContent?.trim()) ||
      Boolean(club.bestFor?.trim()) ||
      (club.prosCons?.pros?.length ?? 0) > 0 ||
      (club.prosCons?.cons?.length ?? 0) > 0,
    fees: hasRealFeeContent(club),
    faqs: (club.faqs?.filter((f) => f.question?.trim() && f.answer?.trim()).length ?? 0) > 0,
    documents: (club.documents?.length ?? 0) > 0,
  }
}

function renderKeyFacts(facts: ClubKeyFacts | undefined): string {
  if (!facts) return ''
  const rows = Object.entries(facts).filter(([, v]) => v != null && String(v).trim())
  if (!rows.length) return ''
  const items = rows
    .map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`)
    .join('')
  return `<section id="key-facts"><h2>Key facts</h2><dl>${items}</dl></section>`
}

function renderFaqs(faqs: Club['faqs']): string {
  const list = (faqs ?? []).filter((f) => f.question?.trim() && f.answer?.trim())
  if (!list.length) return ''
  const items = list
    .map(
      (f) =>
        `<details><summary>${escapeHtml(f.question)}</summary><p>${escapeHtml(f.answer)}</p></details>`,
    )
    .join('')
  return `<section id="faqs"><h2>FAQs</h2>${items}</section>`
}

function renderDocuments(docs: ClubDocument[]): string {
  if (!docs.length) return ''
  const items = docs
    .map((d) => {
      const access = d.access === 'public' ? 'public' : 'gated'
      const href = d.url?.trim() ? ` href="${escapeHtml(d.url)}"` : ''
      const link = d.url?.trim() ? `<a${href}>${escapeHtml(d.title)}</a>` : escapeHtml(d.title)
      return `<li>${link} <em>(${access})</em></li>`
    })
    .join('')
  return `<section id="documents"><h2>Documents</h2><ul>${items}</ul></section>`
}

function renderFees(club: Club): string {
  if (!hasRealFeeContent(club)) return ''
  const verified = formatFeesVerifiedOn(club.feesVerifiedOn)
  const season = clubFeeSeasonLabel(club.feesVerifiedOn)
  const parts: string[] = [
    `<h2>${escapeHtml(club.name)} membership cost &amp; HOA fees (${escapeHtml(season)})</h2>`,
  ]
  if (verified) parts.push(`<p><strong>Fees last verified ${escapeHtml(verified)}</strong></p>`)
  if (club.duesRange?.trim() && !stringHasClubPlaceholder(club.duesRange)) {
    parts.push(`<p>Dues range: ${escapeHtml(club.duesRange.trim())}</p>`)
  }
  const rows = (club.feeRows ?? []).filter(
    (r) => (r.amount && /\d/.test(r.amount)) || (r.fee && /\d/.test(r.fee)),
  )
  if (rows.length) {
    const tr = rows
      .map(
        (r) =>
          `<tr><td>${escapeHtml(r.fee)}</td><td>${escapeHtml(r.amount ?? '')}</td><td>${escapeHtml(r.frequency ?? '')}</td></tr>`,
      )
      .join('')
    parts.push(`<table><thead><tr><th>Fee</th><th>Amount</th><th>Frequency</th></tr></thead><tbody>${tr}</tbody></table>`)
  }
  if (club.feesSource?.trim()) {
    parts.push(`<p>Source: ${escapeHtml(club.feesSource.trim())}.</p>`)
  }
  return `<section id="fees">${parts.join('')}</section>`
}

export interface ClubPagePreview {
  slug: string
  status: Club['status']
  canonicalUrl: string
  title: string
  metaDescription: string
  sectionsVisible: Record<string, boolean>
  jsonLd: Array<Record<string, unknown>>
  html: string
}

export function buildClubPagePreview(club: Club, city?: { name: string; slug: string } | null): ClubPagePreview {
  const published = scrubClubPlaceholders(club)
  const baseUrl = tenant.brand.siteUrl
  const citySlug = published.citySlug ?? city?.slug ?? null
  const cityName = city?.name ?? published.repliersFilters?.city?.[0] ?? 'Florida'
  const pagePath = citySlug ? `/${citySlug}/${published.slug}` : `/club/${published.slug}`
  const pageUrl = `${baseUrl}${pagePath}`

  const rawMetaTitle =
    published.metaTitle && !hasTemplatePlaceholder(published.metaTitle) ? published.metaTitle : undefined
  const metaTitle =
    syncClubMetaTitleFeeSeason(rawMetaTitle, published, hasRealFeeContent(published)) ??
    rawMetaTitle
  const metaDescription =
    published.metaDescription && !hasTemplatePlaceholder(published.metaDescription)
      ? published.metaDescription
      : undefined
  const title = metaTitle
    ? `${metaTitle} | ${tenant.brand.siteName}`
    : `${published.name} Homes for Sale | ${tenant.brand.siteName}`
  const description =
    metaDescription ||
    (published.description && !hasTemplatePlaceholder(published.description) ? published.description : '') ||
    `Explore ${published.name}. Browse homes for sale in this club community on ${tenant.brand.siteName}.`

  const centroid = clubCentroid(published)
  const origin =
    published.gateCoords?.lat != null && published.gateCoords?.lng != null
      ? { lat: published.gateCoords.lat, lng: published.gateCoords.lng }
      : centroid

  const breadcrumbItems = [
    { name: 'Home', url: baseUrl },
    ...(citySlug ? [{ name: cityName, url: `${baseUrl}/${citySlug}` }] : []),
    { name: published.name, url: pageUrl },
  ]

  const faqsForSchema = (published.faqs ?? []).filter((f) => f.question?.trim() && f.answer?.trim())
  const jsonLd: Array<Record<string, unknown>> = [
    breadcrumbSchema(breadcrumbItems),
    placeSchema({
      name: published.name,
      cityName,
      state: 'FL',
      url: pageUrl,
      lat: origin?.lat,
      lng: origin?.lng,
      streetAddress: published.gateAddress?.trim() || undefined,
    }),
  ]
  if (faqsForSchema.length) jsonLd.push(faqSchema(faqsForSchema))

  const documents = redactGatedClubDocuments(published.documents)
  const sections: string[] = []
  if (published.aiSummary?.trim()) {
    sections.push(`<section id="overview"><p>${escapeHtml(published.aiSummary)}</p></section>`)
  }
  if (published.description?.trim() && !hasTemplatePlaceholder(published.description)) {
    sections.push(`<section id="about"><p>${escapeHtml(published.description)}</p></section>`)
  }
  sections.push(renderKeyFacts(published.keyFacts ?? undefined))
  if (published.guideContent?.trim()) {
    sections.push(
      `<section id="living-guide"><h2>${escapeHtml(published.guideTitle?.trim() || `Living in ${published.name}`)}</h2>${published.guideContent}</section>`,
    )
  }
  sections.push(renderFees(published))
  sections.push(renderFaqs(published.faqs))
  sections.push(renderDocuments(documents))
  const body = sections.filter(Boolean).join('\n')

  const jsonLdScripts = jsonLd
    .map((block) => `<script type="application/ld+json">${JSON.stringify(block)}</script>`)
    .join('\n')

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}"/>
${jsonLdScripts}
</head>
<body data-club-preview="true">
<article data-club-slug="${escapeHtml(published.slug)}">
<h1>${escapeHtml(published.name)}</h1>
${body}
</article>
</body>
</html>`

  return {
    slug: published.slug,
    status: published.status,
    canonicalUrl: pageUrl,
    title,
    metaDescription: description,
    sectionsVisible: buildSectionsVisible(published),
    jsonLd,
    html,
  }
}