import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const VTourSchema = new Schema({
    vtourId: { type: String, required: true, unique: true },
    ownerId: { type: String },
    data: { type: Schema.Types.Mixed, default: {} },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
export const VTourModel = mongoose.models['VTour'] || mongoose.model('VTour', VTourSchema);
//# sourceMappingURL=VTour.js.map