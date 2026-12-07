import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {
    isPlaceholderResponseHeaders, urlHost, validateHttpsUrl,
} from './coreParsers.js';
import {APP_VERSION} from './model.js';

const decoder = new TextDecoder('utf-8');

const HOST_MIN_GAP_MS = Object.freeze({
    'backend.deviantart.com': 750,
    'arctic-shift.photon-reddit.com': 950,
    'oauth.reddit.com': 300,
    'danbooru.donmai.us': 450,
    'e621.net': 450,
    'upload.wikimedia.org': 220,
    'public.api.bsky.app': 150,
});

export function sleepAsync(ms, cancellable) {
    return new Promise(resolve => {
        if (cancellable?.is_cancelled()) {
            resolve();
            return;
        }
        let cid = 0;
        let tid = 0;
        const done = () => {
            if (cid && cancellable && !cancellable.is_cancelled()) {
                cancellable.disconnect(cid);
                cid = 0;
            }
            resolve();
        };
        if (tid) {
            GLib.Source.remove(tid);
            tid = 0;
        }
        tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(1, ms), () => {
            tid = 0;
            done();
            return GLib.SOURCE_REMOVE;
        });
        if (cancellable) {
            cid = cancellable.connect(() => {
                cid = 0;
                if (tid) {
                    GLib.Source.remove(tid);
                    tid = 0;
                }
                resolve();
            });
        }
    });
}

export class HttpClient {
    constructor(onDeadThumb) {
        this._onDeadThumb = onDeadThumb;
        this._cancellable = new Gio.Cancellable();
        const ua = `Duvar/${APP_VERSION} (+https://github.com/mo4tal/duvar)`;
        this._session = new Soup.Session({user_agent: ua, timeout: 14, max_conns: 10, max_conns_per_host: 3});
        this._mediaSession = new Soup.Session({user_agent: ua, timeout: 20, max_conns: 12, max_conns_per_host: 6});
        this._hostCooldowns = new Map();
        this._hostChains = new Map();
        this._hostNextMs = new Map();
        this._wallhavenNextMs = 0;
    }

    get session() {
        return this._session;
    }

    isCancelled(cancellable) {
        return this._cancellable.is_cancelled() || Boolean(cancellable?.is_cancelled());
    }

    bumpHostBackoff(host, extraMs = 1500) {
        const current = this._hostCooldowns.get(host) || 0;
        const next = Date.now() + Math.max(500, extraMs);
        if (next > current)
            this._hostCooldowns.set(host, next);
    }

    async _waitHostThrottle(host, cancellable) {
        const minGap = HOST_MIN_GAP_MS[host] || 0;
        if (minGap <= 0)
            return;
        const prev = this._hostChains.get(host) || Promise.resolve();
        let release;
        const next = new Promise(resolve => {
            release = resolve;
        });
        this._hostChains.set(host, prev.then(() => next));
        try {
            await prev;
            if (this.isCancelled(cancellable))
                throw new Error('İptal edildi');
            const waitMs = (this._hostNextMs.get(host) || 0) - Date.now();
            if (waitMs > 0)
                await sleepAsync(waitMs, cancellable);
            this._hostNextMs.set(host, Date.now() + minGap);
        } finally {
            release();
        }
    }

