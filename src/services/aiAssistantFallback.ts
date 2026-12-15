/**
 * Plain replies for the AI assistant when the chat model can't answer
 * (no OPENAI_API_KEY, OpenAI down). The MLS search still runs, so the
 * visitor gets the map/list update plus an honest one-line reply instead of
 * an error.
 */

export type FallbackReplyInput = {
  spanish: boolean
  /** false = the message did not turn into a home search. */
  hasFilters: boolean
  matchCount: number | null | undefined
}

const EXAMPLE_EN = '"3 bed homes in Boca Raton under $1.5M with a pool"'
const EXAMPLE_ES = '"casas de 3 habitaciones en Boca Raton con piscina por menos de $1.5M"'

export function fallbackAssistantReply(input: FallbackReplyInput): string {
  const { spanish, hasFilters, matchCount } = input

  if (!hasFilters) {
    return spanish
      ? `Puedo ayudarle a buscar casas. Pruebe algo como ${EXAMPLE_ES}. Para otras preguntas, contacte a nuestro equipo.`
      : `I can help you search for homes. Try something like ${EXAMPLE_EN}. For other questions, contact our team.`
  }

  if (matchCount === 0) {
    return spanish
      ? 'Ninguna casa coincide con esa búsqueda en este momento. Pruebe un precio más alto, menos habitaciones o una ciudad cercana.'
      : 'No homes match that search right now. Try a higher price, fewer beds or a nearby city.'
  }

  if (typeof matchCount === 'number') {
    const n = matchCount.toLocaleString('en-US')
    return spanish
      ? `Listo. Actualicé el mapa y la lista: ${n} casas coinciden ahora. Dígame qué cambiar, como el precio, las habitaciones o la ciudad.`
      : `Done. I updated the map and list: ${n} homes match right now. Tell me what to change, like price, beds or city.`
  }

  return spanish
    ? 'Listo. Actualicé el mapa y la lista con su búsqueda.'
    : 'Done. I updated the map and list to your search.'
}
