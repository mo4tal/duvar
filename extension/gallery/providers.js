// Pure-GJS async HTTP engine (libsoup 3), 87 wallpaper providers,
// deduplicated 6-net / 3-decode LIFO thumbnail pipeline with 240-item RAM LRU &
// scaled async disk cache (remote + local + Freedesktop reuse), 3-min search TTL cache,
// async recursive local folder indexer, and verified wallpaper downloader.
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {searchExtraSource} from './adapters-extra.js';
import {selectedTopicQueryTerms} from './catalog.js';
import {
    enrichWallpaper, expandQueryContext, extractVisualSignature, LocalInventoryIndex,
} from './matcher.js';
import {
    APP_VERSION, findSourceById, parseDimension, parseTerms, policyAccepts, Rating,
    urlExtension, wallhavenPurity,
} from './model.js';
import {refreshRedditAccessToken} from './reddit-auth.js';
import {
    cancelPendingLocalIndexSave, defaultDownloadDir, ensureDir,
    loadLocalIndexAsync, logDiag, markCacheEntry, md5Hex, originalsCacheDir,
    readFileBytesAsync, readJsonFileAsync, recordCacheWrite,
    scheduleSaveLocalIndex, searchCacheDir, sha256Hex,
    thumbsCacheDir, trimCacheAsync, writeFileAsync, writeFileAtomic,
} from './store.js';

const decoder = new TextDecoder('utf-8');
const MAX_LRU_TEXTURES = 400;
const MAX_CONCURRENT_NET = 8;
const MAX_CONCURRENT_DECODE = 3;
const THUMB_MAX_DIM = 480;
const RAW_THUMB_SAVE_LIMIT = 768 * 1024;
const HOST_MIN_GAP_MS = Object.freeze({
    'backend.deviantart.com': 750,
    'arctic-shift.photon-reddit.com': 950,
    'oauth.reddit.com': 300,
    'danbooru.donmai.us': 450,
    'e621.net': 450,
    'upload.wikimedia.org': 220,
    'public.api.bsky.app': 150,
});
const SEARCH_CACHE_TTL_MS = 300_000;
const DISK_SEARCH_CACHE_TTL_MS = 2 * 3600 * 1000;
const MAX_SEARCH_CACHE = 256;
const MAX_DEAD_THUMB_IDS = 2000;
const DISK_CACHEABLE_ADAPTERS = new Set([
    'reddit', 'deviantart_rss', 'wikimedia_cat', 'space_rss', 'polyhaven',
    'peapix', 'win_spotlight', 'flickr_public', 'gbif', 'artstation',
    'lemmy', 'mastodon', 'misskey', 'eshuushuu', 'bluesky_feed', 'smk', 'nekos_best',
]);
const DISK_CACHEABLE_CORE = new Set([
    'NASA', 'Bing', 'BingJP', 'BingDE', 'Commons', 'V&A', 'Cleveland', 'The Met', 'Openverse', 'iNaturalist',
]);
const LOCAL_SCAN_TTL_MS = 30_000;
const LOCAL_MAX_DEPTH = 4;
const LOCAL_MAX_FILES = 10_000;
const LOCAL_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'jxl', 'bmp', 'gif']);

const BLOCKED_TAGS = new Set([
    'loli', 'lolicon', 'shota', 'shotacon', 'child', 'underage',
    'minor', 'toddler', 'baby', 'cub', 'bestiality', 'zoophilia',
    'preteen', 'young girl', 'young boy',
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

export function isPermanentDeadError(err) {
    const msg = String(err?.message || err || '');
    return /HTTP (?:400|401|403|404|410|451)\b|silinmiş|yer tutucu|geçersiz görsel|Unrecognized image|Fatal error reading/i.test(msg);
}

export function readImageHeaderDims(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : bytes?.get_data?.();
    if (!data || data.length < 10) return null;
    // PNG
    if (data.length >= 24 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4E && data[3] === 0x47) {
        const width = ((data[16] << 24) | (data[17] << 16) | (data[18] << 8) | data[19]) >>> 0;
        const height = ((data[20] << 24) | (data[21] << 16) | (data[22] << 8) | data[23]) >>> 0;
        return width > 0 && height > 0 ? {width, height} : null;
    }
    // GIF
    if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x38) {
        const width = data[6] | (data[7] << 8);
        const height = data[8] | (data[9] << 8);
        return width > 0 && height > 0 ? {width, height} : null;
    }
    // WebP (RIFF....WEBP)
    if (data.length >= 30 && data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46 &&
        data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50 &&
        data[12] === 0x56 && data[13] === 0x50 && data[14] === 0x38) {
        if (data[15] === 0x20) {
            const width = (data[26] | (data[27] << 8)) & 0x3FFF;
            const height = (data[28] | (data[29] << 8)) & 0x3FFF;
            return width > 0 && height > 0 ? {width, height} : null;
        }
        if (data[15] === 0x4C) {
            const bits = (data[21] | (data[22] << 8) | (data[23] << 16) | (data[24] << 24)) >>> 0;
            const width = (bits & 0x3FFF) + 1;
            const height = ((bits >>> 14) & 0x3FFF) + 1;
            return width > 0 && height > 0 ? {width, height} : null;
        }
        if (data[15] === 0x58) {
            const width = (data[24] | (data[25] << 8) | (data[26] << 16)) + 1;
            const height = (data[27] | (data[28] << 8) | (data[29] << 16)) + 1;
            return width > 0 && height > 0 ? {width, height} : null;
        }
    }
    // JPEG SOF0..SOF15
    if (data[0] === 0xFF && data[1] === 0xD8) {
        let i = 2;
        const maxScan = Math.min(data.length - 9, 131072);
        while (i < maxScan) {
            if (data[i] !== 0xFF) { i++; continue; }
            while (i < maxScan && data[i] === 0xFF) i++;
            if (i >= maxScan) break;
            const marker = data[i++];
            if (marker === 0xD9 || marker === 0xDA) break;
            if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD8)) continue;
            if (i + 1 >= data.length) break;
            const segLen = (data[i] << 8) | data[i + 1];
            if (segLen < 2) break;
            if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
                if (i + 7 < data.length) {
                    const height = (data[i + 3] << 8) | data[i + 4];
                    const width = (data[i + 5] << 8) | data[i + 6];
                    return width > 0 && height > 0 ? {width, height} : null;
                }
                break;
            }
            i += segLen;
        }
    }
    return null;
}

export function isDeletedPlaceholderDims(width, height, isLocal = false) {
    if (isLocal) return false;
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    if (w <= 0 || h <= 0) return true;
    // Imgur removed.png (161x81), Reddit deleted stub (130x60), tiny error banners / tracking pixels
    return w <= 165 && h <= 90;
}

function isPlaceholderResponseHeaders(url, finalUri, contentType, contentLength) {
    const lowFinal = String(finalUri || url || '').toLowerCase();
    const lowHost = urlHost(url);
    const ct = String(contentType || '').toLowerCase().split(';')[0].trim();
    if (ct && ((!ct.startsWith('image/') && ct !== 'application/octet-stream') || ct === 'image/svg+xml'))
        return 'HTTP 404 (geçersiz görsel yanıtı)';
    if ((lowHost === 'imgur.com' || lowHost.endsWith('.imgur.com') || lowFinal.includes('imgur.com')) &&
        (lowFinal.includes('/removed.png') || (contentLength > 0 && contentLength <= 600)))
        return 'HTTP 404 (Imgur görseli silinmiş)';
    if (lowFinal.includes('photo_unavailable') || lowFinal.includes('/deleted.png'))
        return 'HTTP 404 (görsel silinmiş)';
    return '';
}

