import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const AdminUserSchema = new Schema({
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true },
    firstName: { type: String },
    lastName: { type: String },
    role: { type: String, default: 'admin' },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
export const AdminUserModel = mongoose.models['AdminUser'] ||
    mongoose.model('AdminUser', AdminUserSchema);
//# sourceMappingURL=AdminUser.js.map