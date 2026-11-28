// Pure-GJS async HTTP engine (libsoup 3), all 12 wallpaper providers,
// 8-slot LIFO thumbnail pool with 180-item LRU Gdk.Texture cache,
// full-resolution original loader, and verified wallpaper downloader.
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {
    parseDimension, parseTerms, policyAccepts, policyNeedsTags,
    Rating, wallhavenPurity,
} from './model.js';
import {
    defaultDownloadDir, ensureDir, logDiag, markCacheEntry,
    originalsCacheDir, sha256Hex, thumbsCacheDir, trimCache, writeFileAtomic,
} from './store.js';

const decoder = new TextDecoder('utf-8');
const MAX_LRU_TEXTURES = 180;
const MAX_CONCURRENT_THUMBS = 8;

const BLOCKED_TAGS = new Set([
    'loli', 'lolicon', 'shota', 'shotacon', 'child', 'underage',
    'minor', 'toddler', 'baby', 'cub', 'bestiality', 'zoophilia',
]);

export function validateHttpsUrl(raw) {
    if (typeof raw !== 'string' || !raw.startsWith('https://'))
        throw new Error('Yalnızca HTTPS görsel adresleri destekleniyor');
    let parsed;
    try {
        parsed = GLib.Uri.parse(raw, GLib.UriFlags.NONE);
    } catch {
        throw new Error('Geçersiz URL');
    }
    if (parsed.get_scheme() !== 'https' || parsed.get_userinfo())
        throw new Error('Yalnızca kimliksiz HTTPS adresleri destekleniyor');
    const host = (parsed.get_host() || '').toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') ||
        /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':'))
        throw new Error('Yerel ağ adresi kaynak olarak kullanılamaz');
    return raw;
}

function isImageUrl(raw) {
    try {
        validateHttpsUrl(raw);
    } catch {
        return false;
    }
    const clean = raw.split('?')[0].split('#')[0].toLowerCase();
    return clean.endsWith('.jpg') || clean.endsWith('.jpeg') ||
        clean.endsWith('.png') || clean.endsWith('.webp');
}

