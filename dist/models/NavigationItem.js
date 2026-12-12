import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const NavigationItemSchema = new Schema({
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
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
NavigationItemSchema.index({ orgId: 1, position: 1, orderIndex: 1 });
export const NavigationItemModel = mongoose.models['NavigationItem'] ||
    mongoose.model('NavigationItem', NavigationItemSchema);
//# sourceMappingURL=NavigationItem.js.map