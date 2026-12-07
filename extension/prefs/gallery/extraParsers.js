import GLib from 'gi://GLib';
import {parseDimension, Rating} from './model.js';
import {sha256Hex} from './store.js';

export const IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

const BLOCKED_TAGS = new Set([
    'loli', 'lolicon', 'shota', 'shotacon', 'child', 'underage',
    'minor', 'toddler', 'baby', 'cub', 'bestiality', 'zoophilia',
    'preteen', 'young girl', 'young boy', 'foalcon', 'filly',
]);

function hasBlockedText(text) {
    if (!text) return false;
    const low = String(text).toLowerCase();
    for (const bad of BLOCKED_TAGS) {
        if (new RegExp(`\\b${bad.replace(/\s+/g, '\\s+')}\\b`, 'i').test(low))
            return true;
    }
    return false;
}

export function protectExtraItem(item) {
    if (hasBlockedText(item.title)) return false;
    if (Array.isArray(item.tags)) {
        for (const raw of item.tags) {
            const clean = String(raw ?? '').toLowerCase().replace(/_/g, ' ').trim();
            if (BLOCKED_TAGS.has(clean) || hasBlockedText(clean))
                return false;
        }
    }
    if (item.rating === Rating.SAFE) return true;
    return Array.isArray(item.tags);
}

export function validateHttps(raw) {
    if (typeof raw !== 'string' || !raw.startsWith('https://'))
        throw new Error('Yalnızca HTTPS görsel adresleri destekleniyor');
    const parsed = GLib.Uri.parse(raw, GLib.UriFlags.NONE);
    if (parsed.get_scheme() !== 'https' || parsed.get_userinfo())
        throw new Error('Geçersiz HTTPS URL');
    const host = (parsed.get_host() || '').toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') ||
        /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':'))
        throw new Error('Yerel ağ adresi engellendi');
    return raw;
}

export function isImageHttps(raw) {
    try {
        validateHttps(raw);
    } catch {
        return false;
    }
    const clean = raw.split('?')[0].split('#')[0].toLowerCase();
    return IMAGE_EXT_RE.test(clean);
}

export function stripHtml(raw) {
    return String(raw ?? '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function parseDateSec(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0)
        return Math.trunc(raw > 1e12 ? raw / 1000 : raw);
    const s = String(raw ?? '').trim();
    if (!s) return 0;
    const ms = Date.parse(s);
    if (Number.isFinite(ms) && ms > 0) return Math.floor(ms / 1000);
    const iso = s.includes('T') ? s : s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
    const ms2 = Date.parse(iso);
    return Number.isFinite(ms2) && ms2 > 0 ? Math.floor(ms2 / 1000) : 0;
}

export function queryUrl(base, params) {
    const parts = [];
    for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '')
            parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
    return parts.length > 0 ? `${base}?${parts.join('&')}` : base;
}

export function makeItem(provider, id, fields = {}) {
    return {
        id,
        provider,
        title: provider,
        thumbnail: '',
        preview_url: '',
        image: '',
        landing: '',
        rating: Rating.SAFE,
        tags: [],
        width: 0,
        height: 0,
        author: '',
        license: 'Kaynak görselin haklarını kontrol et',
        local: false,
        created_at: 0,
        ...fields,
    };
}

export function tokensMatch(needle, text) {
    if (!needle) return true;
    const low = String(text ?? '').toLowerCase();
    return needle.split(/\s+/).filter(Boolean).every(tok => low.includes(tok));
}

export function detHash(str, seed = 1) {
    let h = (seed ^ 0x811c9dc5) >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}