function stripHtml(raw) {
    return String(raw ?? '')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function parseDate(raw) {
    const s = String(raw ?? '').trim();
    if (!s) return 0;
    const normalized = s.includes('T') ? s : s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
    const ms = Date.parse(normalized);
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
}

function parseYyyymmdd(s) {
    if (!/^\d{8}$/.test(s)) return 0;
    return parseDate(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00Z`);
}

function queryUrl(base, params) {
    const parts = [];
    for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '')
            parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
    return parts.length > 0 ? `${base}?${parts.join('&')}` : base;
}

function protectItem(item) {
    if (item.rating === Rating.SAFE) return true;
    if (!Array.isArray(item.tags)) return false;
    return !item.tags.some(t => BLOCKED_TAGS.has(String(t).toLowerCase()));
}

function blankItem(provider, id) {
    return {
        id,
        provider,
        title: provider,
        thumbnail: '',
        preview_url: '',
        image: '',
        landing: '',
        rating: Rating.UNKNOWN,
        tags: null,
        width: 0,
        height: 0,
        author: '',
        license: 'Kaynak görselin haklarını kontrol et',
        local: false,
        created_at: 0,
    };
}

export function parseWallhaven(v) {
    const raw = String(v?.id ?? '');
    if (!raw || raw.length > 16 || !/^[A-Za-z0-9]+$/.test(raw))
        throw new Error('Geçersiz görsel kimliği');
    const thumbnail = String(v?.thumbs?.small ?? '');
    const image = String(v?.path ?? '');
    validateHttpsUrl(thumbnail);
    validateHttpsUrl(image);
    const purity = String(v?.purity ?? '');
    const rating = purity === 'sfw' ? Rating.SAFE
        : purity === 'sketchy' ? Rating.SKETCHY
        : purity === 'nsfw' ? Rating.ADULT : Rating.UNKNOWN;
    const tags = Array.isArray(v?.tags)
        ? v.tags.slice(0, 128).map(t => String(t?.name ?? '')).filter(Boolean)
        : null;
    return {
        id: `wh:${raw}`,
        provider: 'Wallhaven',
        title: `Wallhaven · ${raw}`,
        thumbnail,
        preview_url: String(v?.thumbs?.large ?? ''),
        image,
        landing: `https://wallhaven.cc/w/${raw}`,
        rating,
        tags,
        width: parseDimension(v?.dimension_x),
        height: parseDimension(v?.dimension_y),
        author: '',
        license: 'Kaynak görselin haklarını kontrol et',
        local: false,
        created_at: parseDate(v?.created_at),
    };
}

export function parseOpenverse(v) {
    const id = String(v?.id ?? '');
    if (!id || id.length > 80) throw new Error('Geçersiz görsel kimliği');
    const image = String(v?.url ?? '');
    const thumbnail = String(v?.thumbnail ?? '');
    validateHttpsUrl(image);
    validateHttpsUrl(thumbnail);
    const rating = v?.mature === false ? Rating.SAFE
        : v?.mature === true ? Rating.ADULT : Rating.UNKNOWN;
    const tags = Array.isArray(v?.tags)
        ? v.tags.slice(0, 128).map(t => String(t?.name ?? '')).filter(Boolean)
        : null;
    return {
        id: `ov:${id}`,
        provider: `Openverse / ${String(v?.source ?? '')}`,
        title: String(v?.title ?? '').slice(0, 512),
        thumbnail,
        preview_url: '',
        image,
        landing: String(v?.foreign_landing_url ?? ''),
        rating,
        tags,
        width: parseDimension(v?.width),
        height: parseDimension(v?.height),
        author: String(v?.creator ?? ''),
        license: `${String(v?.license ?? '')} ${String(v?.license_version ?? '')}`.trim(),
        local: false,
        created_at: 0,
    };
}

export function parseBooru(provider, v) {
    if (v?.is_deleted === true || v?.is_pending === true || v?.is_banned === true)
        throw new Error('Kullanılamayan kayıt');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const dan = provider === 'AIBooru';
    const w = blankItem(provider, `${provider.toLowerCase()}:${id}`);
    w.title = `${provider} · ${id}`;
    w.created_at = typeof v.created_at === 'number' ? Math.trunc(v.created_at) : parseDate(v.created_at);
    const r = String(v.rating ?? '');
    if ((dan && r === 'g') || r === 'general' || (!dan && r === 's') || r === 'safe')
        w.rating = Rating.SAFE;
    else if ((dan && r === 's') || r === 'q' || r === 'sensitive' || r === 'questionable')
        w.rating = Rating.SKETCHY;
    else if (r === 'e' || r === 'explicit')
        w.rating = Rating.ADULT;
    else
        w.rating = Rating.UNKNOWN;
    w.tags = String(dan ? (v.tag_string ?? '') : (v.tags ?? '')).split(/\s+/).filter(Boolean).slice(0, 512);
    w.thumbnail = String(dan ? (v.preview_file_url ?? '') : (v.preview_url ?? ''));
    w.preview_url = String(dan ? (v.large_file_url ?? '') : (v.sample_url ?? ''));
    w.image = String(v.file_url ?? '');
    w.width = parseDimension(dan ? v.image_width : v.width);
    w.height = parseDimension(dan ? v.image_height : v.height);
    if (Array.isArray(v?.media_asset?.variants)) {
        for (const [kind, field] of [['360x360', 'thumbnail'], ['sample', 'preview_url'], ['original', 'image']]) {
            if (!w[field]) {
                const found = v.media_asset.variants.find(x => x?.type === kind);
                if (found?.url) w[field] = String(found.url);
            }
        }
    }
    const host = provider === 'Yande.re' ? 'yande.re' : 'aibooru.online';
    w.landing = dan ? `https://${host}/posts/${id}` : `https://${host}/post/show/${id}`;
    w.author = String(dan ? (v.tag_string_artist ?? '') : (v.author ?? ''));
    if (!isImageUrl(w.image) || !isImageUrl(w.thumbnail))
        throw new Error('Desteklenmeyen veya gizli görsel');
    if (!isImageUrl(w.preview_url))
        w.preview_url = w.image;
    if (!protectItem(w))
        throw new Error('Engellenen içerik etiketi');
    return w;
}

function sleepAsync(ms, cancellable) {
    return new Promise((resolve, reject) => {
        if (cancellable?.is_cancelled()) {
            reject(new Error('İptal edildi'));
            return;
        }
        let cid = 0;
        const tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            if (cid && cancellable) cancellable.disconnect(cid);
            resolve();
            return GLib.SOURCE_REMOVE;
        });
        if (cancellable) {
            cid = cancellable.connect(() => {
                GLib.Source.remove(tid);
                reject(new Error('İptal edildi'));
            });
        }
    });
}

function decodePixbufScaledAsync(bytes, maxDim, cancellable) {
    return new Promise((resolve, reject) => {
        if (cancellable?.is_cancelled()) {
            reject(new Error('İptal edildi'));
            return;
        }
        const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
        if (maxDim > 0) {
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, maxDim, maxDim, true, cancellable, (_src, res) => {
                try {
                    const pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(res);
                    resolve(Gdk.Texture.new_for_pixbuf(pixbuf));
                } catch (e) {
                    reject(e);
                }
            });
        } else {
            GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable, (_src, res) => {
                try {
                    const pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(res);
                    resolve(Gdk.Texture.new_for_pixbuf(pixbuf));
                } catch (e) {
                    reject(e);
                }
            });
        }
    });
}