    async fetchBytes(url, maxBytes, cancellable, headers = null, imageOnly = false) {
        validateHttpsUrl(url);
        const host = urlHost(url);
        const until = this._hostCooldowns.get(host) || 0;
        if (until > Date.now()) {
            const waitSec = Math.ceil((until - Date.now()) / 1000);
            throw new Error(`Hız sınırı (${host}) — ${waitSec}s bekle`);
        }
        await this._waitHostThrottle(host, cancellable);
        return new Promise((resolve, reject) => {
            if (this.isCancelled(cancellable)) {
                reject(new Error('İptal edildi'));
                return;
            }
            const msg = Soup.Message.new('GET', url);
            if (headers && typeof headers === 'object') {
                const reqHeaders = msg.get_request_headers();
                for (const [k, v] of Object.entries(headers)) {
                    if (v !== undefined && v !== null)
                        reqHeaders.replace(k, String(v));
                }
            }
            const sess = imageOnly ? this._mediaSession : this._session;
            sess.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (_sess, res) => {
                try {
                    const bytes = sess.send_and_read_finish(res);
                    const status = msg.get_status();
                    if (status === 429) {
                        const retryRaw = msg.get_response_headers()?.get_one('Retry-After');
                        const retrySec = Math.max(3, Math.min(60, parseInt(retryRaw || '12', 10) || 12));
                        this._hostCooldowns.set(host, Date.now() + retrySec * 1000);
                        reject(new Error(`HTTP 429 (${retrySec}s)`));
                        return;
                    }
                    if (status >= 500) {
                        this._hostCooldowns.set(host, Date.now() + 6000);
                        reject(new Error(`HTTP ${status}`));
                        return;
                    }
                    if (status < 200 || status >= 300) {
                        reject(new Error(`HTTP ${status}`));
                        return;
                    }
                    if (imageOnly) {
                        const finalUri = String(msg.get_uri()?.to_string() || url);
                        const ctype = msg.get_response_headers()?.get_one('Content-Type') || '';
                        const placeholderErr = isPlaceholderResponseHeaders(
                            url,
                            finalUri,
                            ctype,
                            bytes.get_size()
                        );
                        if (placeholderErr) {
                            reject(new Error(placeholderErr));
                            return;
                        }
                    }
                    if (bytes.get_size() > maxBytes) {
                        reject(new Error('Kaynak boyut sınırını aşıyor'));
                        return;
                    }
                    resolve(bytes);
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    probeImageAlive(url, cancellable, timeoutMs = 1500) {
        try {
            validateHttpsUrl(url);
        } catch {
            return Promise.resolve(false);
        }
        return new Promise(resolve => {
            if (this.isCancelled(cancellable)) {
                resolve(true);
                return;
            }
            let settled = false;
            const localCancel = new Gio.Cancellable();
            let outerCid = 0;
            let tid = 0;
            const finish = val => {
                if (settled)
                    return;
                settled = true;
                if (tid) {
                    GLib.Source.remove(tid);
                    tid = 0;
                }
                if (outerCid && cancellable && !cancellable.is_cancelled()) {
                    cancellable.disconnect(outerCid);
                    outerCid = 0;
                }
                resolve(val);
            };
            if (tid) {
                GLib.Source.remove(tid);
                tid = 0;
            }
            tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(300, timeoutMs), () => {
                tid = 0;
                localCancel.cancel();
                finish(true);
                return GLib.SOURCE_REMOVE;
            });
            if (cancellable) {
                outerCid = cancellable.connect(() => {
                    outerCid = 0;
                    localCancel.cancel();
                    finish(true);
                });
            }
            const msg = Soup.Message.new('HEAD', url);
            this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, localCancel, (_sess, res) => {
                try {
                    this._session.send_and_read_finish(res);
                    const status = msg.get_status();
                    if (status === 405 || status === 501 || status === 429 || status === 0) {
                        finish(true);
                        return;
                    }
                    if (status === 400 || status === 401 || status === 403 ||
                        status === 404 || status === 410 || status === 422 || status === 451) {
                        finish(false);
                        return;
                    }
                    if (status >= 200 && status < 300) {
                        const finalUri = String(msg.get_uri()?.to_string() || url);
                        const hdrs = msg.get_response_headers();
                        const ctype = hdrs?.get_one('Content-Type') || '';
                        const cl = parseInt(hdrs?.get_one('Content-Length') || '0', 10) || 0;
                        if (isPlaceholderResponseHeaders(url, finalUri, ctype, cl)) {
                            finish(false);
                            return;
                        }
                        finish(true);
                        return;
                    }
                    finish(true);
                } catch {
                    finish(true);
                }
            });
        });
    }

    async filterAliveItems(items, cancellable, concurrency = 10, budgetMs = 1800, probeFn = null) {
        if (!Array.isArray(items) || items.length === 0)
            return [];
        const probe = probeFn || ((u, c, cap) => this.probeImageAlive(u, c, cap));
        const results = new Array(items.length).fill(null);
        const deadline = Date.now() + Math.max(50, budgetMs);
        let cursor = 0;
        const worker = async () => {
            while (!this.isCancelled(cancellable)) {
                const idx = cursor++;
                if (idx >= items.length)
                    break;
                const item = items[idx];
                if (!item || item.local) {
                    results[idx] = item;
                    continue;
                }
                const remaining = deadline - Date.now();
                if (remaining <= 150) {
                    results[idx] = item;
                    continue;
                }
                const probeCap = Math.min(1400, remaining);
                const alive = await probe(item.image, cancellable, probeCap);
                if (alive) {
                    results[idx] = item;
                    continue;
                }
                const rem2 = deadline - Date.now();
                if (rem2 > 150 && item.preview_url && item.preview_url !== item.image) {
                    const prevAlive = await probe(
                        item.preview_url,
                        cancellable,
                        Math.min(1200, rem2)
                    );
                    if (prevAlive) {
                        item.image = item.preview_url;
                        results[idx] = item;
                        continue;
                    }
                }
                this._onDeadThumb(item.id);
            }
        };
        const lanes = Math.min(concurrency, items.length);
        await Promise.all(Array.from({length: lanes}, () => worker()));
        if (this.isCancelled(cancellable))
            throw new Error('İptal edildi');
        return results.filter(Boolean);
    }

    async fetchBytesWithFallback(urls, maxBytes, cancellable, headers = null) {
        const unique = [];
        for (const u of urls) {
            if (typeof u !== 'string' || !u.startsWith('https://'))
                continue;
            if (!unique.includes(u))
                unique.push(u);
        }
        if (unique.length === 0)
            throw new Error('Geçerli görsel adresi yok');
        let lastErr = null;
        for (let i = 0; i < unique.length; i++) {
            if (this.isCancelled(cancellable))
                throw new Error('İptal edildi');
            try {
                return await this.fetchBytes(unique[i], maxBytes, cancellable, headers, true);
            } catch (err) {
                lastErr = err;
                const msg = String(err?.message || '');
                const retryable = /HTTP (?:400|401|403|404|410|451|5\d\d)\b/.test(msg) ||
                    msg.includes('boyut sınırını aşıyor');
                if (!retryable || i === unique.length - 1)
                    throw err;
            }
        }
        throw lastErr || new Error('Görsel alınamadı');
    }

    async fetchText(url, maxBytes, cancellable, headers = null) {
        const bytes = await this.fetchBytes(url, maxBytes || 2 * 1024 * 1024, cancellable, headers);
        const raw = bytes.get_data();
        if (!raw || raw.length === 0)
            throw new Error('Kaynak boş yanıt döndürdü');
        return decoder.decode(raw);
    }

    async fetchJson(url, cancellable, headers = null) {
        const bytes = await this.fetchBytes(url, 4 * 1024 * 1024, cancellable, headers);
        const raw = bytes.get_data();
        if (!raw || raw.length === 0)
            throw new Error('Kaynak boş yanıt döndürdü');
        const text = decoder.decode(raw).trim();
        if (text.startsWith('<'))
            throw new Error('Kaynak JSON yerine HTML döndürdü');
        return JSON.parse(text);
    }

    fetchPostJson(url, payload, cancellable) {
        validateHttpsUrl(url);
        const host = urlHost(url);
        const until = this._hostCooldowns.get(host) || 0;
        if (until > Date.now()) {
            const waitSec = Math.ceil((until - Date.now()) / 1000);
            return Promise.reject(new Error(`Hız sınırı (${host}) — ${waitSec}s bekle`));
        }
        return new Promise((resolve, reject) => {
            if (this.isCancelled(cancellable)) {
                reject(new Error('İptal edildi'));
                return;
            }
            const msg = Soup.Message.new('POST', url);
            const bodyBytes = new GLib.Bytes(new TextEncoder().encode(JSON.stringify(payload ?? {})));
            msg.set_request_body_from_bytes('application/json', bodyBytes);
            this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (_sess, res) => {
                try {
                    const bytes = this._session.send_and_read_finish(res);
                    const status = msg.get_status();
                    if (status === 429) {
                        const retryRaw = msg.get_response_headers()?.get_one('Retry-After');
                        const retrySec = Math.max(3, Math.min(60, parseInt(retryRaw || '12', 10) || 12));
                        this._hostCooldowns.set(host, Date.now() + retrySec * 1000);
                        reject(new Error(`HTTP 429 (${retrySec}s)`));
                        return;
                    }
                    if (status >= 500) {
                        this._hostCooldowns.set(host, Date.now() + 6000);
                        reject(new Error(`HTTP ${status}`));
                        return;
                    }
                    if (status < 200 || status >= 300) {
                        reject(new Error(`HTTP ${status}`));
                        return;
                    }
                    const raw = bytes.get_data();
                    if (!raw || raw.length === 0) {
                        reject(new Error('Kaynak boş yanıt döndürdü'));
                        return;
                    }
                    const text = decoder.decode(raw).trim();
                    if (text.startsWith('<')) {
                        reject(new Error('Kaynak JSON yerine HTML döndürdü'));
                        return;
                    }
                    resolve(JSON.parse(text));
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    async wallhavenJson(url, cancellable) {
        const now = Date.now();
        if (now < this._wallhavenNextMs)
            await sleepAsync(this._wallhavenNextMs - now, cancellable);
        this._wallhavenNextMs = Date.now() + 1400;
        return this.fetchJson(url, cancellable);
    }

    destroy() {
        this._cancellable.cancel();
        this._session.abort();
        this._mediaSession.abort();
        this._hostCooldowns.clear();
        this._hostChains.clear();
        this._hostNextMs.clear();
    }
}
