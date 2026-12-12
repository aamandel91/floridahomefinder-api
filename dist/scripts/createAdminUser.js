import 'dotenv/config';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { AdminUserModel } from '../models/AdminUser.js';
const scryptAsync = promisify(crypto.scrypt);
const [, , email, password, flag] = process.argv;
const forceReset = flag === '--reset';
if (!email || !password) {
    console.error('Usage: npm run create-admin <email> <password> [--reset]');
    process.exit(1);
}
const uri = process.env['MONGODB_URI'];
if (!uri) {
    console.error('MONGODB_URI is not set in .env');
    process.exit(1);
}
await mongoose.connect(uri);
const hashPassword = async (pw) => {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = (await scryptAsync(pw, salt, 64));
    return `${salt}:${derived.toString('hex')}`;
};
const existing = await AdminUserModel.findOne({ email: email.toLowerCase() });
if (existing) {
    if (!forceReset) {
        console.error(`Admin user already exists: ${email}`);
        console.error(`To reset the password, run:  npm run create-admin ${email} <newpassword> --reset`);
        await mongoose.disconnect();
        process.exit(1);
    }
    existing.passwordHash = await hashPassword(password);
    await existing.save();
    console.log(`Password updated for: ${email}`);
}
else {
    await AdminUserModel.create({
        email: email.toLowerCase(),
        passwordHash: await hashPassword(password),
        role: 'admin',
    });
    console.log(`Admin user created: ${email}`);
}
await mongoose.disconnect();
//# sourceMappingURL=createAdminUser.js.map