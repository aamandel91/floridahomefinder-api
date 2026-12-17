/**
 * Visits and leads that came from an AI assistant (ChatGPT, Perplexity,
 * Gemini, Copilot, Claude). They show as their own "ai_assistant" source in
 * the traffic report (Andy 2026-12-17, Sierra webinar: ~19% of Buddy Blake's
 * leads came from ChatGPT). Found by the referring site or utm_source
 * (ChatGPT adds utm_source=chatgpt.com to links it cites).
 */
export const AI_ASSISTANT_SOURCE = 'ai_assistant'

/** Host or utm_source (lowercase) of an AI assistant; also used as a Mongo $regexMatch pattern. */
export const AI_ASSISTANT_PATTERN =
  '(^|\\.)(chatgpt\\.com|chat\\.openai\\.com|openai\\.com|perplexity\\.ai|gemini\\.google\\.com|bard\\.google\\.com|copilot\\.microsoft\\.com|claude\\.ai|you\\.com|phind\\.com|meta\\.ai|grok\\.com)$|^(chatgpt|openai|perplexity|gemini|copilot|claude)$'

const RE = new RegExp(AI_ASSISTANT_PATTERN)

export function isAiAssistant(hostOrSource?: string | null): boolean {
  const v = (hostOrSource || '').trim().toLowerCase().replace(/^www\./, '')
  return Boolean(v) && RE.test(v)
}
