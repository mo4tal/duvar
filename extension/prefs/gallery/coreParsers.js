import GLib from 'gi://GLib';
import {selectedTopicQueryTerms} from './catalog.js';
import {parseDimension, Rating} from './model.js';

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

export function isPlaceholderResponseHeaders(url, finalUri, contentType, contentLength) {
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

export function urlHost(raw) {
    try {
        return (GLib.Uri.parse(raw, GLib.UriFlags.NONE).get_host() || '').toLowerCase();
    } catch {
        return '';
    }
}

export function isImageUrl(raw) {
    try {
        validateHttpsUrl(raw);
    } catch {
        return false;
    }
    const clean = raw.split('?')[0].split('#')[0].toLowerCase();
    return clean.endsWith('.jpg') || clean.endsWith('.jpeg') ||
        clean.endsWith('.png') || clean.endsWith('.webp');
}

export function stripHtml(raw) {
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

export function parseYyyymmdd(s) {
    if (!/^\d{8}$/.test(s)) return 0;
    return parseDate(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00Z`);
}

export function queryUrl(base, params) {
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

export function protectItem(item) {
    if (hasBlockedText(item.title)) return false;
    if (Array.isArray(item.tags) && item.tags.some(t => BLOCKED_TAGS.has(String(t).toLowerCase())))
        return false;
    if (item.rating === Rating.SAFE) return true;
    return Array.isArray(item.tags);
}

export function blankItem(provider, id) {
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

export function parseWallhaven(v, providerLabel = 'Wallhaven') {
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
        provider: providerLabel || 'Wallhaven',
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
    if (v?.url) {
        try {
            landing = validateHttpsUrl(String(v.url));
        } catch {
            landing = `https://picsum.photos/id/${id}/info`;
        }
    }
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
        else if (config.gallery_order === 'source' || config.gallery_order === 'resolution' 
            | config.gallery_order === 'wide') tagParts.push('order:score');
    }

    if (dan && tagParts.length > 2) tagParts.length = 2;
    return tagParts;
}