function readLocalFileAsync(uriOrPath, cancellable) {
    const file = uriOrPath.startsWith('file://')
        ? Gio.File.new_for_uri(uriOrPath)
        : Gio.File.new_for_path(uriOrPath);
    return new Promise((resolve, reject) => {
        file.load_bytes_async(cancellable, (_src, res) => {
            try {
                const [bytes] = file.load_bytes_finish(res);
                resolve(bytes);
            } catch (e) {
                reject(e);
            }
        });
    });
}

export class GalleryEngine {
    constructor() {
        this._session = new Soup.Session({
            max_conns: 32,
            max_conns_per_host: 8,
            timeout: 22,
            user_agent: 'Duvar/0.7.0 (GNOME Shell Extension; +https://github.com/mo4tal/duvar)',
        });
        this._wallhavenNextMs = 0;
        this._lru = new Map();
        this._thumbQueue = [];
        this._thumbInFlight = 0;
        this._thumbPending = new Map();
        this._destroyed = false;
    }

    destroy() {
        this._destroyed = true;
        this._session.abort();
        for (const task of this._thumbQueue) {
            task.cancellable?.cancel();
            task.reject(new Error('Kapatıldı'));
        }
        this._thumbQueue = [];
        this._thumbPending.clear();
        this._lru.clear();
    }

    getCachedTexture(id) {
        if (!this._lru.has(id)) return null;
        const tex = this._lru.get(id);
        this._lru.delete(id);
        this._lru.set(id, tex);
        return tex;
    }

    _putLru(id, texture) {
        if (this._lru.has(id)) this._lru.delete(id);
        this._lru.set(id, texture);
        while (this._lru.size > MAX_LRU_TEXTURES) {
            const oldest = this._lru.keys().next().value;
            this._lru.delete(oldest);
        }
    }

