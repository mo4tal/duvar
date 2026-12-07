import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {APP_VERSION} from './model.js';

let _secretMod = undefined;
let _secretSchema = null;

async function getSecret() {
    if (_secretMod !== undefined)
        return _secretMod;
    try {
        _secretMod = (await import('gi://Secret?version=1')).default;
    } catch {
        _secretMod = null;
    }
    return _secretMod;
}

function redditSchema(Secret) {
    if (!_secretSchema) {
        _secretSchema = new Secret.Schema(
            'io.github.mo4tal.Duvar.RedditOAuth',
            Secret.SchemaFlags.NONE,
            {
                service: Secret.SchemaAttributeType.STRING,
                account: Secret.SchemaAttributeType.STRING,
            }
        );
    }
    return _secretSchema;
}

export const REDDIT_USER_AGENT = `linux:io.github.mo4tal.duvar:v${APP_VERSION} (by /u/duvar_gnome_ext)`;

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

function formEncode(obj) {
    return Object.entries(obj)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v ?? ''))}`)
        .join('&');
}

export function hasKeyringSupport() {
    return _secretMod !== null;
}

export async function loadRedditAuth(timeoutMs = 1500) {
    const Secret = await getSecret();
    if (!Secret)
        return null;
    return new Promise(resolve => {
        let settled = false;
        const cancel = new Gio.Cancellable();
        let tid = 0;
        const finish = val => {
            if (settled)
                return;
            settled = true;
            if (tid) {
                GLib.Source.remove(tid);
                tid = 0;
            }
            resolve(val);
        };
        if (tid) {
            GLib.Source.remove(tid);
            tid = 0;
        }
        tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
            tid = 0;
            if (!settled) {
                cancel.cancel();
                finish(null);
            }
            return GLib.SOURCE_REMOVE;
        });
        try {
            Secret.password_lookup(
                redditSchema(Secret),
                {service: 'io.github.mo4tal.Duvar', account: 'reddit-oauth'},
                cancel,
                (_s, res) => {
                    try {
                        const raw = Secret.password_lookup_finish(res);
                        if (!raw) {
                            finish(null);
                            return;
                        }
                        const parsed = JSON.parse(raw);
                        finish(parsed && typeof parsed === 'object' && parsed.clientId ? parsed : null);
                    } catch {
                        finish(null);
                    }
                }
            );
        } catch {
            finish(null);
        }
    });
}

export async function saveRedditAuth(auth) {
    const Secret = await getSecret();
    if (!Secret)
        throw new Error('GNOME Keyring (libsecret) is unavailable');
    const payload = JSON.stringify({
        clientId: String(auth?.clientId || '').trim(),
        clientSecret: String(auth?.clientSecret || '').trim(),
        refreshToken: String(auth?.refreshToken || '').trim(),
        mode: 'app_only',
        username: String(auth?.username || '').trim(),
    });
    return new Promise((resolve, reject) => {
        Secret.password_store(
            redditSchema(Secret),
            {service: 'io.github.mo4tal.Duvar', account: 'reddit-oauth'},
            Secret.COLLECTION_DEFAULT,
            'Duvar Reddit OAuth2',
            payload,
            null,
            (_s, res) => {
                try {
                    Secret.password_store_finish(res);
                    resolve();
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

export async function clearRedditAuth() {
    const Secret = await getSecret();
    if (!Secret)
        return;
    return new Promise((resolve, reject) => {
        Secret.password_clear(
            redditSchema(Secret),
            {service: 'io.github.mo4tal.Duvar', account: 'reddit-oauth'},
            null,
            (_s, res) => {
                try {
                    Secret.password_clear_finish(res);
                    resolve();
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

function postTokenRequest(session, clientId, clientSecret, formParams, cancellable) {
    return new Promise((resolve, reject) => {
        const msg = Soup.Message.new('POST', 'https://www.reddit.com/api/v1/access_token');
        const basic = GLib.base64_encode(encoder.encode(`${clientId}:${clientSecret || ''}`));
        msg.get_request_headers().replace('Authorization', `Basic ${basic}`);
        msg.get_request_headers().replace('User-Agent', REDDIT_USER_AGENT);
        msg.set_request_body_from_bytes(
            'application/x-www-form-urlencoded',
            new GLib.Bytes(encoder.encode(formEncode(formParams)))
        );
        session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (_sess, res) => {
            try {
                const bytes = session.send_and_read_finish(res);
                const status = msg.get_status();
                const text = decoder.decode(bytes.get_data() || new Uint8Array());
                const data = text ? JSON.parse(text) : {};
                if (status < 200 || status >= 300 || data.error) {
                    reject(new Error(data.error_description || data.error || `HTTP ${status}`));
                    return;
                }
                resolve(data);
            } catch (e) {
                reject(e);
            }
        });
    });
}

export async function connectRedditAppOnly(session, clientId, clientSecret, cancellable) {
    const cid = String(clientId || '').trim();
    const sec = String(clientSecret || '').trim();
    if (!cid || !sec)
        throw new Error('Client ID and Client Secret are required');
    const tok = await postTokenRequest(session, cid, sec, {grant_type: 'client_credentials'}, cancellable);
    if (!tok.access_token)
        throw new Error('Could not obtain Reddit access token');
    const auth = {
        clientId: cid,
        clientSecret: sec,
        refreshToken: '',
        mode: 'app_only',
        username: 'app-only',
    };
    await saveRedditAuth(auth);
    return {
        auth,
        accessToken: tok.access_token,
        expiresAt: Date.now() + Math.max(60, (Number(tok.expires_in) || 3600) - 90) * 1000,
    };
}

export async function refreshRedditAccessToken(session, auth, cancellable) {
    if (!auth?.clientId || !auth?.clientSecret)
        return null;
    const tok = await postTokenRequest(session, auth.clientId, auth.clientSecret, {
        grant_type: 'client_credentials',
    }, cancellable);
    if (!tok?.access_token)
        return null;
    return {
        accessToken: tok.access_token,
        expiresAt: Date.now() + Math.max(60, (Number(tok.expires_in) || 3600) - 90) * 1000,
    };
}
