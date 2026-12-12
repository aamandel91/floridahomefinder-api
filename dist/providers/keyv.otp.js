import Keyv from 'keyv';
const otpStore = new Keyv({ namespace: 'otp' });
otpStore.on('error', (err) => console.error('OTP Keyv error', err));
export { otpStore };
//# sourceMappingURL=keyv.otp.js.map