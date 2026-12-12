import Keyv from 'keyv'

const otpStore = new Keyv({ namespace: 'otp' })
otpStore.on('error', (err: Error) => console.error('OTP Keyv error', err))

export { otpStore }
