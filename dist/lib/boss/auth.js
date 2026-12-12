import { createHmac } from 'crypto';
import debugging from 'debug';
const debug = debugging('repliers:lib:boss:auth');
export const isFromFollowUpBoss = (context, signature, key) => {
    const validSignature = createHmac('sha256', key)
        .update(Buffer.from(context).toString('base64'))
        .digest('hex');
    debug('valid signature %s', validSignature);
    return signature === validSignature;
};
//# sourceMappingURL=auth.js.map