    fetchBytes(url, maxBytes, cancellable) {
        validateHttpsUrl(url);
        return new Promise((resolve, reject) => {
            if (this._destroyed || cancellable?.is_cancelled()) {
                reject(new Error('İptal edildi'));
                return;
            }
            const msg = Soup.Message.new('GET', url);
            this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (_sess, res) => {
                try {
                    const bytes = this._session.send_and_read_finish(res);
                    const status = msg.get_status();
                    if (status < 200 || status >= 300) {
                        reject(new Error(`HTTP ${status}`));
                        return;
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

    async fetchJson(url, cancellable) {
        const bytes = await this.fetchBytes(url, 4 * 1024 * 1024, cancellable);
        const raw = bytes.get_data();
        if (!raw || raw.length === 0)
            throw new Error('Kaynak boş yanıt döndürdü');
        const text = decoder.decode(raw).trim();
        if (text.startsWith('<'))
            throw new Error('Kaynak JSON yerine HTML döndürdü');
        return JSON.parse(text);
    }

    async _wallhavenJson(url, cancellable) {
        const now = Date.now();
        if (now < this._wallhavenNextMs)
            await sleepAsync(this._wallhavenNextMs - now, cancellable);
        this._wallhavenNextMs = Date.now() + 1450;
        return this.fetchJson(url, cancellable);
    }

    // LIFO priority thumbnail loader with unbind cancellation and disk + LRU cache
    loadThumbnail(item, cancellable) {
        const hit = this.getCachedTexture(item.id);
        if (hit) return Promise.resolve(hit);
        return new Promise((resolve, reject) => {
            if (this._destroyed || cancellable?.is_cancelled()) {
                reject(new Error('İptal edildi'));
                return;
            }
            const task = {item, cancellable, resolve, reject};
            if (cancellable) {
                cancellable.connect(() => {
                    const idx = this._thumbQueue.indexOf(task);
                    if (idx >= 0) this._thumbQueue.splice(idx, 1);
                    reject(new Error('İptal edildi'));
                });
            }
            // LIFO: push to end, pop from end so newest visible cards load first
            this._thumbQueue.push(task);
            this._pumpThumbs();
        });
    }

    _pumpThumbs() {
        while (!this._destroyed && this._thumbInFlight < MAX_CONCURRENT_THUMBS && this._thumbQueue.length > 0) {
            const task = this._thumbQueue.pop();
            if (task.cancellable?.is_cancelled()) continue;
            this._thumbInFlight++;
            this._runThumbTask(task)
                .then(tex => task.resolve(tex))
                .catch(err => task.reject(err))
                .finally(() => {
                    this._thumbInFlight--;
                    this._pumpThumbs();
                });
        }
    }

    async _runThumbTask(task) {
        const {item, cancellable} = task;
        const cached = this.getCachedTexture(item.id);
        if (cached) return cached;
        const diskPath = GLib.build_filenamev([thumbsCacheDir(), `${sha256Hex(item.id)}.img`]);
        let bytes;
        if (GLib.file_test(diskPath, GLib.FileTest.IS_REGULAR)) {
            bytes = await readLocalFileAsync(diskPath, cancellable);
        } else if (item.local || item.thumbnail.startsWith('file://')) {
            bytes = await readLocalFileAsync(item.thumbnail, cancellable);
        } else {
            bytes = await this.fetchBytes(item.thumbnail, 8 * 1024 * 1024, cancellable);
            try {
                ensureDir(thumbsCacheDir(), 0o700);
                writeFileAtomic(diskPath, bytes.get_data(), 0o600);
                markCacheEntry(diskPath, item.rating);
                trimCache(256, false);
            } catch {}
        }
        const tex = await decodePixbufScaledAsync(bytes, 420, cancellable);
        this._putLru(item.id, tex);
        return tex;
    }

    async loadOriginal(item, cancellable) {
        const diskPath = GLib.build_filenamev([originalsCacheDir(), `${sha256Hex(item.id)}.img`]);
        let bytes;
        if (item.local || item.image.startsWith('file://')) {
            bytes = await readLocalFileAsync(item.image, cancellable);
        } else if (GLib.file_test(diskPath, GLib.FileTest.IS_REGULAR)) {
            bytes = await readLocalFileAsync(diskPath, cancellable);
        } else {
            bytes = await this.fetchBytes(item.image, 64 * 1024 * 1024, cancellable);
            try {
                ensureDir(originalsCacheDir(), 0o700);
                writeFileAtomic(diskPath, bytes.get_data(), 0o600);
                markCacheEntry(diskPath, item.rating);
                trimCache(256, false);
            } catch {}
        }
        return decodePixbufScaledAsync(bytes, 0, cancellable);
    }

    async downloadWallpaper(item, directory, cancellable) {
        const dir = directory && directory.startsWith('/') ? directory : defaultDownloadDir();
        ensureDir(dir, 0o755);
        let bytes;
        if (item.local || item.image.startsWith('file://'))
            bytes = await readLocalFileAsync(item.image, cancellable);
        else
            bytes = await this.fetchBytes(item.image, 64 * 1024 * 1024, cancellable);

        // Verify actual pixels before saving to disk
        const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
        const pixbuf = await new Promise((resolve, reject) => {
            GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable, (_s, res) => {
                try { resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(res)); } catch (e) { reject(e); }
            });
        });
        const width = pixbuf.get_width();
        const height = pixbuf.get_height();
        if (width <= 0 || height <= 0)
            throw new Error('Görsel piksel doğrulamasından geçemedi');

        const rawExt = (item.image.split('?')[0].split('.').pop() || 'jpg').toLowerCase();
        const ext = ['jpg', 'jpeg', 'png', 'webp'].includes(rawExt) ? (rawExt === 'jpeg' ? 'jpg' : rawExt) : 'jpg';
        const safeBase = (item.title || item.id)
            .replace(/[^A-Za-z0-9._-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 64) || 'wallpaper';
        let dest = GLib.build_filenamev([dir, `${safeBase}.${ext}`]);
        let idx = 2;
        while (GLib.file_test(dest, GLib.FileTest.EXISTS)) {
            dest = GLib.build_filenamev([dir, `${safeBase}-${idx}.${ext}`]);
            idx++;
        }
        writeFileAtomic(dest, bytes.get_data(), 0o644);
        logDiag('download', 'saved', `${item.id} -> ${dest} (${width}x${height})`);
        return {
            path: dest,
            uri: Gio.File.new_for_path(dest).get_uri(),
            width,
            height,
            bytes: bytes.get_size(),
        };
    }

    // All 12 wallpaper providers
    async search(provider, config, page, apiKey, cancellable) {
        switch (provider) {
        case 'Wallhaven': return this._searchWallhaven(config, page, apiKey, cancellable);
        case 'Openverse': return this._searchOpenverse(config, page, cancellable);
        case 'NASA': return this._searchNasa(config, page, cancellable);
        case 'Bing': return this._searchBing(config, page, cancellable);
        case 'Commons': return this._searchCommons(config, page, cancellable);
        case 'Yande.re': return this._searchBooru('Yande.re', config, page, cancellable);
        case 'AIBooru': return this._searchBooru('AIBooru', config, page, cancellable);
        case 'NekosAPI': return this._searchNekos(config, page, cancellable);
        case 'V&A': return this._searchVam(config, page, cancellable);
        case 'Cleveland': return this._searchCleveland(config, page, cancellable);
        case 'The Met': return this._searchMet(config, page, cancellable);
        case 'Yerel': return this._searchLocal(config, page, cancellable);
        default: throw new Error(`Bilinmeyen kaynak: ${provider}`);
        }
    }

    async _searchWallhaven(config, page, apiKey, cancellable) {
        const purity = wallhavenPurity(config.policy);
        if (!config.categories.some(Boolean) || purity === '000')
            return {items: [], rejected: 0, hasMore: false};
        if (config.policy.adult && !apiKey)
            throw new Error('Wallhaven yetişkin içeriği için API anahtarı gerekiyor; anahtarı Kaynaklar bölümüne ekle.');
        const whSort = config.gallery_order === 'newest' ? 'date_added'
            : config.gallery_order === 'random' ? 'random'
            : config.sort;
        const qParts = [];
        if (config.query.trim()) qParts.push(config.query.trim());
        if (config.policy.include_enabled && config.policy.all_included) {
            for (const term of parseTerms(config.policy.include_tags)) qParts.push(`+"${term}"`);
        }
        if (config.policy.exclude_enabled) {
            for (const term of parseTerms(config.policy.exclude_tags)) qParts.push(`-"${term}"`);
        }
        const params = {
            purity,
            categories: config.categories.map(x => (x ? '1' : '0')).join(''),
            sorting: whSort,
            page,
        };
        if (config.policy.minimum_width > 0 || config.policy.minimum_height > 0)
            params.atleast = `${Math.max(1, config.policy.minimum_width)}x${Math.max(1, config.policy.minimum_height)}`;
        if (config.policy.orientation === 'landscape') params.ratios = 'landscape';
        else if (config.policy.orientation === 'portrait') params.ratios = 'portrait';
        else if (config.policy.orientation === 'square') params.ratios = '1x1';
        if (qParts.length > 0) params.q = qParts.join(' ');
        if (apiKey) params.apikey = apiKey;

        const data = await this._wallhavenJson(queryUrl('https://wallhaven.cc/api/v1/search', params), cancellable);
        const entries = Array.isArray(data?.data) ? data.data : [];
        const items = [];
        let rejected = 0;
        const needTags = policyNeedsTags(config.policy);
        for (const entry of entries.slice(0, 24)) {
            if (cancellable?.is_cancelled()) break;
            let item;
            try { item = parseWallhaven(entry); } catch { continue; }
            const catIdx = entry.category === 'general' ? 0 : entry.category === 'anime' ? 1 : entry.category === 'people' ? 2 : -1;
            if (catIdx < 0 || !config.categories[catIdx]) continue;
            if (needTags && !item.tags) {
                try {
                    const detailUrl = queryUrl(`https://wallhaven.cc/api/v1/w/${item.id.slice(3)}`, apiKey ? {apikey: apiKey} : {});
                    const detail = await this._wallhavenJson(detailUrl, cancellable);
                    item.tags = Array.isArray(detail?.data?.tags)
                        ? detail.data.tags.map(t => String(t?.name ?? '')).filter(Boolean)
                        : [];
                } catch { continue; }
            }
            if (policyAccepts(config.policy, item)) items.push(item);
            else rejected++;
        }
        const lastPage = Number(data?.meta?.last_page);
        return {items, rejected, hasMore: Number.isFinite(lastPage) ? page < lastPage : entries.length === 24};
    }

    async _searchOpenverse(config, page, cancellable) {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const params = {
            q: config.query.trim() || 'landscape',
            mature: 'false',
            page_size: 20,
            page,
        };
        if (config.policy.orientation === 'landscape') params.aspect_ratio = 'wide';
        else if (config.policy.orientation === 'portrait') params.aspect_ratio = 'tall';
        else if (config.policy.orientation === 'square') params.aspect_ratio = 'square';
        if (config.policy.formats.length > 0) params.extension = config.policy.formats.join(',');
        if (config.policy.minimum_width >= 1920 || config.policy.minimum_height >= 1080) params.size = 'large';

        const data = await this.fetchJson(queryUrl('https://api.openverse.org/v1/images/', params), cancellable);
        const list = Array.isArray(data?.results) ? data.results : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            try { parsed.push(parseOpenverse(v)); } catch {}
        }
        const items = parsed.filter(w => w.rating !== Rating.ADULT && policyAccepts(config.policy, w));
        const pageCount = Number(data?.page_count);
        return {
            items,
            rejected: parsed.length - items.length,
            hasMore: Number.isFinite(pageCount) ? page < pageCount : list.length === 20,
        };
    }

    async _searchBooru(provider, config, page, cancellable) {
        if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
            return {items: [], rejected: 0, hasMore: false};
        const dan = provider === 'AIBooru';
        const host = dan ? 'https://aibooru.online/posts.json' : 'https://yande.re/post.json';
        const tagParts = config.query.trim().split(/\s+/).filter(Boolean).slice(0, 2);
        if (config.gallery_order === 'newest') tagParts.push(dan ? 'order:id_desc' : 'order:id');
        else if (config.gallery_order === 'random') tagParts.push('order:random');
        else if (config.gallery_order === 'source') tagParts.push('order:score');
        const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult];
        if (classes.filter(Boolean).length === 1) {
            const r = config.policy.safe ? (dan ? 'g' : 'safe')
                : config.policy.sketchy ? (dan ? 's' : 'questionable')
                : (dan ? 'e' : 'explicit');
            tagParts.push(`rating:${r}`);
        }
        if (dan && tagParts.length > 2) tagParts.length = 2;
        const data = await this.fetchJson(queryUrl(host, {limit: 24, tags: tagParts.join(' '), page}), cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            try { parsed.push(parseBooru(provider, v)); } catch {}
        }
        const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
    }

    async _searchNekos(config, page, cancellable) {
        const ratings = [];
        if (config.policy.safe) ratings.push('safe');
        if (config.policy.sketchy) ratings.push('suggestive', 'borderline');
        if (config.policy.adult) ratings.push('explicit');
        if (ratings.length === 0) return {items: [], rejected: 0, hasMore: false};
        const params = {limit: 24, offset: (page - 1) * 24, rating: ratings.join(',')};
        if (config.query.trim()) params.tags = config.query.trim();
        const data = await this.fetchJson(queryUrl('https://api.nekosapi.com/v4/images', params), cancellable);
        const list = Array.isArray(data?.items) ? data.items : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            const w = blankItem('NekosAPI', `nekos:${v.id}`);
            w.image = String(v.url ?? '');
            const sample = String(v.sample_url ?? '');
            const thumb = String(v.thumbnail_url ?? '');
            w.thumbnail = isImageUrl(thumb) ? thumb : isImageUrl(sample) ? sample : w.image;
            w.preview_url = isImageUrl(sample) ? sample : w.image;
            const r = String(v.rating ?? '');
            w.rating = r === 'safe' ? Rating.SAFE : (r === 'suggestive' || r === 'borderline') ? Rating.SKETCHY : r === 'explicit' ? Rating.ADULT : Rating.UNKNOWN;
            w.tags = Array.isArray(v.tags) ? v.tags.map(String) : null;
            w.author = String(v.artist_name ?? '');
            w.landing = String(v.source_url ?? '');
            w.width = parseDimension(v.width);
            w.height = parseDimension(v.height);
            if (isImageUrl(w.image)) parsed.push(w);
        }
        const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
        const total = Number(data?.count);
        return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(total) ? page * 24 < total : list.length === 24};
    }

    async _searchNasa(config, page, cancellable) {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const data = await this.fetchJson(queryUrl('https://images-api.nasa.gov/search', {
            q: config.query.trim() || 'nebula',
            media_type: 'image',
            page_size: 24,
            page,
        }), cancellable);
        const list = Array.isArray(data?.collection?.items) ? data.collection.items : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            const d = v?.data?.[0];
            if (!d) continue;
            const id = String(d.nasa_id ?? '');
            const w = blankItem('NASA', `nasa:${id}`);
            w.title = String(d.title ?? 'NASA');
            w.created_at = parseDate(d.date_created);
            w.rating = Rating.SAFE;
            w.tags = Array.isArray(d.keywords) ? d.keywords.map(String) : null;
            w.author = String(d.secondary_creator ?? '');
            w.license = 'NASA kaynak kredisi; üçüncü taraf hakları ayrıca kontrol edilmeli';
            w.landing = `https://images.nasa.gov/details/${id}`;
            if (Array.isArray(v.links)) {
                const orig = v.links.find(x => x.rel === 'canonical') || v.links[0];
                if (orig) {
                    w.image = String(orig.href ?? '');
                    w.width = parseDimension(orig.width);
                    w.height = parseDimension(orig.height);
                }
                const prev = v.links.find(x => x.rel === 'preview');
                w.thumbnail = prev ? String(prev.href ?? '') : w.image;
                const med = v.links.find(x => x.width === 1280);
                w.preview_url = med ? String(med.href ?? '') : w.image;
            }
            if (isImageUrl(w.image) && isImageUrl(w.thumbnail)) parsed.push(w);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const hasMore = Array.isArray(data?.collection?.links) && data.collection.links.some(l => l.rel === 'next');
        return {items, rejected: parsed.length - items.length, hasMore};
    }

    async _searchBing(config, page, cancellable) {
        if (page > 2 || !config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const u = `https://www.bing.com/HPImageArchive.aspx?format=js&idx=${(page - 1) * 4}&n=4&mkt=en-US&uhd=1`;
        const data = await this.fetchJson(u, cancellable);
        const list = Array.isArray(data?.images) ? data.images : [];
        const needle = config.query.trim().toLowerCase();
        const parsed = [];
        for (const v of list.slice(0, 4)) {
            if (v.wp !== true) continue;
            const base = String(v.urlbase ?? '');
            if (!base.startsWith('/th?id=OHR.')) continue;
            const w = blankItem('Bing', `bing:${String(v.hsh ?? '')}`);
            w.title = String(v.title ?? 'Bing Daily');
            w.thumbnail = `https://www.bing.com${base}_320x180.jpg`;
            w.preview_url = `https://www.bing.com${base}_1280x720.jpg`;
            w.image = `https://www.bing.com${base}_UHD.jpg`;
            w.width = 3840;
            w.height = 2160;
            w.created_at = parseYyyymmdd(String(v.startdate ?? ''));
            w.landing = String(v.copyrightlink ?? '');
            w.author = String(v.copyright ?? '');
            w.license = 'Bing / fotoğrafçının telif hakları';
            w.rating = Rating.SAFE;
            w.tags = [];
            if (!needle || w.title.toLowerCase().includes(needle) || w.author.toLowerCase().includes(needle))
                parsed.push(w);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: page < 2 && list.length === 4};
    }

    async _searchCommons(config, page, cancellable) {
        if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
        const data = await this.fetchJson(queryUrl('https://commons.wikimedia.org/w/api.php', {
            action: 'query',
            format: 'json',
            generator: 'search',
            gsrsearch: `${config.query.trim() || 'landscape'} filetype:bitmap`,
            gsrnamespace: 6,
            gsrlimit: 24,
            gsroffset: (page - 1) * 24,
            prop: 'imageinfo',
            iiprop: 'url|size|timestamp|extmetadata',
            iiurlwidth: 640,
        }), cancellable);
        const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
        const parsed = [];
        for (const v of pages) {
            const info = v?.imageinfo?.[0];
            if (!info) continue;
            const w = blankItem('Commons', `commons:${v.pageid}`);
            w.title = String(v.title ?? '').replace(/^File:/, '');
            w.image = String(info.url ?? '');
            w.thumbnail = String(info.thumburl ?? '');
            w.preview_url = w.thumbnail;
            w.landing = String(info.descriptionurl ?? '');
            w.width = parseDimension(info.width);
            w.height = parseDimension(info.height);
            w.created_at = parseDate(info.timestamp);
            w.author = stripHtml(info?.extmetadata?.Artist?.value ?? '');
            w.license = String(info?.extmetadata?.LicenseShortName?.value ?? '');
            w.tags = String(info?.extmetadata?.Categories?.value ?? '').split('|').filter(Boolean);
            try {
                validateHttpsUrl(w.image);
                validateHttpsUrl(w.thumbnail);
                parsed.push(w);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: Boolean(data?.continue)};
    }

    async _searchCleveland(config, page, cancellable) {
        if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
        const data = await this.fetchJson(queryUrl('https://openaccess-api.clevelandart.org/api/artworks/', {
            has_image: 1,
            cc0: 1,
            search: config.query.trim() || 'landscape',
            limit: 12,
            skip: (page - 1) * 12,
        }), cancellable);
        const rows = Array.isArray(data?.data) ? data.data : [];
        const parsed = [];
        for (const v of rows.slice(0, 12)) {
            if (v.share_license_status !== 'CC0') continue;
            const img = v?.images?.print;
            const web = v?.images?.web;
            const w = blankItem('Cleveland', `cma:${v.id}`);
            w.title = String(v.title ?? 'Cleveland Museum of Art');
            w.image = String(img?.url ?? '');
            w.thumbnail = String(web?.url ?? '');
            w.preview_url = w.image;
            w.width = parseDimension(img?.width);
            w.height = parseDimension(img?.height);
            w.landing = String(v.url ?? '');
            w.license = 'CC0 · Cleveland Museum of Art';
            w.author = Array.isArray(v.creators) ? v.creators.map(c => String(c.description ?? '')).filter(Boolean).join(', ') : '';
            w.tags = [String(v.type ?? ''), String(v.technique ?? ''), 'art'].filter(Boolean);
            if (isImageUrl(w.image) && isImageUrl(w.thumbnail)) parsed.push(w);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const total = Number(data?.info?.total);
        return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(total) ? page * 12 < total : rows.length === 12};
    }

    async _searchMet(config, page, cancellable) {
        if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
        const data = await this.fetchJson(queryUrl('https://collectionapi.metmuseum.org/public/collection/v1.1/search', {
            hasImages: 'true',
            isPublicDomain: 'true',
            q: config.query.trim() || 'landscape',
            limit: 8,
            offset: (page - 1) * 8,
        }), cancellable);
        const ids = Array.isArray(data?.objectIDs) ? data.objectIDs.slice(0, 8) : [];
        const parsed = [];
        for (const id of ids) {
            if (cancellable?.is_cancelled()) break;
            try {
                const v = await this.fetchJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, cancellable);
                if (v?.isPublicDomain !== true) continue;
                const w = blankItem('The Met', `met:${id}`);
                w.title = String(v.title ?? 'The Met');
                w.image = String(v.primaryImage ?? '');
                w.thumbnail = String(v.primaryImageSmall ?? '');
                w.preview_url = w.image;
                w.author = String(v.artistDisplayName ?? '');
                w.landing = String(v.objectURL ?? '');
                w.license = 'CC0 · The Metropolitan Museum of Art';
                w.created_at = parseDate(v.metadataDate);
                w.tags = [
                    ...(Array.isArray(v.tags) ? v.tags.map(t => String(t.term ?? '')) : []),
                    String(v.classification ?? ''),
                    String(v.medium ?? ''),
                ].filter(Boolean);
                if (isImageUrl(w.image) && isImageUrl(w.thumbnail)) parsed.push(w);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const total = Number(data?.total);
        return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(total) && page * 8 < total};
    }

    async _searchVam(config, page, cancellable) {
        if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
        const data = await this.fetchJson(queryUrl('https://api.vam.ac.uk/v2/objects/search', {
            q: config.query.trim() || 'landscape',
            images_exist: 1,
            page_size: 12,
            page,
        }), cancellable);
        const rows = Array.isArray(data?.records) ? data.records : [];
        const parsed = [];
        for (const v of rows.slice(0, 12)) {
            if (v?._images?.imageResolution !== 'high') continue;
            const base = String(v?._images?._iiif_image_base_url ?? '');
            try { validateHttpsUrl(base); } catch { continue; }
            const sysNo = String(v.systemNumber ?? '');
            const w = blankItem('V&A', `vam:${sysNo}`);
            w.title = String(v._primaryTitle ?? 'V&A');
            w.thumbnail = `${base}full/!400,400/0/default.jpg`;
            w.image = `${base}full/full/0/default.jpg`;
            w.preview_url = w.image;
            w.author = String(v?._primaryMaker?.name ?? '');
            w.landing = `https://collections.vam.ac.uk/item/${sysNo}/`;
            w.license = 'V&A · kullanım koşulları ve kaynak görselin hakları';
            w.tags = [String(v.objectType ?? ''), String(v._primaryPlace ?? ''), 'art'].filter(Boolean);
            parsed.push(w);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const pages = Number(data?.info?.pages);
        return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(pages) && page < pages};
    }

    async _searchLocal(config, page, cancellable) {
        const root = config.local_directory;
        if (!root || !GLib.file_test(root, GLib.FileTest.IS_DIR))
            throw new Error('Önce yerel resim klasörünü seç');
        const needle = config.query.trim().toLowerCase();
        const dir = Gio.File.new_for_path(root);
        const allFiles = [];
        const en = dir.enumerate_children('standard::name,standard::type,time::modified', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, cancellable);
        let info;
        while ((info = en.next_file(cancellable)) !== null) {
            if (info.get_file_type() !== Gio.FileType.REGULAR) continue;
            const name = info.get_name();
            const low = name.toLowerCase();
            if (!low.endsWith('.jpg') && !low.endsWith('.jpeg') && !low.endsWith('.png') && !low.endsWith('.webp'))
                continue;
            if (needle && !low.includes(needle)) continue;
            allFiles.push({
                name,
                path: GLib.build_filenamev([root, name]),
                mtime: info.get_modification_date_time()?.to_unix() ?? 0,
            });
            if (allFiles.length >= 2048) break;
        }
        en.close(null);
        allFiles.sort((a, b) => a.name.localeCompare(b.name));
        const start = Math.max(0, page - 1) * 24;
        const slice = allFiles.slice(start, start + 24);
        const items = [];
        let rejected = 0;
        for (const f of slice) {
            if (cancellable?.is_cancelled()) break;
            let width = 0;
            let height = 0;
            try {
                const [, w, h] = GdkPixbuf.Pixbuf.get_file_info(f.path);
                width = w || 0;
                height = h || 0;
            } catch {}
            const uri = Gio.File.new_for_path(f.path).get_uri();
            const item = {
                id: `local:${sha256Hex(uri)}`,
                provider: 'Yerel',
                title: f.name,
                thumbnail: uri,
                preview_url: uri,
                image: uri,
                landing: uri,
                rating: Rating.UNKNOWN,
                tags: null,
                width,
                height,
                author: '',
                license: 'Kişisel dosya',
                local: true,
                created_at: f.mtime,
            };
            if (policyAccepts(config.policy, item)) items.push(item);
            else rejected++;
        }
        return {items, rejected, hasMore: allFiles.length > start + 24};
    }
}
