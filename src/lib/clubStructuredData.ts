export type JsonLdObject = Record<string, unknown>

export function breadcrumbSchema(items: Array<{ name: string; url: string }>): JsonLdObject {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  }
}

export function placeSchema(params: {
  cityName: string
  state?: string
  lat?: number
  lng?: number
  url: string
  name?: string
  streetAddress?: string
}): JsonLdObject {
  const placeName = params.name ?? params.cityName
  const address: JsonLdObject = {
    '@type': 'PostalAddress',
    addressLocality: params.cityName,
    addressRegion: params.state || 'FL',
    addressCountry: 'US',
  }
  if (params.streetAddress?.trim()) address.streetAddress = params.streetAddress.trim()
  const schema: JsonLdObject = {
    '@context': 'https://schema.org',
    '@type': 'Place',
    name: placeName,
    url: params.url,
    address,
  }
  if (typeof params.lat === 'number' && typeof params.lng === 'number') {
    schema.geo = { '@type': 'GeoCoordinates', latitude: params.lat, longitude: params.lng }
  }
  return schema
}

export function faqSchema(faqs: Array<{ question: string; answer: string }>): JsonLdObject {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  }
}