import config from '../config.js'
import { ClubModel } from '../models/Club.js'

export async function warmClubListings(): Promise<{
  warmed: number
  errors: number
  durationMs: number
  results: Array<{ slug: string; status: string; ms: number }>
}> {
  const startedAt = Date.now()
  const clubs = await ClubModel.find({ status: 'published' }).select('slug').lean()
  const origin = `http://127.0.0.1:${config.app.port}`
  const results: Array<{ slug: string; status: string; ms: number }> = []

  for (const club of clubs) {
    const t = Date.now()
    try {
      const upstream = await fetch(
        `${origin}/api/clubs/slug/${encodeURIComponent(club.slug)}/listings?resultsPerPage=24&includePins=1`,
        { signal: AbortSignal.timeout(25_000) },
      )
      results.push({
        slug: club.slug,
        status: upstream.ok ? 'warmed' : `error:${upstream.status}`,
        ms: Date.now() - t,
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      results.push({ slug: club.slug, status: `error:${msg.slice(0, 80)}`, ms: Date.now() - t })
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }

  return {
    warmed: results.filter((row) => row.status === 'warmed').length,
    errors: results.filter((row) => row.status.startsWith('error')).length,
    durationMs: Date.now() - startedAt,
    results,
  }
}
