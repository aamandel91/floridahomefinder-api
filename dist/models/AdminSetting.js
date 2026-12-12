import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const AdminSettingSchema = new Schema({
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, required: true },
    description: { type: String },
    updatedBy: { type: String },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
AdminSettingSchema.index({ orgId: 1 });
export const AdminSettingModel = mongoose.models['AdminSetting'] ||
    mongoose.model('AdminSetting', AdminSettingSchema);
//# sourceMappingURL=AdminSetting.js.map