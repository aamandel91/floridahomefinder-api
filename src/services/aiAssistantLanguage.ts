/**
 * Spanish support for the AI assistant. Repliers NLP and the prompt filters
 * (aiAssistantPromptFilters) read English, so a Spanish message is
 * translated to English for the search and the reply is written in Spanish.
 * Kept in step with the web search bar's detector (web src/utils/nlpSpanish.ts).
 */

/** Words that only appear in Spanish searches (not in English ones). */
const STRONG_SPANISH = new Set([
  'casa', 'casas', 'habitacion', 'habitaciones', 'cuarto', 'cuartos', 'recamara',
  'recamaras', 'dormitorio', 'dormitorios', 'bano', 'banos', 'piscina', 'alberca',
  'venta', 'alquiler', 'menos', 'quiero', 'busco', 'buscando', 'apartamento',
  'apartamentos', 'condominio', 'condominios', 'garaje', 'construccion',
  'millones', 'dolares', 'barato', 'barata', 'economica', 'cerrada', 'muelle',
  'mascotas', 'cerca', 'hola', 'gracias', 'cuanto', 'cuantas', 'donde', 'tienen',
])

/**
 * True when the message has 2+ Spanish-only words, or 1 plus Spanish
 * accents/punctuation. One word alone is not enough ("Casa Del Mar" condos).
 */
export function looksSpanish(text: string): boolean {
  const plain = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const words = plain.match(/[a-z]+/g) ?? []
  const strong = words.filter((w) => STRONG_SPANISH.has(w)).length
  return strong >= 2 || (strong >= 1 && /[ñáéíóú¿¡]/i.test(text))
}

export const TRANSLATE_TO_ENGLISH_PROMPT =
  'Translate this Spanish real estate search into natural English for a home search engine. ' +
  'Keep place names, numbers and prices exactly (e.g. "700 mil" = "700k", "1,5 millones" = "1.5 million"). ' +
  'Return only the English search, nothing else.'
