import Keyv from 'keyv'

const blocklist = new Keyv({ namespace: 'blocklist' })
blocklist.on('error', (err: Error) => console.error('Blocklist Keyv error', err))

export { blocklist }