export function decodeXmlEntities(s) {
    return String(s ?? '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}

export function xmlAttr(tag, attr) {
    const m = tag.match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
    return m ? decodeXmlEntities(m[1]) : '';
}

export function xmlTagText(xml, tagName) {
    const m = xml.match(new RegExp(`<${tagName}[^>]*>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))</${tagName}>`, 'i'));
    return m ? decodeXmlEntities((m[1] ?? m[2] ?? '').trim()) : '';
}

// EXPORTED PARSERS (Unit-testable without network)

export function parseGithubTreeItem(src, entry) {
    const rel = String(entry?.path ?? '').trim();
    if (!rel || !IMAGE_EXT_RE.test(rel)) throw new Error('Görsel değil');
    const size = Number(entry?.size) || 0;
    if (size > 0 && size < 40_000) throw new Error('Küçük simge atlandı');
    const {repo, branch} = src.params;
    const encodedPath = rel.split('/').map(seg => encodeURIComponent(seg)).join('/');
    const rawUrl = `https://raw.githubusercontent.com/${repo}/${branch}/${encodedPath}`;
    validateHttps(rawUrl);
    const fileName = rel.split('/').pop() || rel;
    const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const titleBase = fileName.replace(IMAGE_EXT_RE, '').replace(/[-_]+/g, ' ').trim();
    const tags = [
        ...folder.split('/').flatMap(p => p.split(/[-_\s]+/)),
        ...titleBase.split(/\s+/),
        repo.split('/')[1] || '',
    ].map(s => s.toLowerCase()).filter(s => s.length >= 2 && s.length <= 32);
    return makeItem(src.id, `gh:${src.key}:${sha256Hex(rel).slice(0, 12)}`, {
        title: folder ? `${titleBase} · ${folder}` : (titleBase || fileName),
        thumbnail: rawUrl,
        preview_url: rawUrl,
        image: rawUrl,
        landing: `https://github.com/${repo}/blob/${branch}/${encodedPath}`,
        rating: Rating.SAFE,
        tags: [...new Set(tags)].slice(0, 24),
        author: repo.split('/')[0],
        license: `GitHub · ${repo}`,
    });
}

export function parseWinSpotlightEntry(rawItem) {
    const outer = typeof rawItem?.item === 'string' ? JSON.parse(rawItem.item) : rawItem;
    const ad = outer?.ad;
    const land = String(ad?.landscapeImage?.asset ?? '');
    if (!land) throw new Error('Spotlight görseli eksik');
    validateHttps(land);
    const title = String(ad?.title ?? ad?.entityId ?? 'Windows Spotlight').trim();
    const hover = String(ad?.iconHoverText ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const location = hover[0] || '';
    const credit = hover.find(l => l.includes('©')) || '';
    const dimMatch = land.match(/_(\d{3,4})x(\d{3,4})\./i);
    const w = dimMatch ? parseDimension(dimMatch[1]) : 3840;
    const h = dimMatch ? parseDimension(dimMatch[2]) : 2160;
    return makeItem('WinSpotlight', `spot:${sha256Hex(land).slice(0, 16)}`, {
        title: location && location !== title ? `${title} · ${location}` : title,
        thumbnail: land,
        preview_url: land,
        image: land,
        landing: String(ad?.ctaUri ?? '').startsWith('https://') ? ad.ctaUri : 'https://spotlight.it-notes.ru/',
        rating: Rating.SAFE,
        tags: ['spotlight', 'desktop', 'landscape', ...location.toLowerCase().split(/[,\s]+/).filter(s => s.length >= 3)].slice(0, 16),
        width: w,
        height: h,
        author: credit.replace(/^©\s*/, ''),
        license: 'Microsoft Windows Spotlight',
        created_at: Math.floor(Date.now() / 1000),
    });
}

export function parsePeapixItem(src, v) {
    const image = String(v?.fullUrl ?? v?.imageUrl ?? '');
    const thumb = String(v?.thumbUrl ?? image);
    validateHttps(image);
    validateHttps(thumb);
    const title = String(v?.title ?? src.label).trim();
    const pageUrl = String(v?.pageUrl ?? '');
    return makeItem(src.id, `peapix:${sha256Hex(image).slice(0, 16)}`, {
        title,
        thumbnail: thumb,
        preview_url: image,
        image,
        landing: pageUrl.startsWith('https://') ? pageUrl : 'https://peapix.com/',
        rating: Rating.SAFE,
        tags: ['daily', 'desktop', 'landscape'],
        width: 1920,
        height: 1080,
        author: String(v?.copyright ?? '').replace(/^©\s*/, ''),
        license: String(v?.copyright ?? 'Peapix'),
        created_at: parseDateSec(v?.date) || Math.floor(Date.now() / 1000),
    });
}

export function parseArtStationItem(src, v) {
    if (v?.hide_as_adult === true) throw new Error('Yetişkin işaretli');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const small = String(v?.small_square_cover_url ?? v?.smaller_square_cover_url ?? '');
    if (!small) throw new Error('Kapak görseli eksik');
    // ArtStation cover URLs with a 14-digit timestamp segment (e.g. /20261201090347/small_square/)
    // return HTTP 403 at /<ts>/large/ unless the timestamp prefix is stripped before /large/.
    const large = small.replace(/\/(?:\d{14}\/)?small(?:er)?_square\//, '/large/');
    const medium = small.replace(/\/(?:\d{14}\/)?small(?:er)?_square\//, '/medium/');
    validateHttps(large);
    validateHttps(small);
    return makeItem(src.id, `artstation:${id}`, {
        title: String(v?.title ?? `ArtStation · ${id}`).trim(),
        thumbnail: small,
        preview_url: medium.startsWith('https://') ? medium : large,
        image: large,
        landing: String(v?.url ?? `https://www.artstation.com/artwork/${v?.hash_id ?? ''}`),
        rating: Rating.SAFE,
        tags: ['digital art', 'concept art', 'artstation'],
        author: String(v?.user?.full_name ?? v?.user?.username ?? ''),
        license: 'ArtStation · sanatçı telif hakkı',
        created_at: parseDateSec(v?.published_at || v?.created_at),
    });
}

export function parseDeviantArtRss(src, xmlText) {
    const out = [];
    const blocks = xmlText.match(/<item>[\s\S]*?<\/item>/gi) || [];
    for (const blk of blocks.slice(0, 32)) {
        const ratingRaw = xmlTagText(blk, 'media:rating').toLowerCase();
        if (ratingRaw === 'adult') continue;
        const contentTag = blk.match(/<media:content\b[^>]*>/i)?.[0] || '';
        const thumbTag = blk.match(/<media:thumbnail\b[^>]*>/i)?.[0] || '';
        const image = xmlAttr(contentTag, 'url');
        const thumb = xmlAttr(thumbTag, 'url') || image;
        if (!image || !thumb) continue;
        try {
            validateHttps(image);
            validateHttps(thumb);
        } catch { continue; }
        const title = stripHtml(xmlTagText(blk, 'media:title') || xmlTagText(blk, 'title') || src.label);
        const link = xmlTagText(blk, 'link');
        const pub = parseDateSec(xmlTagText(blk, 'pubDate'));
        const kw = xmlTagText(blk, 'media:keywords').split(',').map(s => s.trim()).filter(Boolean);
        const author = stripHtml(blk.match(/<media:credit[^>]*role=["']author["'][^>]*>([^<]+)<\/media:credit>/i)?.[1] || '');
        out.push(makeItem(src.id, `da:${sha256Hex(link || image).slice(0, 14)}`, {
            title: title || src.label,
            thumbnail: thumb,
            preview_url: image,
            image,
            landing: link.startsWith('https://') ? link : '',
            rating: Rating.SAFE,
            tags: kw.slice(0, 24),
            width: parseDimension(xmlAttr(contentTag, 'width')),
            height: parseDimension(xmlAttr(contentTag, 'height')),
            author: author.startsWith('http') ? '' : author,
            license: 'DeviantArt · sanatçı telif hakkı',
            created_at: pub,
        }));
    }
    return out;
}

export function parseSpaceRss(src, xmlText) {
    const out = [];
    const blocks = xmlText.match(/<item>[\s\S]*?<\/item>/gi) || [];
    for (const blk of blocks.slice(0, 30)) {
        const title = stripHtml(xmlTagText(blk, 'title'));
        const link = xmlTagText(blk, 'link');
        const desc = xmlTagText(blk, 'description');
        const pub = parseDateSec(xmlTagText(blk, 'pubDate'));
        const imgMatch = desc.match(/src=["'](https:\/\/[^"']+\.(?:jpg|jpeg|png))["']/i) ||
            blk.match(/url=["'](https:\/\/[^"']+\.(?:jpg|jpeg|png))["']/i);
        if (!imgMatch) continue;
        const thumb = imgMatch[1];
        const large = thumb
            .replace('/archives/images/news/', '/archives/images/large/')
            .replace('/archives/images/thumb300y/', '/archives/images/large/')
            .replace('/images/thumb300y/', '/images/large/')
            .replace('/images/news/', '/images/large/');
        try {
            validateHttps(large);
            validateHttps(thumb);
        } catch { continue; }
        out.push(makeItem(src.id, `space:${src.key}:${sha256Hex(link || large).slice(0, 12)}`, {
            title: title || src.label,
            thumbnail: thumb,
            preview_url: large,
            image: large,
            landing: link.startsWith('https://') ? link : '',
            rating: Rating.SAFE,
            tags: ['space', 'astronomy', 'nebula', 'cosmos', src.id.toLowerCase()],
            author: src.label,
            license: 'CC BY 4.0 · ESA / ESO',
            created_at: pub,
        }));
    }
    return out;
}

export function parseLemmyPost(src, entry) {
    const post = entry?.post;
    if (!post || post.removed || post.deleted) throw new Error('Silinmiş gönderi');
    const url = String(post.url ?? '');
    if (!isImageHttps(url)) throw new Error('Doğrudan görsel değil');
    const thumb = isImageHttps(post.thumbnail_url) ? post.thumbnail_url : url;
    const isNsfw = Boolean(post.nsfw);
    const title = String(post.name ?? src.label).trim();
    const dimMatch = title.match(/\[?\s*(\d{3,5})\s*[x×]\s*(\d{3,5})\s*\]?/i);
    return makeItem(src.id, `lemmy:${src.key}:${post.id}`, {
        title,
        thumbnail: thumb,
        preview_url: url,
        image: url,
        landing: String(post.ap_id ?? `https://${src.params.host}/post/${post.id}`),
        rating: isNsfw ? Rating.ADULT : Rating.SAFE,
        tags: [src.params.community, 'community', ...(isNsfw ? ['nsfw'] : ['wallpaper'])],
        width: dimMatch ? parseDimension(dimMatch[1]) : 0,
        height: dimMatch ? parseDimension(dimMatch[2]) : 0,
        author: String(entry?.creator?.name ?? ''),
        license: `Lemmy · ${src.params.host}`,
        created_at: parseDateSec(post.published),
    });
}

export const MAX_MULTI_IMAGES_PER_POST = 6;

export function parseMastodonStatusItems(src, status) {
    const medias = Array.isArray(status?.media_attachments)
        ? status.media_attachments.filter(m => m?.type === 'image' && isImageHttps(m?.url)).slice(0, MAX_MULTI_IMAGES_PER_POST)
        : [];
    if (medias.length === 0) return [];
    const isAdultFeed = Boolean(src.params?.adult);
    const isSensitive = Boolean(status?.sensitive) || isAdultFeed;
    const tags = [
        ...(Array.isArray(status?.tags) ? status.tags.map(t => String(t?.name ?? '')).filter(Boolean) : []),
        src.params?.tag || '',
    ].filter(Boolean);
    const contentText = stripHtml(status?.content ?? '').slice(0, 140);
    const rating = isAdultFeed ? Rating.ADULT : (isSensitive ? Rating.SKETCHY : Rating.SAFE);
    const total = medias.length;
    const out = [];
    for (let i = 0; i < total; i++) {
        const media = medias[i];
        const image = String(media.url);
        const thumb = isImageHttps(media.preview_url) ? media.preview_url : image;
        const altText = String(media.description ?? '').trim().slice(0, 140);
        const baseTitle = altText || contentText || `${src.label} · ${status.id}`;
        const title = total > 1 ? `${baseTitle} (${i + 1}/${total})` : baseTitle;
        const item = makeItem(src.id, i === 0 ? `masto:${src.key}:${status.id}` : `masto:${src.key}:${status.id}#${i + 1}`, {
            title,
            thumbnail: thumb,
            preview_url: image,
            image,
            landing: String(status?.url ?? ''),
            rating,
            tags: [...new Set(tags)].slice(0, 32),
            width: parseDimension(media?.meta?.original?.width),
            height: parseDimension(media?.meta?.original?.height),
            author: String(status?.account?.display_name || status?.account?.username || ''),
            license: `Fediverse · ${src.params.host}`,
            created_at: parseDateSec(status?.created_at),
        });
        if (protectExtraItem(item)) out.push(item);
    }
    return out;
}

export function parseMastodonStatus(src, status) {
    const list = parseMastodonStatusItems(src, status);
    if (list.length === 0) throw new Error('Görsel eki yok');
    return list[0];
}

export function parseMisskeyNoteItems(src, note) {
    const files = Array.isArray(note?.files)
        ? note.files.filter(f => {
            const tp = String(f?.type ?? '').toLowerCase();
            return tp.startsWith('image/') && tp !== 'image/gif' && tp !== 'image/svg+xml' &&
                String(f?.url ?? '').startsWith('https://');
        }).slice(0, MAX_MULTI_IMAGES_PER_POST)
        : [];
    if (files.length === 0) return [];
    const isAdultFeed = Boolean(src.params?.adult);
    const tags = [
        ...(Array.isArray(note?.tags) ? note.tags.map(String) : []),
        src.params?.tag || '',
    ].filter(Boolean);
    const text = stripHtml(note?.text ?? '').slice(0, 140);
    const total = files.length;
    const out = [];
    for (let i = 0; i < total; i++) {
        const file = files[i];
        let image;
        let thumb;
        try {
            image = validateHttps(String(file.url));
            thumb = file.thumbnailUrl && String(file.thumbnailUrl).startsWith('https://')
                ? validateHttps(String(file.thumbnailUrl)) : image;
        } catch { continue; }
        const isSensitive = Boolean(file.isSensitive) || Boolean(note?.cw) || isAdultFeed;
        const baseTitle = text || `${src.label} · ${note.id}`;
        const title = total > 1 ? `${baseTitle} (${i + 1}/${total})` : baseTitle;
        const item = makeItem(src.id, i === 0 ? `misskey:${src.key}:${note.id}` : `misskey:${src.key}:${note.id}#${i + 1}`, {
            title,
            thumbnail: thumb,
            preview_url: image,
            image,
            landing: `https://${src.params.host}/notes/${note.id}`,
            rating: isAdultFeed ? Rating.ADULT : (isSensitive ? Rating.SKETCHY : Rating.SAFE),
            tags: [...new Set(tags)].slice(0, 32),
            width: parseDimension(file?.properties?.width),
            height: parseDimension(file?.properties?.height),
            author: String(note?.user?.name || note?.user?.username || ''),
            license: `Misskey · ${src.params.host}`,
            created_at: parseDateSec(note?.createdAt),
        });
        if (protectExtraItem(item)) out.push(item);
    }
    return out;
}

export function parseMisskeyNote(src, note) {
    const list = parseMisskeyNoteItems(src, note);
    if (list.length === 0) throw new Error('Görsel eki yok');
    return list[0];
}

