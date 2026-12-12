import Keyv from 'keyv';
const blocklist = new Keyv({ namespace: 'blocklist' });
blocklist.on('error', (err) => console.error('Blocklist Keyv error', err));
export { blocklist };
//# sourceMappingURL=keyv.blocklist.js.map