import type { Schema } from 'mongoose'

export const idTransform = {
  virtuals: true,
  transform(_doc: unknown, ret: Record<string, unknown>) {
    ret.id = String(ret._id)
    delete ret._id
    delete ret.__v
    return ret
  },
} as const

export const defaultSchemaOptions = {
  toJSON: idTransform,
  toObject: { virtuals: true },
} as const

export function applyIdTransform(schema: Schema): void {
  schema.set('toJSON', idTransform)
  schema.set('toObject', { virtuals: true })
}
