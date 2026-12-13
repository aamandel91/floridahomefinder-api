import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * One background-job run, for the admin Jobs page.
 * Backend HTTP crons, backend in-process crons and the website's Vercel crons
 * all write here. Kept 30 days.
 */
export interface ICronRun extends Document {
  job: string
  /** backend = Render service, website = Vercel cron. */
  source: 'backend' | 'website'
  /** started = accepted and still running in the background (202). */
  status: 'ok' | 'failed' | 'started'
  httpStatus?: number
  trigger?: 'schedule' | 'manual'
  error?: string
  startedAt: Date
  finishedAt?: Date
  durationMs?: number
}

const CronRunSchema = new Schema<ICronRun>(
  {
    job: { type: String, required: true },
    source: { type: String, enum: ['backend', 'website'], required: true },
    status: { type: String, enum: ['ok', 'failed', 'started'], required: true },
    httpStatus: { type: Number },
    trigger: { type: String, enum: ['schedule', 'manual'] },
    error: { type: String },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date },
    durationMs: { type: Number },
  },
  { collection: 'cron_runs', ...defaultSchemaOptions },
)

CronRunSchema.index({ job: 1, startedAt: -1 })
CronRunSchema.index({ startedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 })

export const CronRunModel: Model<ICronRun> =
  mongoose.models['CronRun'] || mongoose.model<ICronRun>('CronRun', CronRunSchema)
