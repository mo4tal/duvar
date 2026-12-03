// Optional official Reddit OAuth2 integration for Duvar.
// - Never writes tokens or secrets to plaintext config files: credentials live
//   strictly in GNOME Keyring via libsecret (service: io.github.mo4tal.Duvar).
// - Supports both:
//   1. Installed-app / Web-app OAuth2 Authorization Code flow with temporary
//      loopback callback server on 127.0.0.1:48271 (permanent refresh_token).
//   2. Script / Web-app OAuth2 Client Credentials flow (client_id + client_secret)
//      when user prefers quick app-only auth without browser redirect.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {APP_VERSION} from './model.js';

let _secretMod = undefined;
let _secretSchema = null;

async function getSecret() {
    if (_secretMod !== undefined) return _secretMod;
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

export const REDDIT_CALLBACK_PORT = 48271;
export const REDDIT_REDIRECT_URI = `http://127.0.0.1:${REDDIT_CALLBACK_PORT}/callback`;
const REDDIT_USER_AGENT = `linux:io.github.mo4tal.duvar:v${APP_VERSION} (by /u/duvar_gnome_ext)`;

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

function randomStateToken() {
    const bytes = new Uint8Array(16);
    for (let i = 0; i < bytes.length; i++)
        bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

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
    if (!Secret) return null;
    return new Promise(resolve => {
        let settled = false;
        const cancel = new Gio.Cancellable();
        const tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
            if (!settled) {
                settled = true;
                cancel.cancel();
                resolve(null);
            }
            return GLib.SOURCE_REMOVE;
        });
        const finish = val => {
            if (settled) return;
            settled = true;
            GLib.Source.remove(tid);
            resolve(val);
        };
        try {
            Secret.password_lookup(
                redditSchema(Secret),
                {service: 'io.github.mo4tal.Duvar', account: 'reddit-oauth'},
                cancel,
                (_s, res) => {
                    try {
                        const raw = Secret.password_lookup_finish(res);
                        if (!raw) { finish(null); return; }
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
        throw new Error('GNOME Keyring (libsecret) kullanılamıyor');
    const payload = JSON.stringify({
        clientId: String(auth?.clientId || '').trim(),
        clientSecret: String(auth?.clientSecret || '').trim(),
        refreshToken: String(auth?.refreshToken || '').trim(),
        mode: auth?.mode === 'app_only' ? 'app_only' : 'oauth_user',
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
    if (!Secret) return;
    return new Promise(resolve => {
        Secret.password_clear(
            redditSchema(Secret),
            {service: 'io.github.mo4tal.Duvar', account: 'reddit-oauth'},
            null,
            (_s, res) => {
                try { Secret.password_clear_finish(res); } catch {}
                resolve();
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

function fetchRedditUsername(session, accessToken, cancellable) {
    return new Promise(resolve => {
        const msg = Soup.Message.new('GET', 'https://oauth.reddit.com/api/v1/me');
        msg.get_request_headers().replace('Authorization', `Bearer ${accessToken}`);
        msg.get_request_headers().replace('User-Agent', REDDIT_USER_AGENT);
        session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (_sess, res) => {
            try {
                const bytes = session.send_and_read_finish(res);
                if (msg.get_status() !== 200) {
                    resolve('');
                    return;
                }
                const data = JSON.parse(decoder.decode(bytes.get_data() || new Uint8Array()));
                resolve(String(data?.name || ''));
            } catch {
                resolve('');
            }
        });
    });
}

export async function connectRedditAppOnly(session, clientId, clientSecret, cancellable) {
    const cid = String(clientId || '').trim();
    const sec = String(clientSecret || '').trim();
    if (!cid || !sec)
        throw new Error('Client ID ve Client Secret gerekli');
    const tok = await postTokenRequest(session, cid, sec, {grant_type: 'client_credentials'}, cancellable);
    if (!tok.access_token)
        throw new Error('Reddit erişim belirteci alınamadı');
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

export async function startRedditOAuthFlow(session, clientId, clientSecret, cancellable) {
    const cid = String(clientId || '').trim();
    const sec = String(clientSecret || '').trim();
    if (!cid) throw new Error('Reddit Client ID gerekli');

    const state = randomStateToken();
    const authUrl = 'https://www.reddit.com/api/v1/authorize?' + formEncode({
        client_id: cid,
        response_type: 'code',
        state,
        redirect_uri: REDDIT_REDIRECT_URI,
        duration: 'permanent',
        scope: 'read identity',
    });

    if (cancellable?.is_cancelled())
        throw new Error('İptal edildi');

    const safeDecode = s => {
        try { return decodeURIComponent(s); } catch { return s; }
    };

    const code = await new Promise((resolve, reject) => {
        const service = new Gio.SocketService();
        let settled = false;
        let timeoutId = 0;
        let cancelId = 0;

        const finish = (err, val) => {
            if (settled) return;
            settled = true;
            if (timeoutId) {
                GLib.Source.remove(timeoutId);
                timeoutId = 0;
            }
            if (cancelId && cancellable && !cancellable.is_cancelled()) {
                try { cancellable.disconnect(cancelId); } catch {}
                cancelId = 0;
            }
            try { service.stop(); service.close(); } catch {}
            if (err) reject(err);
            else resolve(val);
        };

        try {
            const addr = Gio.InetSocketAddress.new(
                Gio.InetAddress.new_loopback(Gio.SocketFamily.IPV4),
                REDDIT_CALLBACK_PORT
            );
            service.add_address(addr, Gio.SocketType.STREAM, Gio.SocketProtocol.TCP, null);
        } catch (e) {
            finish(new Error(`Yerel geri dönüş portu (${REDDIT_CALLBACK_PORT}) açılamadı: ${e.message}`));
            return;
        }

        service.connect('incoming', (_svc, conn) => {
            try {
                const istream = new Gio.DataInputStream({base_stream: conn.get_input_stream()});
                const [lineBytes] = istream.read_line(null);
                const reqLine = lineBytes ? decoder.decode(lineBytes) : '';
                if (!reqLine.trim()) {
                    try { conn.close(null); } catch {}
                    return true;
                }
                const m = reqLine.match(/^GET\s+([^\s]+)\s+HTTP/i);
                const pathAndQuery = m ? m[1] : '/';
                const qIdx = pathAndQuery.indexOf('?');
                const reqPath = qIdx >= 0 ? pathAndQuery.slice(0, qIdx) : pathAndQuery;
                if (reqPath !== '/callback') {
                    const notFound = 'HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n';
                    try {
                        conn.get_output_stream().write_all(encoder.encode(notFound), null);
                        conn.close(null);
                    } catch {}
                    return true;
                }
                const params = new Map();
                if (qIdx >= 0) {
                    for (const pair of pathAndQuery.slice(qIdx + 1).split('&')) {
                        const eq = pair.indexOf('=');
                        if (eq > 0)
                            params.set(safeDecode(pair.slice(0, eq)), safeDecode(pair.slice(eq + 1).replace(/\+/g, ' ')));
                    }
                }
                const okState = params.get('state') === state;
                const authCode = params.get('code');
                const authErr = params.get('error');
                const html = okState && authCode
                    ? '<!doctype html><meta charset="utf-8"><title>Duvar · Reddit</title><body style="font-family:system-ui;background:#16161a;color:#eee;padding:40px;text-align:center"><h2>Duvar — Reddit bağlantısı tamamlandı</h2><p>Bu sekmeyi kapatıp Duvar penceresine dönebilirsin.</p></body>'
                    : '<!doctype html><meta charset="utf-8"><title>Duvar · Reddit</title><body style="font-family:system-ui;background:#16161a;color:#eee;padding:40px;text-align:center"><h2>Bağlantı iptal edildi veya geçersiz</h2><p>Bu sekmeyi kapatabilirsin.</p></body>';
                const bodyBytes = encoder.encode(html);
                const resp = `HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bodyBytes.length}\r\nConnection: close\r\n\r\n${html}`;
                try {
                    conn.get_output_stream().write_all(encoder.encode(resp), null);
                    conn.close(null);
                } catch {}

                if (authErr)
                    finish(new Error(`Reddit yetkilendirme hatası: ${authErr}`));
                else if (!okState || !authCode)
                    finish(new Error('Geçersiz OAuth2 yanıtı'));
                else
                    finish(null, authCode);
            } catch (e) {
                finish(e);
            }
            return true;
        });

        service.start();
        timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 120, () => {
            timeoutId = 0;
            finish(new Error('Reddit yetkilendirmesi zaman aşımına uğradı (120 sn)'));
            return GLib.SOURCE_REMOVE;
        });
        if (cancellable) {
            cancelId = cancellable.connect(() => {
                cancelId = 0;
                finish(new Error('İptal edildi'));
            });
        }

        try {
            Gio.AppInfo.launch_default_for_uri(authUrl, null);
        } catch (e) {
            finish(new Error(`Tarayıcı açılamadı: ${e.message}`));
        }
    });

    const tok = await postTokenRequest(session, cid, sec, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDDIT_REDIRECT_URI,
    }, cancellable);
    if (!tok.access_token)
        throw new Error('Reddit erişim belirteci alınamadı');
    const username = await fetchRedditUsername(session, tok.access_token, cancellable);
    const auth = {
        clientId: cid,
        clientSecret: sec,
        refreshToken: String(tok.refresh_token || ''),
        mode: 'oauth_user',
        username: username || 'reddit',
    };
    await saveRedditAuth(auth);
    return {
        auth,
        accessToken: tok.access_token,
        expiresAt: Date.now() + Math.max(60, (Number(tok.expires_in) || 3600) - 90) * 1000,
    };
}

export async function refreshRedditAccessToken(session, auth, cancellable) {
    if (!auth?.clientId) return null;
    if (auth.mode === 'app_only' && auth.clientSecret) {
        const tok = await postTokenRequest(session, auth.clientId, auth.clientSecret, {
            grant_type: 'client_credentials',
        }, cancellable);
        if (!tok?.access_token) return null;
        return {
            accessToken: tok.access_token,
            expiresAt: Date.now() + Math.max(60, (Number(tok.expires_in) || 3600) - 90) * 1000,
        };
    }
    if (!auth.refreshToken) return null;
    const tok = await postTokenRequest(session, auth.clientId, auth.clientSecret || '', {
        grant_type: 'refresh_token',
        refresh_token: auth.refreshToken,
    }, cancellable);
    if (!tok?.access_token) return null;
    return {
        accessToken: tok.access_token,
        expiresAt: Date.now() + Math.max(60, (Number(tok.expires_in) || 3600) - 90) * 1000,
    };
}

export {REDDIT_USER_AGENT};
