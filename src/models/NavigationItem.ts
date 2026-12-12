import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IDropdownItem {
  label: string
  url: string
  icon?: string
  target?: string
}

export interface INavigationItem extends Document {
  orgId: mongoose.Types.ObjectId
  label: string
  type: string
  url?: string
  icon?: string
  position: string
  dropdownItems: IDropdownItem[]
  target: string
  cssClasses?: string
  visible: boolean
  orderIndex: number
  createdAt: Date
  updatedAt: Date
}

const NavigationItemSchema = new Schema<INavigationItem>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    label: { type: String, required: true },
    type: { type: String, required: true },
    url: { type: String },
    icon: { type: String },
    position: { type: String, required: true },
    dropdownItems: {
      type: [
        {
          label: { type: String, required: true },
          url: { type: String, required: true },
          icon: { type: String },
          target: { type: String },
        },
      ],
      default: [],
    },
    target: { type: String, default: '_self' },
    cssClasses: { type: String },
    visible: { type: Boolean, default: true },
    orderIndex: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

NavigationItemSchema.index({ orgId: 1, position: 1, orderIndex: 1 })

export const NavigationItemModel: Model<INavigationItem> =
  mongoose.models['NavigationItem'] ||
  mongoose.model<INavigationItem>('NavigationItem', NavigationItemSchema)
