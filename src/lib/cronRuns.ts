import type { Request, Response, NextFunction } from 'express'
import config from '../config.js'
import { CronRunModel, type ICronRun } from '../models/CronRun.js'

/** Best effort: a failed write must never break the job itself. */
export async function recordCronRun(run: Partial<ICronRun> & Pick<ICronRun, 'job' | 'source' | 'status' | 'startedAt'>): Promise<void> {
  try {
    await CronRunModel.create(run)
  } catch {
    // Mongo down or not connected: the Jobs page just misses this run.
  }
}

/** Header the admin "Run now" button sets so the run is labeled manual. */
export const MANUAL_RUN_HEADER = 'x-cron-trigger'

/**
 * Cron router middleware: records every authorized /cron/<job> request.
 * A 202 reply means the job keeps running detached, so it is stored as "started".
 */
export function trackCronRequests(req: Request, res: Response, next: NextFunction): void {
  const secret = config.cron.secret
  const job = req.path.replace(/^\//, '').split('/')[0] ?? ''
  if (!secret || req.headers['x-cron-secret'] !== secret || !job || job === 'runs') {
    next()
    return
  }
  const startedAt = new Date()
  const trigger = req.headers[MANUAL_RUN_HEADER] === 'manual' ? 'manual' : 'schedule'
  res.on('finish', () => {
    const finishedAt = new Date()
    const code = res.statusCode
    void recordCronRun({
      job,
      source: 'backend',
      status: code === 202 ? 'started' : code < 400 ? 'ok' : 'failed',
      httpStatus: code,
      trigger,
      startedAt,
      finishedAt,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    })
  })
  next()
}

/** Runs an in-process (node-cron) job and records the run. Errors are rethrown. */
export async function trackScheduledJob<T>(job: string, fn: () => Promise<T>): Promise<T> {
  const startedAt = new Date()
  try {
    const result = await fn()
    const finishedAt = new Date()
    await recordCronRun({ job, source: 'backend', status: 'ok', trigger: 'schedule', startedAt, finishedAt, durationMs: finishedAt.getTime() - startedAt.getTime() })
    return result
  } catch (err) {
    const finishedAt = new Date()
    await recordCronRun({
      job,
      source: 'backend',
      status: 'failed',
      trigger: 'schedule',
      error: (err instanceof Error ? err.message : String(err)).slice(0, 500),
      startedAt,
      finishedAt,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    })
    throw err
  }
}