function urlHost(raw) {
    try {
        return (GLib.Uri.parse(raw, GLib.UriFlags.NONE).get_host() || '').toLowerCase();
    } catch {
        return '';
    }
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

function hasBlockedText(text) {
    if (!text) return false;
    const low = String(text).toLowerCase();
    for (const bad of BLOCKED_TAGS) {
        if (new RegExp(`\\b${bad.replace(/\s+/g, '\\s+')}\\b`, 'i').test(low))
            return true;
    }
    return false;
}

function protectItem(item) {
    if (hasBlockedText(item.title)) return false;
    if (Array.isArray(item.tags) && item.tags.some(t => BLOCKED_TAGS.has(String(t).toLowerCase())))
        return false;
    if (item.rating === Rating.SAFE) return true;
    return Array.isArray(item.tags);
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
    const thumbnail = String(v?.thumbs?.large ?? v?.thumbs?.small ?? '');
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
    const cat = String(v?.category ?? '');
    return {
        id: `wh:${raw}`,
        provider: 'Wallhaven',
        title: cat ? `Wallhaven · ${cat} · ${raw}` : `Wallhaven · ${raw}`,
        thumbnail,
        preview_url: String(v?.thumbs?.original ?? v?.thumbs?.large ?? ''),
        image,
        landing: `https://wallhaven.cc/w/${raw}`,
        rating,
        tags,
        width: parseDimension(v?.dimension_x),
        height: parseDimension(v?.dimension_y),
        author: String(v?.uploader?.username ?? ''),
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
        : [];
    return {
        id: `ov:${id}`,
        provider: `Openverse / ${String(v?.source ?? '')}`,
        title: String(v?.title ?? '').slice(0, 512) || 'Openverse',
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

export function parseCivitai(v) {
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz görsel kimliği');
    const image = String(v?.url ?? '');
    validateHttpsUrl(image);
    const clean = image.split('?')[0].split('#')[0].toLowerCase();
    // Skip video files returned by Civitai
    if (clean.endsWith('.mp4') || clean.endsWith('.webm') || clean.endsWith('.mov'))
        throw new Error('Video öğesi atlandı');
    const level = String(v?.nsfwLevel ?? '').toLowerCase();
    let rating = Rating.UNKNOWN;
    if (level === 'none' || level === 'pg') rating = Rating.SAFE;
    else if (level === 'soft' || level === 'pg13' || level === 'r') rating = Rating.SKETCHY;
    else if (level === 'mature' || level === 'x' || level === 'xxx') rating = Rating.ADULT;
    else if (v?.nsfw === false) rating = Rating.SAFE;
    else if (v?.nsfw === true) rating = Rating.ADULT;

    const prompt = String(v?.meta?.prompt ?? '');
    if (hasBlockedText(prompt))
        throw new Error('Engellenen içerik etiketi');
    const rawTags = prompt
        .replace(/[()[\]{}<>:0-9.]+/g, ' ')
        .split(',')
        .map(s => s.trim().toLowerCase().replace(/\s+/g, ' '))
        .filter(s => s.length >= 2 && s.length <= 42)
        .slice(0, 48);

    // Civitai CDN supports width=450 resized thumbnails on image.civitai.com
    const thumbnail = image.includes('image.civitai.com') && image.includes('/width=')
        ? image.replace(/\/width=\d+/, '/width=480')
        : image;
    const previewUrl = image.includes('image.civitai.com') && image.includes('/width=')
        ? image.replace(/\/width=\d+/, '/width=1280')
        : image;

    const w = blankItem('Civitai', `civitai:${id}`);
    const modelName = String(v?.meta?.Model ?? '').trim();
    w.title = modelName ? `Civitai · ${modelName}` : `Civitai · ${id}`;
    w.thumbnail = thumbnail;
    w.preview_url = previewUrl;
    w.image = image;
    w.landing = `https://civitai.com/images/${id}`;
    w.rating = rating;
    w.tags = rawTags;
    w.width = parseDimension(v?.width);
    w.height = parseDimension(v?.height);
    w.author = String(v?.username ?? '');
    w.license = 'Civitai · içerik üreticisinin kullanım koşulları';
    w.created_at = parseDate(v?.createdAt);
    if (!protectItem(w))
        throw new Error('Engellenen içerik etiketi');
    return w;
}

export function parseBooru(provider, v) {
    if (v?.is_deleted === true || v?.is_pending === true || v?.is_banned === true || v?.status === 'deleted')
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

export function parsePicsum(v) {
    const id = String(v?.id ?? '').trim();
    if (!id || !/^\d+$/.test(id)) throw new Error('Geçersiz görsel kimliği');
    const image = validateHttpsUrl(String(v?.download_url ?? ''));
    const author = String(v?.author ?? '').trim();
    let landing = `https://picsum.photos/id/${id}/info`;
    try {
        if (v?.url) landing = validateHttpsUrl(String(v.url));
    } catch {}
    const w = blankItem('Picsum', `picsum:${id}`);
    w.title = author ? `Picsum · ${author}` : `Picsum · ${id}`;
    w.thumbnail = `https://picsum.photos/id/${id}/640/400`;
    w.preview_url = `https://picsum.photos/id/${id}/1600/1000`;
    w.image = image;
    w.landing = landing;
    w.rating = Rating.SAFE;
    w.tags = [];
    w.width = parseDimension(v?.width);
    w.height = parseDimension(v?.height);
    w.author = author;
    w.license = 'Unsplash / Lorem Picsum';
    return w;
}

export function parseInaturalistItems(v) {
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) return [];
    const photos = Array.isArray(v?.photos) ? v.photos.filter(p => p?.url).slice(0, 4) : [];
    if (photos.length === 0) return [];
    const taxon = v?.taxon || {};
    const species = String(taxon.preferred_common_name || taxon.name || v?.species_guess || 'Nature').trim();
    const place = String(v?.place_guess ?? '').trim();
    const baseTitle = place ? `${species} · ${place}` : species;
    const tags = [
        taxon.iconic_taxon_name,
        taxon.name,
        taxon.preferred_common_name,
        ...place.split(',').map(s => s.trim()),
    ].map(s => String(s ?? '').trim()).filter(s => s.length >= 2);
    const uniqTags = [...new Set(tags)].slice(0, 32);
    const createdAt = parseDate(v?.created_at || v?.observed_on || '');
    const total = photos.length;
    const out = [];
    for (let i = 0; i < total; i++) {
        const photo = photos[i];
        const rawUrl = String(photo?.url ?? '');
        if (!rawUrl) continue;
        const toSize = size => rawUrl.replace(/\/(square|small|medium|large|original)\./, `/${size}.`);
        let thumbnail;
        let previewUrl;
        let image;
        try {
            thumbnail = validateHttpsUrl(toSize('medium'));
            previewUrl = validateHttpsUrl(toSize('large'));
            image = validateHttpsUrl(toSize('original'));
        } catch { continue; }
        const w = blankItem('iNaturalist', i === 0 ? `inat:${id}` : `inat:${id}#${i + 1}`);
        w.title = total > 1 ? `${baseTitle} (${i + 1}/${total})` : baseTitle;
        w.thumbnail = thumbnail;
        w.preview_url = previewUrl;
        w.image = image;
        w.landing = `https://www.inaturalist.org/observations/${id}`;
        w.rating = Rating.SAFE;
        w.width = parseDimension(photo?.original_dimensions?.width);
        w.height = parseDimension(photo?.original_dimensions?.height);
        w.author = String(photo?.attribution || v?.user?.name || v?.user?.login || '').trim();
        const lic = String(photo?.license_code ?? '').trim();
        w.license = lic ? lic.toUpperCase() : 'Creative Commons · iNaturalist';
        w.created_at = createdAt;
        w.tags = uniqTags;
        out.push(w);
    }
    return out;
}

export function parseInaturalist(v) {
    const list = parseInaturalistItems(v);
    if (list.length === 0) throw new Error('Görsel URL eksik');
    return list[0];
}

export function parseKonachan(v) {
    if (v?.is_deleted === true || v?.is_pending === true || v?.status === 'deleted')
        throw new Error('Kullanılamayan kayıt');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const r = String(v?.rating ?? '').toLowerCase();
    if (r !== 's' && r !== 'safe')
        throw new Error('SFW olmayan kayıt atlandı');
    const w = blankItem('Konachan', `konachan:${id}`);
    w.title = `Konachan · ${id}`;
    w.created_at = typeof v.created_at === 'number' ? Math.trunc(v.created_at) : parseDate(v.created_at);
    w.rating = Rating.SAFE;
    w.tags = String(v.tags ?? '').split(/\s+/).filter(Boolean).slice(0, 512);
    w.thumbnail = String(v.preview_url ?? '');
    w.preview_url = String(v.sample_url ?? v.jpeg_url ?? '');
    w.image = String(v.file_url ?? v.jpeg_url ?? '');
    w.width = parseDimension(v.width);
    w.height = parseDimension(v.height);
    w.author = String(v.author ?? '');
    w.landing = `https://konachan.net/post/show/${id}`;
    if (!isImageUrl(w.image) || !isImageUrl(w.thumbnail))
        throw new Error('Desteklenmeyen veya gizli görsel');
    if (!isImageUrl(w.preview_url))
        w.preview_url = w.image;
    if (!protectItem(w))
        throw new Error('Engellenen içerik etiketi');
    return w;
}

export function parseSafebooru(v) {
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const r = String(v?.rating ?? 'safe').toLowerCase();
    const isSafe = r === 'safe' || r === 'general' || r === 's' || r === 'g';
    if (!isSafe)
        throw new Error('SFW olmayan kayıt atlandı');
    const dir = String(v?.directory ?? '').trim();
    const imgName = String(v?.image ?? '').trim();
    const baseName = imgName.replace(/\.[^.]+$/, '');
    const image = String(v?.file_url ?? '') || (dir && imgName ? `https://safebooru.org/images/${dir}/${imgName}` : '');
    const thumbnail = String(v?.preview_url ?? '') || (dir && baseName ? `https://safebooru.org/thumbnails/${dir}/thumbnail_${baseName}.jpg` : image);
    const previewUrl = String(v?.sample_url ?? '') || image;
    const w = blankItem('Safebooru', `safebooru:${id}`);
    w.title = `Safebooru · ${id}`;
    w.created_at = typeof v.change === 'number' ? Math.trunc(v.change) : parseDate(v.change);
    w.rating = Rating.SAFE;
    w.tags = String(v.tags ?? '').split(/\s+/).filter(Boolean).slice(0, 512);
    w.thumbnail = thumbnail;
    w.preview_url = isImageUrl(previewUrl) ? previewUrl : image;
    w.image = image;
    w.width = parseDimension(v.width);
    w.height = parseDimension(v.height);
    w.author = String(v.owner ?? '');
    w.landing = `https://safebooru.org/index.php?page=post&s=view&id=${id}`;
    if (!isImageUrl(w.image) || !isImageUrl(w.thumbnail))
        throw new Error('Desteklenmeyen veya gizli görsel');
    if (!protectItem(w))
        throw new Error('Engellenen içerik etiketi');
    return w;
}

export function buildBooruTags(provider, config) {
    const dan = provider === 'AIBooru';
    const moe = provider === 'Yande.re' || provider === 'Konachan';
    const safeOnly = provider === 'Konachan' || provider === 'Safebooru';
    const tagParts = [];
    if (safeOnly) {
        if (provider === 'Konachan') tagParts.push('rating:s');
    } else {
        const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult];
        const activeCount = classes.filter(Boolean).length;

        // Rating tag MUST come first on Danbooru-like APIs (2-tag anonymous limit) so it is never truncated.
        if (activeCount === 1) {
            const r = config.policy.safe ? (dan ? 'g' : 'safe')
                : config.policy.sketchy ? (dan ? 's' : 'questionable')
                : (dan ? 'e' : 'explicit');
            tagParts.push(`rating:${r}`);
        } else if (activeCount === 2 && !config.policy.safe) {
            tagParts.push(dan ? '-rating:g' : '-rating:safe');
        }
    }

    const qWords = config.query.trim().split(/\s+/).filter(Boolean);
    if (qWords.length > 0) {
        for (const w of qWords.slice(0, dan ? 1 : 2)) tagParts.push(w.toLowerCase());
    } else {
        const topicTerms = selectedTopicQueryTerms(config.policy, 1);
        if (topicTerms.length > 0)
            tagParts.push(topicTerms[0].toLowerCase().replace(/\s+/g, '_'));
    }

    if (provider === 'Safebooru') {
        if (config.gallery_order === 'newest') tagParts.push('sort:id:desc');
        else if (config.gallery_order === 'source' || config.gallery_order === 'resolution') tagParts.push('sort:score:desc');
    } else if (!dan || tagParts.length < 2) {
        if (config.gallery_order === 'newest') tagParts.push(dan ? 'order:id_desc' : 'order:id');
        else if (config.gallery_order === 'random') tagParts.push('order:random');
        else if (config.gallery_order === 'resolution' && moe) tagParts.push('order:mpixels');
        else if (dan) tagParts.push('order:id_desc');
        else if (config.gallery_order === 'source' || config.gallery_order === 'resolution' || config.gallery_order === 'wide') tagParts.push('order:score');
    }

    if (dan && tagParts.length > 2) tagParts.length = 2;
    return tagParts;
}

function sleepAsync(ms, cancellable) {
    return new Promise((resolve, reject) => {
        if (cancellable?.is_cancelled()) {
            reject(new Error('İptal edildi'));
            return;
        }
        let cid = 0;
        const tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            if (cid && cancellable && !cancellable.is_cancelled()) {
                try { cancellable.disconnect(cid); } catch {}
                cid = 0;
            }
            resolve();
            return GLib.SOURCE_REMOVE;
        });
        if (cancellable) {
            cid = cancellable.connect(() => {
                cid = 0;
                GLib.Source.remove(tid);
                reject(new Error('İptal edildi'));
            });
        }
    });
}

function yieldIdleAsync(cancellable = null) {
    return new Promise((resolve, reject) => {
        if (cancellable?.is_cancelled()) {
            reject(new Error('İptal edildi'));
            return;
        }
        GLib.idle_add(GLib.PRIORITY_LOW, () => {
            if (cancellable?.is_cancelled()) reject(new Error('İptal edildi'));
            else resolve();
            return GLib.SOURCE_REMOVE;
        });
    });
}

function decodePixbufFromStreamAsync(stream, maxDim, cancellable) {
    return new Promise((resolve, reject) => {
        if (cancellable?.is_cancelled()) {
            reject(new Error('İptal edildi'));
            return;
        }
        if (maxDim > 0) {
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, maxDim, maxDim, true, cancellable, (_src, res) => {
                try {
                    resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
        } else {
            GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable, (_src, res) => {
                try {
                    resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
        }
    });
}

function openFileStreamAsync(uriOrPath, cancellable) {
    const file = uriOrPath.startsWith('file://')
        ? Gio.File.new_for_uri(uriOrPath)
        : Gio.File.new_for_path(uriOrPath);
    return new Promise((resolve, reject) => {
        file.read_async(GLib.PRIORITY_DEFAULT, cancellable, (_src, res) => {
            try {
                resolve(file.read_finish(res));
            } catch (e) {
                reject(e);
            }
        });
    });
}

function freedesktopThumbPath(uri, mtime) {
    if (!uri || !uri.startsWith('file://')) return null;
    const hash = md5Hex(uri);
    const base = GLib.build_filenamev([GLib.get_user_cache_dir(), 'thumbnails']);
    for (const sizeDir of ['large', 'x-large', 'normal']) {
        const candidate = GLib.build_filenamev([base, sizeDir, `${hash}.png`]);
        if (GLib.file_test(candidate, GLib.FileTest.IS_REGULAR)) {
            if (!mtime) return candidate;
            try {
                const info = Gio.File.new_for_path(candidate).query_info('time::modified', Gio.FileQueryInfoFlags.NONE, null);
                const thumbMtime = info.get_modification_date_time()?.to_unix() ?? 0;
                if (thumbMtime >= mtime) return candidate;
            } catch {
                return candidate;
            }
        }
    }
    return null;
}

function encodeScaledThumbBuffer(pixbuf) {
    try {
        if (pixbuf.get_has_alpha()) {
            const [ok, buf] = pixbuf.save_to_bufferv('png', [], []);
            if (ok && buf?.length > 0) return {ext: 'png', buf};
        }
        const [ok, buf] = pixbuf.save_to_bufferv('jpeg', ['quality'], ['86']);
        if (ok && buf?.length > 0) return {ext: 'jpg', buf};
    } catch {}
    return null;
}

function deterministicHash(str, seed = 1) {
    let h = (seed ^ 0x811c9dc5) >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}

export class GalleryEngine {
    constructor(cacheMib = 256) {
        // Dedicated fast-fail session for search JSON/RSS APIs & HEAD probes
        this._session = new Soup.Session({
            max_conns: 40,
            max_conns_per_host: 6,
            timeout: 10,
            user_agent: `Duvar/${APP_VERSION} (GNOME Shell Extension; +https://github.com/mo4tal/duvar)`,
        });
        // Isolated session for thumbnails, previews, originals & downloads so scrolling never lags behind slow search APIs
        this._mediaSession = new Soup.Session({
            max_conns: 48,
            max_conns_per_host: 8,
            timeout: 20,
            user_agent: `Duvar/${APP_VERSION} (GNOME Shell Extension; +https://github.com/mo4tal/duvar)`,
        });
        this._cacheMib = cacheMib;
        this._wallhavenNextMs = 0;
        this._hostCooldowns = new Map();
        this._hostChains = new Map();
        this._hostNextMs = new Map();
        this._redditAuth = null;
        this._redditToken = '';
        this._redditTokenExp = 0;
        this._redditTokenPromise = null;
        this._redditCursors = new Map();
        this._bskyCursors = new Map();
        this._scrolling = false;
        this._encodeQueue = [];
        this._encodeIdleId = 0;
        this._searchCache = new Map();
        this._lru = new Map();
        this._deadThumbIds = new Set();
        this._thumbQueue = [];
        this._thumbNetInFlight = 0;
        this._decodeInFlight = 0;
        this._decodeWaiters = [];
        this._thumbPending = new Map(); // id -> {promise, callers, innerCancel}
        this._origPending = new Map();
        this._localScanCache = null; // {root, scannedAt, files}
        this._dirScanCache = new Map(); // dir -> {scannedAt, files}
        this._localDimIndex = null;
        this._localDimLoadPromise = null;
        this.localInventory = new LocalInventoryIndex();
        this._visualCache = new Map(); // itemId -> visual signature (dhash64, mood, colorTag, aspectRatio)
        this._downloadFiles = [];
        this._dirMonitors = [];
        this._watchDebounceTimer = 0;
        this._destroyed = false;
    }

    setCacheLimit(mib) {
        this._cacheMib = Math.max(32, Math.min(5120, Number(mib) || 256));
    }

    setScrolling(active) {
        const next = Boolean(active);
        if (this._scrolling === next) return;
        this._scrolling = next;
        if (!next && this._encodeQueue.length > 0)
            this._pumpEncodeQueue();
    }

    setRedditAuth(auth, accessToken = '', expiresAt = 0) {
        this._redditAuth = auth || null;
        this._redditToken = accessToken || '';
        this._redditTokenExp = expiresAt || 0;
        this._redditTokenPromise = null;
        this._redditCursors.clear();
        this._searchCache.clear();
    }

    async getRedditAccessToken(cancellable) {
        if (!this._redditAuth || cancellable?.is_cancelled()) return null;
        if (this._redditToken && Date.now() < this._redditTokenExp)
            return this._redditToken;
        if (!this._redditTokenPromise) {
            // Do not bind a single caller's cancellable into the shared token refresh promise
            this._redditTokenPromise = refreshRedditAccessToken(this._session, this._redditAuth, null)
                .then(res => {
                    this._redditTokenPromise = null;
                    if (res?.accessToken) {
                        this._redditToken = res.accessToken;
                        this._redditTokenExp = res.expiresAt;
                        return res.accessToken;
                    }
                    return null;
                })
                .catch(() => {
                    this._redditTokenPromise = null;
                    return null;
                });
        }
        return this._redditTokenPromise;
    }

    clearSearchCache() {
        this._searchCache.clear();
        this._localScanCache = null;
        this._redditCursors.clear();
        this._bskyCursors.clear();
        this._deadThumbIds.clear();
    }

    bumpHostBackoff(host, extraMs = 1500) {
        if (!host) return;
        const target = Date.now() + Math.max(500, Math.min(8000, Number(extraMs) || 1500));
        const cur = this._hostNextMs.get(host) || 0;
        if (target > cur)
            this._hostNextMs.set(host, target);
    }

    /**
     * Returns the host rate-limit bucket & max concurrent search lanes for a source,
     * enabling the 12-lane UI scheduler to stream independent fast CDNs immediately
     * without getting stalled behind serial throttled hosts (Arctic Shift / DeviantArt).
     */
    sourceHostBucket(src) {
        if (!src) return {host: 'misc', maxActive: 2, throttled: false};
        switch (src.adapter) {
        case 'reddit':
            return this._redditAuth
                ? {host: 'oauth.reddit.com', maxActive: 2, throttled: false}
                : {host: 'arctic-shift.photon-reddit.com', maxActive: 1, throttled: true};
        case 'deviantart_rss':
            return {host: 'backend.deviantart.com', maxActive: 1, throttled: true};
        case 'github_repo':
            return {host: 'api.github.com', maxActive: 3, throttled: false};
        case 'wikimedia_cat':
        case 'commons':
            return {host: 'commons.wikimedia.org', maxActive: 2, throttled: false};
        case 'lemmy':
        case 'mastodon':
        case 'misskey':
        case 'danbooru':
        case 'e621':
        case 'gelbooru':
        case 'philomena':
            return {host: String(src.params?.host || src.adapter), maxActive: 2, throttled: false};
        case 'bing':
            return {host: 'www.bing.com', maxActive: 2, throttled: false};
        case 'peapix':
            return {host: 'peapix.com', maxActive: 2, throttled: false};
        case 'artstation':
            return {host: 'www.artstation.com', maxActive: 2, throttled: false};
        case 'bluesky_feed':
            return {host: 'public.api.bsky.app', maxActive: 3, throttled: false};
        case 'smk':
            return {host: 'api.smk.dk', maxActive: 2, throttled: false};
        case 'nekos_best':
            return {host: 'nekos.best', maxActive: 2, throttled: false};
        default:
            return {host: `src:${src.id}`, maxActive: 2, throttled: false};
        }
    }

    isDeadThumb(id) {
        return this._deadThumbIds.has(id);
    }

    _markDeadThumb(id) {
        if (!id) return;
        if (this._deadThumbIds.size >= MAX_DEAD_THUMB_IDS) {
            const oldest = this._deadThumbIds.keys().next().value;
            this._deadThumbIds.delete(oldest);
        }
        this._deadThumbIds.add(id);
    }

    invalidateLocalIndex() {
        this._localScanCache = null;
        this._dirScanCache.clear();
    }

    stopWatchers() {
        if (this._watchDebounceTimer) {
            GLib.Source.remove(this._watchDebounceTimer);
            this._watchDebounceTimer = 0;
        }
        for (const mon of this._dirMonitors) {
            try { mon.cancel(); } catch {}
        }
        this._dirMonitors = [];
    }

    watchDirectories(dirs, onChanged) {
        this.stopWatchers();
        if (this._destroyed || !Array.isArray(dirs) || typeof onChanged !== 'function') return;
        const unique = [...new Set(dirs.filter(d => typeof d === 'string' && d.startsWith('/') && GLib.file_test(d, GLib.FileTest.IS_DIR)))];
        const watchTargets = [...unique];
        // Also monitor up to 12 immediate subdirectories so drops into subfolders trigger live updates
        for (const root of unique) {
            if (watchTargets.length >= 16) break;
            try {
                const en = Gio.File.new_for_path(root).enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
                let info;
                while ((info = en.next_file(null)) !== null && watchTargets.length < 16) {
                    const name = info.get_name();
                    if (!name || name.startsWith('.') || info.get_file_type() !== Gio.FileType.DIRECTORY) continue;
                    const sub = GLib.build_filenamev([root, name]);
                    if (!watchTargets.includes(sub)) watchTargets.push(sub);
                }
                en.close(null);
            } catch {}
        }
        const scheduleTrigger = () => {
            if (this._destroyed) return;
            if (this._watchDebounceTimer) GLib.Source.remove(this._watchDebounceTimer);
            this._watchDebounceTimer = GLib.timeout_add(GLib.PRIORITY_LOW, 450, () => {
                this._watchDebounceTimer = 0;
                if (this._destroyed) return GLib.SOURCE_REMOVE;
                this.invalidateLocalIndex();
                try { onChanged(); } catch {}
                return GLib.SOURCE_REMOVE;
            });
        };
        for (const dir of watchTargets) {
            try {
                const mon = Gio.File.new_for_path(dir).monitor_directory(Gio.FileMonitorFlags.NONE, null);
                mon.connect('changed', (_m, file, _other, evType) => {
                    if (evType === Gio.FileMonitorEvent.CREATED ||
                        evType === Gio.FileMonitorEvent.DELETED ||
                        evType === Gio.FileMonitorEvent.MOVED_IN ||
                        evType === Gio.FileMonitorEvent.MOVED_OUT ||
                        evType === Gio.FileMonitorEvent.CHANGES_DONE_HINT) {
                        const base = file?.get_basename?.() || '';
                        if (base.startsWith('.')) return;
                        scheduleTrigger();
                    }
                });
                this._dirMonitors.push(mon);
            } catch {}
        }
    }

    _recordDecodedVisual(item, pixbuf) {
        if (!item?.id || !pixbuf) return null;
        const sig = extractVisualSignature(pixbuf);
        if (!sig) return null;
        if (this._visualCache.size >= 2000) {
            const oldest = this._visualCache.keys().next().value;
            this._visualCache.delete(oldest);
        }
        this._visualCache.set(item.id, sig);
        item._dhash64 = sig.dhash64;
        enrichWallpaper(item, sig);

        if (item.local && item.image?.startsWith('file://')) {
            try {
                const path = Gio.File.new_for_uri(item.image).get_path();
                if (path) {
                    this.localInventory.updateVisual(path, sig);
                    if (this._localDimIndex && this._localDimIndex[path]) {
                        const rec = this._localDimIndex[path];
                        if (rec.dhash64 !== sig.dhash64) {
                            rec.dhash64 = sig.dhash64;
                            rec.mood = sig.mood;
                            rec.colorTag = sig.colorTag;
                            scheduleSaveLocalIndex(this._localDimIndex);
                        }
                    }
                }
            } catch {}
        } else if (!item.local && !item._ownedLocal && this.localInventory.size > 0) {
            const match = this.localInventory.matchRemoteItem(item, sig.dhash64);
            if (match?.entry) {
                item._ownedLocal = {
                    path: match.entry.path,
                    uri: match.entry.uri,
                    reason: match.reason,
                    distance: match.distance,
                };
            }
        }
        return sig;
    }

    getDownloadFolderFiles() {
        return this._downloadFiles;
    }

    async refreshLocalInventoryAsync(localDir, downloadDir, downloads = [], cancellable = null) {
        const dimIndex = await this._ensureLocalDimIndex(cancellable);
        const entries = [];
        const dlByPath = new Map();
        for (const d of (Array.isArray(downloads) ? downloads : [])) {
            if (d?.path) dlByPath.set(d.path, d);
        }
        const scanOne = async (dir, sourceKind) => {
            if (!dir || !dir.startsWith('/') || !GLib.file_test(dir, GLib.FileTest.IS_DIR))
                return [];
            const files = await this._scanDirFilesAsync(dir, cancellable);
            const list = [];
            for (const f of files) {
                const cached = dimIndex[f.path];
                const validCache = cached && cached.mtime === f.mtime && cached.size === f.size ? cached : null;
                const dl = dlByPath.get(f.path) || null;
                const uri = Gio.File.new_for_path(f.path).get_uri();
                const entry = {
                    path: f.path,
                    uri,
                    name: f.name,
                    relPath: f.relPath,
                    folder: f.folder,
                    ext: f.ext,
                    mtime: f.mtime,
                    size: f.size,
                    width: validCache?.w || dl?.width || 0,
                    height: validCache?.h || dl?.height || 0,
                    dhash64: validCache?.dhash64 || '',
                    mood: validCache?.mood || '',
                    colorTag: validCache?.colorTag || '',
                    remoteId: dl?.item?.id || '',
                    sourceKind,
                };
                entries.push(entry);
                list.push(entry);
            }
            return list;
        };

        const dlFiles = await scanOne(downloadDir || defaultDownloadDir(), 'download');
        if (localDir && localDir !== (downloadDir || defaultDownloadDir()))
            await scanOne(localDir, 'local');

        // Also index any tracked Duvar downloads residing outside the current download_directory
        for (const d of (Array.isArray(downloads) ? downloads : [])) {
            if (!d?.path || !GLib.file_test(d.path, GLib.FileTest.IS_REGULAR)) continue;
            entries.push({
                path: d.path,
                uri: Gio.File.new_for_path(d.path).get_uri(),
                name: GLib.path_get_basename(d.path),
                relPath: GLib.path_get_basename(d.path),
                folder: '',
                ext: (d.path.split('.').pop() || 'jpg').toLowerCase(),
                mtime: d.downloaded_at || 0,
                size: d.bytes || 0,
                width: d.width || 0,
                height: d.height || 0,
                dhash64: dimIndex[d.path]?.dhash64 || '',
                remoteId: d.item?.id || '',
                sourceKind: 'download',
            });
        }

        this._downloadFiles = dlFiles;
        this.localInventory.replaceAll(entries);
        return {count: this.localInventory.size, downloadFiles: dlFiles};
    }

    clearLru() {
        this._lru.clear();
    }

    destroy() {
        this._destroyed = true;
        this.stopWatchers();
        if (this._encodeIdleId) {
            GLib.Source.remove(this._encodeIdleId);
            this._encodeIdleId = 0;
        }
        this._encodeQueue = [];
        cancelPendingLocalIndexSave();
        this._session.abort();
        this._mediaSession.abort();
        for (const task of this._thumbQueue) {
            task.innerCancel?.cancel();
            task.reject(new Error('Kapatıldı'));
        }
        this._thumbQueue = [];
        for (const pending of this._thumbPending.values())
            pending.innerCancel?.cancel();
        this._thumbPending.clear();
        for (const pending of this._origPending.values())
            pending.innerCancel?.cancel();
        this._origPending.clear();
        for (const w of this._decodeWaiters) {
            if (w.cid && w.cancellable && !w.cancellable.is_cancelled()) {
                try { w.cancellable.disconnect(w.cid); } catch {}
            }
            w.reject(new Error('Kapatıldı'));
        }
        this._decodeWaiters = [];
        this._lru.clear();
        this._searchCache.clear();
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

    _acquireDecodeSlot(cancellable) {
        if (this._destroyed || cancellable?.is_cancelled())
            return Promise.reject(new Error('İptal edildi'));
        if (this._decodeInFlight < MAX_CONCURRENT_DECODE) {
            this._decodeInFlight++;
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const waiter = {resolve, reject, cancellable};
            if (cancellable) {
                waiter.cid = cancellable.connect(() => {
                    const idx = this._decodeWaiters.indexOf(waiter);
                    if (idx >= 0) this._decodeWaiters.splice(idx, 1);
                    reject(new Error('İptal edildi'));
                });
            }
            // LIFO decode priority so currently visible items decode first
            this._decodeWaiters.push(waiter);
        });
    }

    _releaseDecodeSlot() {
        this._decodeInFlight = Math.max(0, this._decodeInFlight - 1);
        while (!this._destroyed && this._decodeInFlight < MAX_CONCURRENT_DECODE && this._decodeWaiters.length > 0) {
            const w = this._decodeWaiters.pop();
            if (w.cid && w.cancellable && !w.cancellable.is_cancelled()) {
                try { w.cancellable.disconnect(w.cid); } catch {}
            }
            if (w.cancellable?.is_cancelled()) continue;
            this._decodeInFlight++;
            w.resolve();
        }
    }

    async _decodePixbufBounded(stream, maxDim, cancellable) {
        await this._acquireDecodeSlot(cancellable);
        try {
            return await decodePixbufFromStreamAsync(stream, maxDim, cancellable);
        } finally {
            try { stream.close_async(GLib.PRIORITY_LOW, null, () => {}); } catch {}
            this._releaseDecodeSlot();
        }
    }

    async _waitHostThrottle(host, cancellable) {
        const minGap = HOST_MIN_GAP_MS[host] || 0;
        if (minGap <= 0) return;
        const prev = this._hostChains.get(host) || Promise.resolve();
        let release;
        const next = new Promise(resolve => { release = resolve; });
        this._hostChains.set(host, prev.then(() => next));
        try {
            await prev;
            if (this._destroyed || cancellable?.is_cancelled())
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
            if (this._destroyed || cancellable?.is_cancelled()) {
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
                    // For image fetches only: detect deleted-image placeholders (Imgur removed.png 503B, Flickr unavailable, HTML error pages)
                    if (imageOnly) {
                        const finalUri = String(msg.get_uri()?.to_string?.() || url);
                        const ctype = msg.get_response_headers()?.get_one('Content-Type') || '';
                        const placeholderErr = isPlaceholderResponseHeaders(url, finalUri, ctype, bytes.get_size());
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

    /**
     * Ultra-lightweight HTTP HEAD liveness probe (zero body bytes downloaded, 1.5s cap).
     * Used to filter deleted i.redd.it / Imgur / federated images BEFORE they ever enter Explore.
     */
    probeImageAlive(url, cancellable, timeoutMs = 1500) {
        try {
            validateHttpsUrl(url);
        } catch {
            return Promise.resolve(false);
        }
        return new Promise(resolve => {
            if (this._destroyed || cancellable?.is_cancelled()) {
                resolve(true);
                return;
            }
            let settled = false;
            const localCancel = new Gio.Cancellable();
            let outerCid = 0;
            const finish = val => {
                if (settled) return;
                settled = true;
                if (tid) { GLib.Source.remove(tid); tid = 0; }
                if (outerCid && cancellable && !cancellable.is_cancelled()) {
                    try { cancellable.disconnect(outerCid); } catch {}
                    outerCid = 0;
                }
                resolve(val);
            };
            let tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(300, timeoutMs), () => {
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
                    if (status === 400 || status === 401 || status === 403 || status === 404 || status === 410 || status === 422 || status === 451) {
                        finish(false);
                        return;
                    }
                    if (status >= 200 && status < 300) {
                        const finalUri = String(msg.get_uri()?.to_string?.() || url);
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

    async filterAliveItems(items, cancellable, concurrency = 10, budgetMs = 1800) {
        if (!Array.isArray(items) || items.length === 0) return [];
        const results = new Array(items.length).fill(null);
        const deadline = Date.now() + Math.max(400, budgetMs);
        let cursor = 0;
        const worker = async () => {
            while (!this._destroyed && !cancellable?.is_cancelled()) {
                const idx = cursor++;
                if (idx >= items.length) break;
                const item = items[idx];
                if (!item || item.local) {
                    results[idx] = item;
                    continue;
                }
                const remaining = deadline - Date.now();
                if (remaining <= 150) {
                    // Wall-clock budget reached: keep remaining items optimistically;
                    // any dead thumbnail is still pruned automatically on load.
                    results[idx] = item;
                    continue;
                }
                const probeCap = Math.min(1400, remaining);
                const alive = await this.probeImageAlive(item.image, cancellable, probeCap);
                if (alive) {
                    results[idx] = item;
                    continue;
                }
                // Original URL is dead (404/removed): rescue via full-res preview_url ONLY if distinct & alive
                const rem2 = deadline - Date.now();
                if (rem2 > 150 && item.preview_url && item.preview_url !== item.image) {
                    const prevAlive = await this.probeImageAlive(item.preview_url, cancellable, Math.min(1200, rem2));
                    if (prevAlive) {
                        item.image = item.preview_url;
                        results[idx] = item;
                        continue;
                    }
                }
                this._markDeadThumb(item.id);
            }
        };
        const lanes = Math.min(concurrency, items.length);
        await Promise.all(Array.from({length: lanes}, () => worker()));
        if (this._destroyed || cancellable?.is_cancelled())
            throw new Error('İptal edildi');
        return results.filter(Boolean);
    }

    /**
     * Tries each unique HTTPS URL candidate in order when a host returns HTTP 403/404/410
     * or a transient 5xx error. Eliminates dead-URL 404 failures on deleted Reddit i.redd.it
     * originals, expired preview.redd.it thumbs, federated Lemmy mirrors, and ArtStation covers.
     */
    async fetchBytesWithFallback(urls, maxBytes, cancellable, headers = null) {
        const unique = [];
        for (const u of urls) {
            if (typeof u !== 'string' || !u.startsWith('https://')) continue;
            if (!unique.includes(u)) unique.push(u);
        }
        if (unique.length === 0)
            throw new Error('Geçerli görsel adresi yok');
        let lastErr = null;
        for (let i = 0; i < unique.length; i++) {
            if (this._destroyed || cancellable?.is_cancelled())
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
            if (this._destroyed || cancellable?.is_cancelled()) {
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

    async _wallhavenJson(url, cancellable) {
        const now = Date.now();
        if (now < this._wallhavenNextMs)
            await sleepAsync(this._wallhavenNextMs - now, cancellable);
        this._wallhavenNextMs = Date.now() + 1400;
        return this.fetchJson(url, cancellable);
    }

    async fetchWallhavenTags(item, apiKey, cancellable) {
        if (!item?.id?.startsWith('wh:')) return item?.tags ?? [];
        if (Array.isArray(item.tags)) return item.tags;
        const rawId = item.id.slice(3);
        const url = queryUrl(`https://wallhaven.cc/api/v1/w/${rawId}`, apiKey ? {apikey: apiKey} : {});
        const detail = await this._wallhavenJson(url, cancellable);
        const tags = Array.isArray(detail?.data?.tags)
            ? detail.data.tags.map(t => String(t?.name ?? '')).filter(Boolean)
            : [];
        item.tags = tags;
        if (!item.author && detail?.data?.uploader?.username)
            item.author = String(detail.data.uploader.username);
        return tags;
    }

    _thumbCacheKey(item) {
        return item.local
            ? `${item.id}:${item.created_at || 0}:${item.bytes || 0}`
            : item.id;
    }

    // Deduplicated LIFO priority thumbnail loader with scaled async disk cache (remote + local)
    loadThumbnail(item, cancellable) {
        const hit = this.getCachedTexture(item.id);
        if (hit) return Promise.resolve(hit);
        if (this._deadThumbIds.has(item.id))
            return Promise.reject(new Error('HTTP 404 (önbellekte ölü adres)'));
        if (this._destroyed || cancellable?.is_cancelled())
            return Promise.reject(new Error('İptal edildi'));

        let entry = this._thumbPending.get(item.id);
        if (!entry) {
            const innerCancel = new Gio.Cancellable();
            entry = {callers: 0, innerCancel, promise: null};
            entry.promise = new Promise((resolve, reject) => {
                const task = {item, innerCancel, resolve, reject};
                this._thumbQueue.push(task);
                this._pumpThumbs();
            }).finally(() => {
                if (this._thumbPending.get(item.id) === entry)
                    this._thumbPending.delete(item.id);
            });
            this._thumbPending.set(item.id, entry);
        }

        entry.callers++;
        return new Promise((resolve, reject) => {
            let settled = false;
            let cid = 0;
            const cleanupCaller = () => {
                if (cid && cancellable) {
                    const idToDisconnect = cid;
                    cid = 0;
                    if (!cancellable.is_cancelled()) {
                        try { cancellable.disconnect(idToDisconnect); } catch {}
                    }
                }
            };
            if (cancellable) {
                cid = cancellable.connect(() => {
                    if (settled) return;
                    settled = true;
                    // Never call cancellable.disconnect() inside its own 'cancelled' callback (GLib mutex deadlock!)
                    cid = 0;
                    entry.callers--;
                    if (entry.callers <= 0) {
                        if (this._thumbPending.get(item.id) === entry)
                            this._thumbPending.delete(item.id);
                        entry.innerCancel.cancel();
                        const idx = this._thumbQueue.findIndex(t => t.innerCancel === entry.innerCancel);
                        if (idx >= 0) {
                            const [removed] = this._thumbQueue.splice(idx, 1);
                            removed.reject(new Error('İptal edildi'));
                        }
                    }
                    reject(new Error('İptal edildi'));
                });
            }
            entry.promise.then(tex => {
                if (settled) return;
                settled = true;
                cleanupCaller();
                resolve(tex);
            }).catch(err => {
                if (settled) return;
                settled = true;
                cleanupCaller();
                reject(err);
            });
        });
    }

    _pumpThumbs() {
        while (!this._destroyed && this._thumbNetInFlight < MAX_CONCURRENT_NET && this._thumbQueue.length > 0) {
            const task = this._thumbQueue.pop();
            if (task.innerCancel?.is_cancelled()) {
                task.reject(new Error('İptal edildi'));
                continue;
            }
            this._thumbNetInFlight++;
            this._runThumbTask(task)
                .then(tex => task.resolve(tex))
                .catch(err => task.reject(err))
                .finally(() => {
                    this._thumbNetInFlight--;
                    this._pumpThumbs();
                });
        }
    }

    async _runThumbTask(task) {
        const {item, innerCancel} = task;
        const cached = this.getCachedTexture(item.id);
        if (cached) return cached;

        const keyHash = sha256Hex(this._thumbCacheKey(item));
        const jpgPath = GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.jpg`]);
        const pngPath = GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.png`]);
        const legacyPath = GLib.build_filenamev([thumbsCacheDir(), `${sha256Hex(item.id)}.img`]);

        // 1. Check our fast pre-scaled disk thumbnail cache first (both remote & local!)
        const existingDisk = GLib.file_test(jpgPath, GLib.FileTest.IS_REGULAR) ? jpgPath
            : GLib.file_test(pngPath, GLib.FileTest.IS_REGULAR) ? pngPath
            : GLib.file_test(GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.img`]), GLib.FileTest.IS_REGULAR)
                ? GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.img`])
            : GLib.file_test(legacyPath, GLib.FileTest.IS_REGULAR) ? legacyPath : null;

        if (existingDisk) {
            try {
                let targetMax = THUMB_MAX_DIM;
                if (!item.local) {
                    const [fmt, origW, origH] = GdkPixbuf.Pixbuf.get_file_info(existingDisk);
                    if (fmt && isDeletedPlaceholderDims(origW, origH, false)) {
                        try { GLib.unlink(existingDisk); } catch {}
                        this._markDeadThumb(item.id);
                        throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
                    }
                    if (fmt && origW > 0 && origH > 0 && origW <= THUMB_MAX_DIM && origH <= THUMB_MAX_DIM)
                        targetMax = 0;
                }
                const stream = await openFileStreamAsync(existingDisk, innerCancel);
                const pixbuf = await this._decodePixbufBounded(stream, targetMax, innerCancel);
                if (!item.local && isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false)) {
                    try { GLib.unlink(existingDisk); } catch {}
                    this._markDeadThumb(item.id);
                    throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
                }
                this._recordDecodedVisual(item, pixbuf);
                const tex = Gdk.Texture.new_for_pixbuf(pixbuf);
                this._putLru(item.id, tex);
                return tex;
            } catch (err) {
                if (this._deadThumbIds.has(item.id)) throw err;
                // Corrupt cache entry: unlink and fall through to regenerate
                try { GLib.unlink(existingDisk); } catch {}
            }
        }

        // 2. Local image: check Freedesktop standard thumbnail cache (~/.cache/thumbnails/large/)
        if (item.local || item.thumbnail.startsWith('file://')) {
            const fdThumb = freedesktopThumbPath(item.thumbnail, item.created_at);
            if (fdThumb) {
                try {
                    const stream = await openFileStreamAsync(fdThumb, innerCancel);
                    const pixbuf = await this._decodePixbufBounded(stream, THUMB_MAX_DIM, innerCancel);
                    this._recordDecodedVisual(item, pixbuf);
                    const tex = Gdk.Texture.new_for_pixbuf(pixbuf);
                    this._putLru(item.id, tex);
                    return tex;
                } catch {}
            }
            // Stream-decode directly from disk without copying 25MB into JS memory
            const stream = await openFileStreamAsync(item.thumbnail, innerCancel);
            const pixbuf = await this._decodePixbufBounded(stream, THUMB_MAX_DIM, innerCancel);
            this._recordDecodedVisual(item, pixbuf);
            const tex = Gdk.Texture.new_for_pixbuf(pixbuf);
            this._putLru(item.id, tex);
            this._persistScaledThumbAsync(keyHash, pixbuf, item.rating);
            return tex;
        }

        // 3. Remote image: fetch thumbnail with 404/403 fallback chain, decode off main thread
        let bytes;
        try {
            bytes = await this.fetchBytesWithFallback(
                [item.thumbnail, item.preview_url, item.image],
                12 * 1024 * 1024,
                innerCancel
            );
        } catch (err) {
            if (isPermanentDeadError(err))
                this._markDeadThumb(item.id);
            throw err;
        }
        const hdrDims = readImageHeaderDims(bytes);
        if (hdrDims && isDeletedPlaceholderDims(hdrDims.width, hdrDims.height, false)) {
            this._markDeadThumb(item.id);
            throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
        }
        const decodeMax = (hdrDims && hdrDims.width <= THUMB_MAX_DIM && hdrDims.height <= THUMB_MAX_DIM) ? 0 : THUMB_MAX_DIM;
        const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
        let pixbuf;
        try {
            pixbuf = await this._decodePixbufBounded(stream, decodeMax, innerCancel);
        } catch (err) {
            if (!innerCancel?.is_cancelled())
                this._markDeadThumb(item.id);
            throw err;
        }
        if (isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false)) {
            this._markDeadThumb(item.id);
            throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
        }
        this._recordDecodedVisual(item, pixbuf);
        const tex = Gdk.Texture.new_for_pixbuf(pixbuf);
        this._putLru(item.id, tex);
        if (bytes.get_size() <= RAW_THUMB_SAVE_LIMIT) {
            // Fast path: remote thumbnail is already compact — save raw bytes asynchronously (0ms main-thread CPU)
            const dest = GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.img`]);
            writeFileAsync(dest, bytes).then(sz => {
                recordCacheWrite(sz);
                markCacheEntry(dest, item.rating);
                trimCacheAsync(this._cacheMib, false).catch(() => {});
            }).catch(() => {});
        } else {
            this._persistScaledThumbAsync(keyHash, pixbuf, item.rating);
        }
        return tex;
    }

    _persistScaledThumbAsync(keyHash, pixbuf, rating) {
        if (this._destroyed) return;
        if (this._encodeQueue.length >= 24) this._encodeQueue.shift();
        this._encodeQueue.push({keyHash, pixbuf, rating});
        if (!this._scrolling)
            this._pumpEncodeQueue();
    }

    _pumpEncodeQueue() {
        if (this._destroyed || this._scrolling || this._encodeIdleId || this._encodeQueue.length === 0)
            return;
        this._encodeIdleId = GLib.timeout_add(GLib.PRIORITY_LOW, 80, () => {
            this._encodeIdleId = 0;
            if (this._destroyed || this._scrolling || this._encodeQueue.length === 0)
                return GLib.SOURCE_REMOVE;
            const job = this._encodeQueue.shift();
            const encoded = encodeScaledThumbBuffer(job.pixbuf);
            if (encoded) {
                const dest = GLib.build_filenamev([thumbsCacheDir(), `${job.keyHash}.${encoded.ext}`]);
                writeFileAsync(dest, encoded.buf).then(sz => {
                    recordCacheWrite(sz);
                    markCacheEntry(dest, job.rating);
                    trimCacheAsync(this._cacheMib, false).catch(() => {});
                }).catch(() => {});
            }
            if (this._encodeQueue.length > 0 && !this._scrolling)
                this._pumpEncodeQueue();
            return GLib.SOURCE_REMOVE;
        });
    }

    async loadPreview(item, cancellable) {
        if (!item?.preview_url || item.preview_url === item.image || item.local || item.preview_url.startsWith('file://'))
            return null;
        try {
            const bytes = await this.fetchBytesWithFallback(
                [item.preview_url, item.thumbnail],
                16 * 1024 * 1024,
                cancellable
            );
            const hdrDims = readImageHeaderDims(bytes);
            if (hdrDims && isDeletedPlaceholderDims(hdrDims.width, hdrDims.height, false))
                return null;
            const decodeMax = (hdrDims && hdrDims.width <= 1600 && hdrDims.height <= 1600) ? 0 : 1600;
            const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
            const pixbuf = await this._decodePixbufBounded(stream, decodeMax, cancellable);
            if (isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false))
                return null;
            return Gdk.Texture.new_for_pixbuf(pixbuf);
        } catch {
            return null;
        }
    }

    async loadOriginal(item, cancellable) {
        if (item.local || item.image.startsWith('file://')) {
            const stream = await openFileStreamAsync(item.image, cancellable);
            const pixbuf = await this._decodePixbufBounded(stream, 0, cancellable);
            return Gdk.Texture.new_for_pixbuf(pixbuf);
        }

        const diskPath = GLib.build_filenamev([originalsCacheDir(), `${sha256Hex(item.id)}.img`]);
        if (GLib.file_test(diskPath, GLib.FileTest.IS_REGULAR)) {
            try {
                const stream = await openFileStreamAsync(diskPath, cancellable);
                const pixbuf = await this._decodePixbufBounded(stream, 0, cancellable);
                if (isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false)) {
                    try { GLib.unlink(diskPath); } catch {}
                    this._markDeadThumb(item.id);
                    throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
                }
                return Gdk.Texture.new_for_pixbuf(pixbuf);
            } catch (err) {
                if (this._deadThumbIds.has(item.id)) throw err;
                try { GLib.unlink(diskPath); } catch {}
            }
        }

        let bytes;
        try {
            bytes = await this.fetchBytesWithFallback(
                [item.image, item.preview_url, item.thumbnail],
                64 * 1024 * 1024,
                cancellable
            );
        } catch (err) {
            if (isPermanentDeadError(err))
                this._markDeadThumb(item.id);
            throw err;
        }
        const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
        let pixbuf;
        try {
            pixbuf = await this._decodePixbufBounded(stream, 0, cancellable);
        } catch (err) {
            if (!cancellable?.is_cancelled())
                this._markDeadThumb(item.id);
            throw err;
        }
        if (isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false)) {
            this._markDeadThumb(item.id);
            throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
        }
        // Save asynchronously only AFTER pixel verification passes
        writeFileAsync(diskPath, bytes).then(sz => {
            recordCacheWrite(sz);
            markCacheEntry(diskPath, item.rating);
            trimCacheAsync(this._cacheMib, false).catch(() => {});
        }).catch(() => {});
        return Gdk.Texture.new_for_pixbuf(pixbuf);
    }

    async downloadWallpaper(item, directory, cancellable) {
        const dir = directory && directory.startsWith('/') ? directory : defaultDownloadDir();
        ensureDir(dir, 0o755);
        let bytes;
        if (item.local || item.image.startsWith('file://')) {
            bytes = await readFileBytesAsync(item.image, cancellable);
        } else {
            const diskPath = GLib.build_filenamev([originalsCacheDir(), `${sha256Hex(item.id)}.img`]);
            if (GLib.file_test(diskPath, GLib.FileTest.IS_REGULAR)) {
                bytes = await readFileBytesAsync(diskPath, cancellable);
            } else {
                bytes = await this.fetchBytesWithFallback(
                    [item.image, item.preview_url, item.thumbnail],
                    64 * 1024 * 1024,
                    cancellable
                );
            }
        }

        // Verify actual pixels before saving to disk
        const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
        const pixbuf = await decodePixbufFromStreamAsync(stream, 0, cancellable);
        const width = pixbuf.get_width();
        const height = pixbuf.get_height();
        if (width <= 0 || height <= 0)
            throw new Error('Görsel piksel doğrulamasından geçemedi');
        if (!item.local && isDeletedPlaceholderDims(width, height, false)) {
            this._markDeadThumb(item.id);
            throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
        }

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

    _searchCacheKey(provider, config, page, hasKey) {
        return JSON.stringify([
            'v4-multi-alive', provider, page, config.query, config.gallery_order, config.sort,
            config.wallhaven_top_range, config.categories, config.local_directory,
            hasKey, Boolean(this._redditAuth), config.policy,
        ]);
    }

    _canDiskCacheSearch(provider, src, config, page) {
        if (page > 2 || config.gallery_order === 'random' || provider === 'Yerel')
            return false;
        const eligible = DISK_CACHEABLE_CORE.has(provider) ||
            Boolean(src && DISK_CACHEABLE_ADAPTERS.has(src.adapter));
        if (!eligible) return false;
        // Privacy invariant: never persist sensitive/NSFW search results on disk when remember_sensitive is off
        const isSensitive = Boolean(src?.nsfwCapable || config.policy?.adult || config.policy?.sketchy);
        if (isSensitive && !config.remember_sensitive)
            return false;
        return true;
    }

    _diskSearchCachePath(cacheKey) {
        return GLib.build_filenamev([searchCacheDir(), `${sha256Hex(cacheKey).slice(0, 20)}.json`]);
    }

    hasWarmSearchCache(provider, config, page, hasKey = false) {
        if (config.gallery_order === 'random' || provider === 'Yerel') return false;
        const cacheKey = this._searchCacheKey(provider, config, page, Boolean(hasKey));
        const ram = this._searchCache.get(cacheKey);
        if (ram && (Date.now() - ram.ts) < SEARCH_CACHE_TTL_MS) return true;
        const srcMeta = findSourceById(provider, config);
        if (this._canDiskCacheSearch(provider, srcMeta, config, page))
            return GLib.file_test(this._diskSearchCachePath(cacheKey), GLib.FileTest.IS_REGULAR);
        return false;
    }

    // All 187+ wallpaper providers with 5-min RAM + 2-hour privacy-safe disk TTL search cache
    async search(provider, config, page, apiKey, cancellable) {
        const useCache = config.gallery_order !== 'random' && provider !== 'Yerel';
        const cacheKey = useCache ? this._searchCacheKey(provider, config, page, Boolean(apiKey)) : null;
        if (cacheKey && this._searchCache.has(cacheKey)) {
            const hit = this._searchCache.get(cacheKey);
            if (Date.now() - hit.ts < SEARCH_CACHE_TTL_MS)
                return hit.batch;
            this._searchCache.delete(cacheKey);
        }

        const srcMeta = findSourceById(provider, config);
        const allowDisk = cacheKey && this._canDiskCacheSearch(provider, srcMeta, config, page);
        const diskPath = allowDisk ? this._diskSearchCachePath(cacheKey) : null;
        if (diskPath && GLib.file_test(diskPath, GLib.FileTest.IS_REGULAR)) {
            const cached = await readJsonFileAsync(diskPath, null, cancellable);
            if (cached && cached.batch && Array.isArray(cached.batch.items) &&
                (Date.now() - (cached.ts || 0)) < DISK_SEARCH_CACHE_TTL_MS) {
                if (cached.redditCursor && this._redditCursors)
                    this._redditCursors.set(cached.redditCursorKey, cached.redditCursor);
                if (cached.bskyCursor && this._bskyCursors)
                    this._bskyCursors.set(cached.bskyCursorKey, cached.bskyCursor);
                this._searchCache.set(cacheKey, {ts: Date.now(), batch: cached.batch});
                return cached.batch;
            }
        }

        let batch;
        switch (provider) {
        case 'Wallhaven': batch = await this._searchWallhaven(config, page, apiKey, cancellable); break;
        case 'Openverse': batch = await this._searchOpenverse(config, page, cancellable); break;
        case 'Picsum': batch = await this._searchPicsum(config, page, cancellable); break;
        case 'iNaturalist': batch = await this._searchInaturalist(config, page, cancellable); break;
        case 'NASA': batch = await this._searchNasa(config, page, cancellable); break;
        case 'Bing': batch = await this._searchBing(config, page, cancellable, 'en-US', 'Bing'); break;
        case 'BingJP': batch = await this._searchBing(config, page, cancellable, 'ja-JP', 'BingJP'); break;
        case 'BingDE': batch = await this._searchBing(config, page, cancellable, 'de-DE', 'BingDE'); break;
        case 'Commons': batch = await this._searchCommons(config, page, cancellable); break;
        case 'Civitai': batch = await this._searchCivitai(config, page, cancellable); break;
        case 'Konachan': batch = await this._searchKonachan(config, page, cancellable); break;
        case 'Safebooru': batch = await this._searchSafebooru(config, page, cancellable); break;
        case 'Yande.re': batch = await this._searchBooru('Yande.re', config, page, cancellable); break;
        case 'AIBooru': batch = await this._searchBooru('AIBooru', config, page, cancellable); break;
        case 'NekosAPI': batch = await this._searchNekos(config, page, cancellable); break;
        case 'V&A': batch = await this._searchVam(config, page, cancellable); break;
        case 'Cleveland': batch = await this._searchCleveland(config, page, cancellable); break;
        case 'The Met': batch = await this._searchMet(config, page, cancellable); break;
        case 'Yerel': batch = await this._searchLocal(config, page, cancellable); break;
        default: {
            if (!srcMeta) throw new Error(`Bilinmeyen kaynak: ${provider}`);
            batch = await searchExtraSource(this, srcMeta, config, page, cancellable);
            break;
        }
        }

        if (this._destroyed || cancellable?.is_cancelled())
            throw new Error('İptal edildi');

        if (cacheKey && batch) {
            this._searchCache.set(cacheKey, {ts: Date.now(), batch});
            while (this._searchCache.size > MAX_SEARCH_CACHE) {
                const oldest = this._searchCache.keys().next().value;
                this._searchCache.delete(oldest);
            }
            if (diskPath && Array.isArray(batch.items) && batch.items.length > 0) {
                const payload = {ts: Date.now(), batch};
                if (srcMeta?.adapter === 'reddit' && this._redditCursors) {
                    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
                    const effQ = config.query.trim() || topicTerms.join(' ');
                    const rk = `${srcMeta.id}:${config.gallery_order}:${effQ}`;
                    const rc = this._redditCursors.get(rk);
                    if (rc) {
                        payload.redditCursorKey = rk;
                        payload.redditCursor = rc;
                    }
                } else if (srcMeta?.adapter === 'bluesky_feed' && this._bskyCursors) {
                    const bk = `${srcMeta.id}:${config.gallery_order}`;
                    const bc = this._bskyCursors.get(bk);
                    if (bc) {
                        payload.bskyCursorKey = bk;
                        payload.bskyCursor = bc;
                    }
                }
                const hasSens = batch.items.some(it => it.rating === Rating.ADULT || it.rating === Rating.SKETCHY);
                writeFileAsync(diskPath, JSON.stringify(payload)).then(() => {
                    if (hasSens) markCacheEntry(diskPath, Rating.ADULT);
                }).catch(() => {});
            }
        }
        return batch;
    }

    async _searchWallhaven(config, page, apiKey, cancellable) {
        const hasKey = Boolean(apiKey && apiKey.trim().length > 0);
        const adultWantedWithoutKey = Boolean(config.policy.adult && !hasKey);
        const purity = wallhavenPurity(config.policy, hasKey);

        if (!config.categories.some(Boolean))
            return {items: [], rejected: 0, hasMore: false};

        if (purity === '000') {
            return {
                items: [],
                rejected: 0,
                hasMore: false,
                notice: adultWantedWithoutKey ? 'wallhaven_key_needed' : null,
            };
        }

        const qParts = [];
        const hasUserQuery = config.query.trim().length > 0;
        if (hasUserQuery) qParts.push(config.query.trim());

        const topicTerms = selectedTopicQueryTerms(config.policy, 3);
        const sentTopicsServerSide = topicTerms.length > 0;
        if (sentTopicsServerSide) {
            // Wallhaven supports space-separated OR/AND terms; quote multi-word terms cleanly
            qParts.push(topicTerms.map(t => (t.includes(' ') ? `"${t}"` : t)).join(' '));
        }

        const incTerms = parseTerms(config.policy.include_tags);
        const excTerms = parseTerms(config.policy.exclude_tags);
        let sentTagsServerSide = false;
        if (config.policy.include_enabled && incTerms.size > 0) {
            for (const term of incTerms)
                qParts.push(config.policy.all_included ? `+"${term}"` : `"${term}"`);
            sentTagsServerSide = true;
        }
        if (config.policy.exclude_enabled && excTerms.size > 0) {
            for (const term of excTerms) qParts.push(`-"${term}"`);
            sentTagsServerSide = true;
        }

        const hasSearchTerms = qParts.length > 0;
        // When searching by query/topic on "Recommended", use Wallhaven's full-index
        // relevance ranking instead of toplist+1M (which discards >99% of matching wallpapers).
        const whSort = config.gallery_order === 'newest' ? 'date_added'
            : config.gallery_order === 'random' ? 'random'
            : (config.gallery_order === 'resolution' || config.gallery_order === 'wide') ? 'favorites'
            : hasSearchTerms ? 'relevance'
            : config.sort;

        const params = {
            purity,
            categories: config.categories.map(x => (x ? '1' : '0')).join(''),
            sorting: whSort,
            page,
        };
        if (whSort === 'toplist')
            params.topRange = config.wallhaven_top_range || '1M';
        if (config.policy.minimum_width > 0 || config.policy.minimum_height > 0)
            params.atleast = `${Math.max(1, config.policy.minimum_width)}x${Math.max(1, config.policy.minimum_height)}`;
        else if (config.gallery_order === 'resolution')
            params.atleast = '1920x1080';
        if (config.policy.orientation === 'landscape') params.ratios = 'landscape';
        else if (config.policy.orientation === 'portrait') params.ratios = 'portrait';
        else if (config.policy.orientation === 'square') params.ratios = '1x1';
        else if (config.gallery_order === 'wide') params.ratios = 'landscape';
        if (hasSearchTerms) params.q = qParts.join(' ');
        if (hasKey) params.apikey = apiKey.trim();

        const data = await this._wallhavenJson(queryUrl('https://wallhaven.cc/api/v1/search', params), cancellable);
        const entries = Array.isArray(data?.data) ? data.data : [];
        const items = [];
        let rejected = 0;
        for (const entry of entries.slice(0, 24)) {
            if (cancellable?.is_cancelled()) break;
            let item;
            try { item = parseWallhaven(entry); } catch { continue; }
            const catIdx = entry.category === 'general' ? 0 : entry.category === 'anime' ? 1 : entry.category === 'people' ? 2 : -1;
            if (catIdx < 0 || !config.categories[catIdx]) continue;
            if (hasUserQuery) item._serverMatchedQuery = true;
            if (sentTopicsServerSide) item._serverMatchedTopics = true;
            if (sentTagsServerSide) item._serverMatchedTags = true;
            if (policyAccepts(config.policy, item)) items.push(item);
            else rejected++;
        }
        const lastPage = Number(data?.meta?.last_page);
        return {
            items,
            rejected,
            hasMore: Number.isFinite(lastPage) ? page < lastPage : entries.length === 24,
            notice: adultWantedWithoutKey ? 'wallhaven_key_needed' : null,
        };
    }

    async _searchOpenverse(config, page, cancellable) {
        if (!config.policy.safe && !config.policy.adult)
            return {items: [], rejected: 0, hasMore: false};

        const topicTerms = selectedTopicQueryTerms(config.policy, 2);
        const onlySensitive = !config.policy.safe && (config.policy.adult || config.policy.sketchy);
        const userQuery = config.query.trim();
        const q = userQuery ||
            (topicTerms.length > 0 ? topicTerms.join(' ') : (onlySensitive ? 'portrait photography' : 'landscape nature'));

        const params = {
            q,
            category: 'photograph,illustration',
            mature: (config.policy.adult || config.policy.sketchy) ? 'true' : 'false',
            page_size: 20,
            page,
        };
        if (config.policy.orientation === 'landscape') params.aspect_ratio = 'wide';
        else if (config.policy.orientation === 'portrait') params.aspect_ratio = 'tall';
        else if (config.policy.orientation === 'square') params.aspect_ratio = 'square';
        else if (config.gallery_order === 'wide') params.aspect_ratio = 'wide';
        if (config.policy.formats.length > 0) params.extension = config.policy.formats.join(',');
        if (config.policy.minimum_width >= 1920 || config.policy.minimum_height >= 1080 ||
            config.gallery_order === 'resolution' || config.gallery_order === 'wide' || !userQuery)
            params.size = 'large';

        const data = await this.fetchJson(queryUrl('https://api.openverse.org/v1/images/', params), cancellable);
        const list = Array.isArray(data?.results) ? data.results : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            try {
                const item = parseOpenverse(v);
                if (userQuery) item._serverMatchedQuery = true;
                if (topicTerms.length > 0) item._serverMatchedTopics = true;
                parsed.push(item);
            } catch {}
        }
        const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
        const pageCount = Number(data?.page_count);
        return {
            items,
            rejected: parsed.length - items.length,
            hasMore: Number.isFinite(pageCount) ? page < pageCount : list.length === 20,
        };
    }

    async _searchPicsum(config, page, cancellable) {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const needle = config.query.trim().toLowerCase();
        // Picsum has no server keyword search; when user types a query, only match author
        // on page 1 so unrelated photos don't flood targeted search results.
        if (needle && page > 1) return {items: [], rejected: 0, hasMore: false};
        const actualPage = config.gallery_order === 'random'
            ? ((page - 1 + Math.floor(Math.random() * 30)) % 38) + 1
            : page;
        const data = await this.fetchJson(queryUrl('https://picsum.photos/v2/list', {
            page: actualPage,
            limit: 24,
        }), cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            try {
                const item = parsePicsum(v);
                if (needle && !item.author.toLowerCase().includes(needle)) continue;
                parsed.push(item);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {
            items,
            rejected: parsed.length - items.length,
            hasMore: !needle && list.length >= 24 && page < 38,
        };
    }

    async _searchInaturalist(config, page, cancellable) {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const topicTerms = selectedTopicQueryTerms(config.policy, 2);
        const userQuery = config.query.trim();
        const q = userQuery || (topicTerms.length > 0 ? topicTerms.join(' ') : '');
        const params = {
            photos: 'true',
            quality_grade: 'research',
            photo_licensed: 'true',
            per_page: 24,
            page: config.gallery_order === 'random'
                ? ((page - 1 + Math.floor(Math.random() * 20)) % 30) + 1
                : page,
            order_by: config.gallery_order === 'newest' ? 'created_at' : 'votes',
            fields: '(id:!t,created_at:!t,observed_on:!t,place_guess:!t,species_guess:!t,user:(name:!t,login:!t),taxon:(name:!t,preferred_common_name:!t,iconic_taxon_name:!t),photos:(url:!t,license_code:!t,attribution:!t,original_dimensions:(width:!t,height:!t)))',
        };
        if (q) params.q = q;
        const data = await this.fetchJson(queryUrl('https://api.inaturalist.org/v2/observations', params), cancellable);
        const list = Array.isArray(data?.results) ? data.results : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            for (const item of parseInaturalistItems(v)) {
                if (userQuery) item._serverMatchedQuery = true;
                if (topicTerms.length > 0) item._serverMatchedTopics = true;
                parsed.push(item);
                if (parsed.length >= 48) break;
            }
            if (parsed.length >= 48) break;
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const total = Number(data?.total_results);
        return {
            items,
            rejected: parsed.length - items.length,
            hasMore: Number.isFinite(total) ? page * 24 < Math.min(total, 1000) : list.length >= 24,
        };
    }

    async _searchKonachan(config, page, cancellable) {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const tagParts = buildBooruTags('Konachan', config);
        const data = await this.fetchJson(queryUrl('https://konachan.net/post.json', {
            limit: 24,
            tags: tagParts.join(' '),
            page,
        }), cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            try {
                const item = parseKonachan(v);
                if (config.query.trim()) item._serverMatchedQuery = true;
                parsed.push(item);
            } catch {}
        }
        const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
    }

    async _searchSafebooru(config, page, cancellable) {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const tagParts = buildBooruTags('Safebooru', config);
        const pid = config.gallery_order === 'random'
            ? ((page - 1 + Math.floor(Math.random() * 25)) % 40)
            : (page - 1);
        const data = await this.fetchJson(queryUrl('https://safebooru.org/index.php', {
            page: 'dapi',
            s: 'post',
            q: 'index',
            json: 1,
            limit: 24,
            pid,
            tags: tagParts.join(' '),
        }), cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            try {
                const item = parseSafebooru(v);
                if (config.query.trim()) item._serverMatchedQuery = true;
                parsed.push(item);
            } catch {}
        }
        const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
    }

    async _searchCivitai(config, page, cancellable) {
        if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
            return {items: [], rejected: 0, hasMore: false};
        const adultOnly = !config.policy.safe && !config.policy.sketchy && config.policy.adult;
        const params = {
            limit: adultOnly ? 60 : 24,
            page,
            sort: config.gallery_order === 'newest' ? 'Newest' : 'Most Reactions',
        };
        if (config.policy.safe && !config.policy.sketchy && !config.policy.adult)
            params.nsfw = 'None';
        else if (!config.policy.safe && config.policy.sketchy && !config.policy.adult)
            params.nsfw = 'Soft';
        else if (adultOnly)
            params.nsfw = 'X';
        else if (!config.policy.safe && (config.policy.sketchy || config.policy.adult))
            params.nsfw = 'true';

        const data = await this.fetchJson(queryUrl('https://civitai.com/api/v1/images', params), cancellable);
        const list = Array.isArray(data?.items) ? data.items : [];
        const needleTokens = config.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const parsed = [];
        for (const v of list) {
            try {
                const item = parseCivitai(v);
                if (needleTokens.length > 0) {
                    const hay = `${item.title} ${(item.tags || []).join(' ')} ${item.author}`.toLowerCase();
                    if (!needleTokens.every(tok => hay.includes(tok))) continue;
                }
                parsed.push(item);
            } catch {}
        }
        const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w)).slice(0, 24);
        const nextPage = data?.metadata?.nextPage;
        return {
            items,
            rejected: Math.max(0, parsed.length - items.length),
            hasMore: Boolean(nextPage) || list.length >= 24,
        };
    }

    async _searchBooru(provider, config, page, cancellable) {
        if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
            return {items: [], rejected: 0, hasMore: false};
        const dan = provider === 'AIBooru';
        const host = dan ? 'https://aibooru.online/posts.json' : 'https://yande.re/post.json';
        const tagParts = buildBooruTags(provider, config);
        // AIBooru frequently includes pending/deleted posts in raw slices; fetch 48 so ~24 clean items remain
        const data = await this.fetchJson(queryUrl(host, {limit: dan ? 48 : 24, tags: tagParts.join(' '), page}), cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const v of list) {
            try {
                parsed.push(parseBooru(provider, v));
                if (parsed.length >= 24) break;
            } catch {}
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
        const topicTerms = selectedTopicQueryTerms(config.policy, 1);
        const params = {limit: 24, offset: (page - 1) * 24, rating: ratings.join(',')};
        const q = config.query.trim() || (topicTerms[0] || '');
        if (q) params.tags = q;
        const data = await this.fetchJson(queryUrl('https://api.nekosapi.com/v4/images', params), cancellable);
        const list = Array.isArray(data?.items) ? data.items : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            if (!v || v.id === undefined || v.id === null || v.id === '') continue;
            const w = blankItem('NekosAPI', `nekos:${v.id}`);
            w.image = String(v.url ?? '');
            const sample = String(v.sample_url ?? '');
            const thumb = String(v.thumbnail_url ?? '');
            w.thumbnail = isImageUrl(thumb) ? thumb : isImageUrl(sample) ? sample : w.image;
            w.preview_url = isImageUrl(sample) ? sample : w.image;
            const r = String(v.rating ?? '');
            w.rating = r === 'safe' ? Rating.SAFE : (r === 'suggestive' || r === 'borderline') ? Rating.SKETCHY : r === 'explicit' ? Rating.ADULT : Rating.UNKNOWN;
            w.tags = Array.isArray(v.tags) ? v.tags.map(String) : [];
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
        const topicTerms = selectedTopicQueryTerms(config.policy, 2);
        const userQuery = config.query.trim();
        const spacePool = ['nebula', 'galaxy', 'earth from space', 'aurora', 'jupiter', 'saturn', 'milky way'];
        const defaultTerm = config.gallery_order === 'random'
            ? spacePool[Math.floor(Math.random() * spacePool.length)]
            : 'nebula';
        const q = userQuery || (topicTerms.length > 0 ? topicTerms.join(' ') : defaultTerm);
        const data = await this.fetchJson(queryUrl('https://images-api.nasa.gov/search', {
            q,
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
            w.tags = Array.isArray(d.keywords) ? d.keywords.map(String) : [];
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
            if (userQuery) w._serverMatchedQuery = true;
            if (topicTerms.length > 0) w._serverMatchedTopics = true;
            if (isImageUrl(w.image) && isImageUrl(w.thumbnail)) parsed.push(w);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const hasMore = Array.isArray(data?.collection?.links) && data.collection.links.some(l => l.rel === 'next');
        return {items, rejected: parsed.length - items.length, hasMore};
    }

    async _searchBing(config, page, cancellable, mkt = 'en-US', providerId = 'Bing') {
        if (page > 2 || !config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const u = `https://www.bing.com/HPImageArchive.aspx?format=js&idx=${(page - 1) * 4}&n=4&mkt=${encodeURIComponent(mkt)}&uhd=1`;
        const data = await this.fetchJson(u, cancellable);
        const list = Array.isArray(data?.images) ? data.images : [];
        const needle = config.query.trim().toLowerCase();
        const parsed = [];
        for (const v of list.slice(0, 4)) {
            if (v.wp !== true) continue;
            const base = String(v.urlbase ?? '');
            if (!base.startsWith('/th?id=OHR.')) continue;
            const w = blankItem(providerId, `bing:${mkt}:${String(v.hsh ?? '')}`);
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
        const topicTerms = selectedTopicQueryTerms(config.policy, 2);
        const onlySensitive = !config.policy.safe && (config.policy.adult || config.policy.sketchy);
        const userQuery = config.query.trim();
        const term = userQuery ||
            (topicTerms.length > 0 ? topicTerms.join(' ') : (onlySensitive ? 'artistic portrait photography' : 'landscape'));
        const params = {
            action: 'query',
            format: 'json',
            generator: 'search',
            gsrsearch: `${term} filetype:bitmap filewidth:>1280`,
            gsrnamespace: 6,
            gsrlimit: 24,
            gsroffset: (page - 1) * 24,
            prop: 'imageinfo',
            iiprop: 'url|size|timestamp|extmetadata',
            iiurlwidth: 640,
        };
        if (config.gallery_order === 'newest')
            params.gsrsort = 'create_timestamp_desc';
        const data = await this.fetchJson(queryUrl('https://commons.wikimedia.org/w/api.php', params), cancellable);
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
            if (userQuery) w._serverMatchedQuery = true;
            if (topicTerms.length > 0) w._serverMatchedTopics = true;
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
        const topicTerms = selectedTopicQueryTerms(config.policy, 2);
        const q = config.query.trim() || (topicTerms.length > 0 ? topicTerms.join(' ') : 'landscape');
        const data = await this.fetchJson(queryUrl('https://openaccess-api.clevelandart.org/api/artworks/', {
            has_image: 1,
            cc0: 1,
            search: q,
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
            if (config.query.trim()) w._serverMatchedQuery = true;
            if (topicTerms.length > 0) w._serverMatchedTopics = true;
            if (isImageUrl(w.image) && isImageUrl(w.thumbnail)) parsed.push(w);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const total = Number(data?.info?.total);
        return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(total) ? page * 12 < total : rows.length === 12};
    }

    async _searchMet(config, page, cancellable) {
        if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
        const topicTerms = selectedTopicQueryTerms(config.policy, 2);
        const q = config.query.trim() || (topicTerms.length > 0 ? topicTerms.join(' ') : 'landscape');
        const data = await this.fetchJson(queryUrl('https://collectionapi.metmuseum.org/public/collection/v1.1/search', {
            hasImages: 'true',
            isPublicDomain: 'true',
            q,
            limit: 8,
            offset: (page - 1) * 8,
        }), cancellable);
        const ids = Array.isArray(data?.objectIDs) ? data.objectIDs.slice(0, 8) : [];
        const perObj = new Array(ids.length).fill(null);
        let objCursor = 0;
        const fetchObjWorker = async () => {
            while (!cancellable?.is_cancelled()) {
                const idx = objCursor++;
                if (idx >= ids.length) break;
                const id = ids[idx];
                try {
                    const v = await this.fetchJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, cancellable);
                    if (v?.isPublicDomain !== true) continue;
                    const primary = String(v.primaryImage ?? '');
                    const primaryThumb = String(v.primaryImageSmall ?? '');
                    const extras = Array.isArray(v.additionalImages)
                        ? v.additionalImages.map(String).filter(u => isImageUrl(u) && u !== primary).slice(0, 3)
                        : [];
                    const imgList = [];
                    if (isImageUrl(primary) && isImageUrl(primaryThumb))
                        imgList.push({image: primary, thumb: primaryThumb});
                    for (const u of extras)
                        imgList.push({image: u, thumb: u});
                    const baseTitle = String(v.title ?? 'The Met');
                    const author = String(v.artistDisplayName ?? '');
                    const landing = String(v.objectURL ?? '');
                    const createdAt = parseDate(v.metadataDate);
                    const tags = [
                        ...(Array.isArray(v.tags) ? v.tags.map(t => String(t.term ?? '')) : []),
                        String(v.classification ?? ''),
                        String(v.medium ?? ''),
                    ].filter(Boolean);
                    const totalImgs = imgList.length;
                    const batchOut = [];
                    for (let i = 0; i < totalImgs; i++) {
                        const w = blankItem('The Met', i === 0 ? `met:${id}` : `met:${id}#${i + 1}`);
                        w.title = totalImgs > 1 ? `${baseTitle} (${i + 1}/${totalImgs})` : baseTitle;
                        w.image = imgList[i].image;
                        w.thumbnail = imgList[i].thumb;
                        w.preview_url = w.image;
                        w.author = author;
                        w.landing = landing;
                        w.license = 'CC0 · The Metropolitan Museum of Art';
                        w.created_at = createdAt;
                        w.tags = tags;
                        if (topicTerms.length > 0) w._serverMatchedTopics = true;
                        batchOut.push(w);
                    }
                    perObj[idx] = batchOut;
                } catch {}
            }
        };
        await Promise.all(Array.from({length: Math.min(4, ids.length)}, () => fetchObjWorker()));
        const parsed = [];
        for (const chunk of perObj) {
            if (Array.isArray(chunk)) parsed.push(...chunk);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const total = Number(data?.total);
        return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(total) && page * 8 < total};
    }

    async _searchVam(config, page, cancellable) {
        if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
        const topicTerms = selectedTopicQueryTerms(config.policy, 2);
        const q = config.query.trim() || (topicTerms.length > 0 ? topicTerms.join(' ') : 'landscape');
        const data = await this.fetchJson(queryUrl('https://api.vam.ac.uk/v2/objects/search', {
            q,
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
            if (topicTerms.length > 0) w._serverMatchedTopics = true;
            parsed.push(w);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        const pages = Number(data?.info?.pages);
        return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(pages) && page < pages};
    }

    async _ensureLocalDimIndex(cancellable) {
        if (this._localDimIndex) return this._localDimIndex;
        if (!this._localDimLoadPromise) {
            this._localDimLoadPromise = loadLocalIndexAsync(cancellable)
                .then(entries => {
                    this._localDimIndex = entries || {};
                    return this._localDimIndex;
                })
                .catch(() => {
                    this._localDimIndex = {};
                    return this._localDimIndex;
                });
        }
        return this._localDimLoadPromise;
    }

    async _scanDirFilesAsync(root, cancellable) {
        const now = Date.now();
        const hit = this._dirScanCache.get(root);
        if (hit && now - hit.scannedAt < LOCAL_SCAN_TTL_MS)
            return hit.files;
        const files = [];
        const queue = [{dirPath: root, relPrefix: '', depth: 0}];

        while (queue.length > 0 && files.length < LOCAL_MAX_FILES) {
            if (cancellable?.is_cancelled()) throw new Error('İptal edildi');
            const {dirPath, relPrefix, depth} = queue.shift();
            const gdir = Gio.File.new_for_path(dirPath);
            let en;
            try {
                en = await new Promise((resolve, reject) => {
                    gdir.enumerate_children_async(
                        'standard::name,standard::type,standard::size,time::modified',
                        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
                        GLib.PRIORITY_LOW,
                        cancellable,
                        (_src, res) => {
                            try { resolve(gdir.enumerate_children_finish(res)); } catch (e) { reject(e); }
                        }
                    );
                });
            } catch (e) {
                if (cancellable?.is_cancelled()) throw e;
                continue;
            }
            try {
                while (files.length < LOCAL_MAX_FILES) {
                    if (cancellable?.is_cancelled()) throw new Error('İptal edildi');
                    const infos = await new Promise((resolve, reject) => {
                        en.next_files_async(64, GLib.PRIORITY_LOW, cancellable, (_src, res) => {
                            try { resolve(en.next_files_finish(res)); } catch (e) { reject(e); }
                        });
                    });
                    if (!infos || infos.length === 0) break;
                    for (const info of infos) {
                        const name = info.get_name();
                        if (!name || name.startsWith('.')) continue;
                        const ftype = info.get_file_type();
                        const fullPath = GLib.build_filenamev([dirPath, name]);
                        const relPath = relPrefix ? `${relPrefix}/${name}` : name;
                        if (ftype === Gio.FileType.DIRECTORY) {
                            if (depth < LOCAL_MAX_DEPTH)
                                queue.push({dirPath: fullPath, relPrefix: relPath, depth: depth + 1});
                            continue;
                        }
                        if (ftype !== Gio.FileType.REGULAR) continue;
                        const dot = name.lastIndexOf('.');
                        if (dot < 0) continue;
                        const ext = name.slice(dot + 1).toLowerCase();
                        if (!LOCAL_IMAGE_EXTS.has(ext)) continue;
                        files.push({
                            name,
                            relPath,
                            folder: relPrefix,
                            path: fullPath,
                            ext: ext === 'jpeg' ? 'jpg' : ext,
                            mtime: info.get_modification_date_time()?.to_unix() ?? 0,
                            size: info.get_size(),
                        });
                        if (files.length >= LOCAL_MAX_FILES) break;
                    }
                    await yieldIdleAsync(cancellable);
                }
            } finally {
                try { en.close_async(GLib.PRIORITY_LOW, null, () => {}); } catch {}
            }
        }

        this._dirScanCache.set(root, {scannedAt: Date.now(), files});
        this._localScanCache = {root, scannedAt: Date.now(), files};
        return files;
    }

    async _scanLocalDirAsync(root, cancellable) {
        return this._scanDirFilesAsync(root, cancellable);
    }

    async _searchLocal(config, page, cancellable) {
        const root = config.local_directory;
        if (!root || !GLib.file_test(root, GLib.FileTest.IS_DIR))
            throw new Error('Önce yerel resim klasörünü seç');

        const [allFiles, dimIndex] = await Promise.all([
            this._scanLocalDirAsync(root, cancellable),
            this._ensureLocalDimIndex(cancellable),
        ]);

        const queryCtx = expandQueryContext(config.query);
        const fmtList = Array.isArray(config.policy.formats) ? config.policy.formats : [];
        let filtered = allFiles.filter(f => {
            if (fmtList.length > 0 && !fmtList.includes(f.ext)) return false;
            if (queryCtx && queryCtx.tokens.length > 0) {
                const cached = dimIndex[f.path];
                const meta = enrichWallpaper({
                    id: `local_probe:${f.path}`,
                    provider: 'Yerel',
                    title: f.relPath,
                    author: f.folder || '',
                    image: f.path,
                    local: true,
                    width: cached?.w || 0,
                    height: cached?.h || 0,
                }, cached?.dhash64 ? {dhash64: cached.dhash64, mood: cached.mood, colorTag: cached.colorTag} : null);
                const hitRaw = meta.titleFold.includes(queryCtx.raw) ||
                    queryCtx.tokens.some(t => meta.tokens.has(t) || meta.titleFold.includes(t));
                const hitExp = queryCtx.expandedTokens.some(t => meta.tokens.has(t));
                if (!hitRaw && !hitExp) return false;
            }
            return true;
        });

        // Sort BEFORE slicing so page 1 actually shows newest / highest-res / widest / shuffled files!
        const order = config.gallery_order || 'source';
        const getDim = f => {
            const c = dimIndex[f.path];
            if (c && c.mtime === f.mtime && c.size === f.size) return c;
            return null;
        };
        if (order === 'newest') {
            filtered = filtered.slice().sort((a, b) => (b.mtime - a.mtime) || a.relPath.localeCompare(b.relPath));
        } else if (order === 'resolution') {
            filtered = filtered.slice().sort((a, b) => {
                const da = getDim(a);
                const db = getDim(b);
                const pa = da ? da.w * da.h : 0;
                const pb = db ? db.w * db.h : 0;
                if (pa === pb) return a.relPath.localeCompare(b.relPath);
                if (pa === 0) return 1;
                if (pb === 0) return -1;
                return pb - pa;
            });
        } else if (order === 'wide') {
            filtered = filtered.slice().sort((a, b) => {
                const da = getDim(a);
                const db = getDim(b);
                const ra = da && da.h > 0 ? da.w / da.h : 0;
                const rb = db && db.h > 0 ? db.w / db.h : 0;
                if (ra === rb) return a.relPath.localeCompare(b.relPath);
                if (ra === 0) return 1;
                if (rb === 0) return -1;
                return rb - ra;
            });
        } else if (order === 'random') {
            const rSeed = Number(config._randomSeed) || 73;
            filtered = filtered.slice().sort((a, b) => deterministicHash(a.path, rSeed) - deterministicHash(b.path, rSeed));
        } else {
            filtered = filtered.slice().sort((a, b) => a.relPath.localeCompare(b.relPath));
        }

        const pageSize = 24;
        const start = Math.max(0, page - 1) * pageSize;
        const slice = filtered.slice(start, start + pageSize);
        const items = [];
        let rejected = 0;
        let dimIndexDirty = false;
        let headerReads = 0;

        for (const f of slice) {
            if (cancellable?.is_cancelled()) break;
            let width = 0;
            let height = 0;
            let dhash64 = '';
            let mood = '';
            let colorTag = '';
            const cached = getDim(f);
            if (cached) {
                width = cached.w;
                height = cached.h;
                dhash64 = cached.dhash64 || '';
                mood = cached.mood || '';
                colorTag = cached.colorTag || '';
            } else {
                // Header-only read, yielding every 4 files so GTK frame clock stays 60fps
                if (headerReads > 0 && headerReads % 4 === 0)
                    await yieldIdleAsync(cancellable);
                headerReads++;
                try {
                    const [, w, h] = GdkPixbuf.Pixbuf.get_file_info(f.path);
                    width = w || 0;
                    height = h || 0;
                } catch {}
                dimIndex[f.path] = {mtime: f.mtime, size: f.size, w: width, h: height};
                dimIndexDirty = true;
            }

            const uri = Gio.File.new_for_path(f.path).get_uri();
            const item = {
                id: `local:${sha256Hex(uri)}`,
                provider: 'Yerel',
                title: f.folder ? `${f.folder}/${f.name}` : f.name,
                thumbnail: uri,
                preview_url: uri,
                image: uri,
                landing: uri,
                rating: Rating.UNKNOWN,
                tags: null,
                width,
                height,
                bytes: f.size,
                author: f.folder || '',
                license: 'Kişisel dosya',
                local: true,
                created_at: f.mtime,
                _dhash64: dhash64,
            };
            enrichWallpaper(item, dhash64 ? {dhash64, mood, colorTag, aspectRatio: width > 0 && height > 0 ? width / height : 0} : null);
            this.localInventory.upsert({
                path: f.path,
                uri,
                name: f.name,
                relPath: f.relPath,
                folder: f.folder,
                ext: f.ext,
                mtime: f.mtime,
                size: f.size,
                width,
                height,
                dhash64,
                mood,
                colorTag,
                sourceKind: 'local',
            });
            if (policyAccepts(config.policy, item)) items.push(item);
            else rejected++;
        }

        if (dimIndexDirty) {
            // Keep persisted index bounded
            const keys = Object.keys(dimIndex);
            if (keys.length > LOCAL_MAX_FILES) {
                for (const k of keys.slice(0, keys.length - LOCAL_MAX_FILES))
                    delete dimIndex[k];
            }
            scheduleSaveLocalIndex(dimIndex);
        }

        return {items, rejected, hasMore: filtered.length > start + pageSize};
    }
}
