import { Issuer } from 'openid-client';
import config from '../config.js';
const cache = {};
export async function getOAuthClient(provider) {
    if (cache[provider]) {
        return cache[provider];
    }
    if (provider === 'google') {
        const issuer = await Issuer.discover('https://accounts.google.com');
        cache[provider] = new issuer.Client({
            client_id: config.auth.oauth.google.client_id,
            client_secret: config.auth.oauth.google.client_secret,
            redirect_uris: [config.auth.oauth.google.redirect_uri],
        });
        return cache[provider];
    }
    const issuer = await Issuer.discover('https://www.facebook.com/.well-known/openid-configuration');
    cache[provider] = new issuer.Client({
        client_id: config.auth.oauth.facebook.client_id,
        client_secret: config.auth.oauth.facebook.client_secret,
        redirect_uris: [config.auth.oauth.facebook.redirect_uri],
    });
    return cache[provider];
}
//# sourceMappingURL=oauthClients.js.map