import { VTourModel } from '../models/VTour.js'

export enum VtourLinkType {
  youtube = 'youtube',
  text = 'text',
}

export interface VtourLinks {
  type: VtourLinkType
  title: string
  url: string
}

export class VtourRepository {
  async create(params: { id: string; owner_id: number; data: unknown }) {
    try {
      const doc = await VTourModel.create({
        vtourId: params.id,
        ownerId: String(params.owner_id),
        data: params.data as Record<string, unknown>,
      })
      return [this.toRow(doc.toObject())]
    } catch (err: any) {
      if (err?.code === 11000) return []
      throw err
    }
  }

  async remove(id: string) {
    const result = await VTourModel.deleteOne({ vtourId: id })
    return result.deletedCount ?? 0
  }

  async update(id: string, params: { data?: unknown }) {
    const result = await VTourModel.updateOne(
      { vtourId: id },
      { $set: { data: params.data } },
    )
    return result.modifiedCount ?? 0
  }

  async getOne(id: string) {
    const doc = await VTourModel.findOne({ vtourId: id }).lean()
    if (!doc) return undefined
    return this.toRow(doc)
  }

  private toRow(doc: {
    vtourId: string
    ownerId?: string
    data: unknown
    createdAt?: Date
    updatedAt?: Date
  }) {
    return {
      id: doc.vtourId,
      owner_id: doc.ownerId ? Number(doc.ownerId) : undefined,
      data: doc.data,
      created_at: doc.createdAt,
      updated_at: doc.updatedAt,
    }
  }
}
