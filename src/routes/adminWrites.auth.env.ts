/**
 * Loaded before adminWrites.auth.test.ts: config asserts these exist at import.
 * Generates a throwaway RSA key pair so the test can sign its own tokens.
 */
import { generateKeyPairSync } from 'node:crypto'

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})

process.env['MONGODB_URI'] = ''
process.env['MAPBOX_ACCESS_TOKEN'] ||= 'test'
process.env['REPLIERS_API_KEY'] ||= 'test'
process.env['JWT_PUBLIC_KEY'] = publicKey
process.env['JWT_PRIVATE_KEY'] = privateKey
