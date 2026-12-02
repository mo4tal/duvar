// Declarative multi-family provider adapters for Duvar's 87-source ecosystem.
// Covers: 20 curated GitHub wallpaper repos (7-day disk tree cache + raw CDN),
// Windows Spotlight 4K, Peapix, ArtStation, DeviantArt RSS, ESA/ESO Space RSS,
// Polyhaven 4K HDRI, Flickr Public, Wikimedia Featured Categories, GBIF Wildlife,
// Lemmy, Mastodon, Misskey, E-Shuushuu, Danbooru, e621, Gelbooru family,
// Rule34 Paheal XML, Philomena family (Derpibooru/Ponybooru/Manebooru/Twibooru/
// Ponerpics/Tantabus), and Nekos.moe.
import GLib from 'gi://GLib';
import {selectedTopicQueryTerms} from './catalog.js';
import {parseDimension, policyAccepts, Rating} from './model.js';
import {REDDIT_USER_AGENT} from './reddit-auth.js';
import {cacheDir, ensureDir, sha256Hex, writeFileAsync} from './store.js';

const decoder = new TextDecoder('utf-8');
const GITHUB_TREE_TTL_MS = 7 * 24 * 3600 * 1000;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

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
    if (item.rating === Rating.SAFE) return true;
    if (hasBlockedText(item.title)) return false;
    if (!Array.isArray(item.tags)) return false;
    for (const raw of item.tags) {
        const clean = String(raw ?? '').toLowerCase().replace(/_/g, ' ').trim();
        if (BLOCKED_TAGS.has(clean) || hasBlockedText(clean))
            return false;
    }
    return true;
}

function validateHttps(raw) {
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

function isImageHttps(raw) {
    try {
        validateHttps(raw);
    } catch {
        return false;
    }
    const clean = raw.split('?')[0].split('#')[0].toLowerCase();
    return IMAGE_EXT_RE.test(clean);
}

function stripHtml(raw) {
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

function parseDateSec(raw) {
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

function queryUrl(base, params) {
    const parts = [];
    for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '')
            parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
    return parts.length > 0 ? `${base}?${parts.join('&')}` : base;
}

function makeItem(provider, id, fields = {}) {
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

function tokensMatch(needle, text) {
    if (!needle) return true;
    const low = String(text ?? '').toLowerCase();
    return needle.split(/\s+/).filter(Boolean).every(tok => low.includes(tok));
}

function detHash(str, seed = 1) {
    let h = (seed ^ 0x811c9dc5) >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}

function decodeXmlEntities(s) {
    return String(s ?? '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}

function xmlAttr(tag, attr) {
    const m = tag.match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
    return m ? decodeXmlEntities(m[1]) : '';
}

function xmlTagText(xml, tagName) {
    const m = xml.match(new RegExp(`<${tagName}[^>]*>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))</${tagName}>`, 'i'));
    return m ? decodeXmlEntities((m[1] ?? m[2] ?? '').trim()) : '';
}

// =============================================================================
// EXPORTED PARSERS (Unit-testable without network)
// =============================================================================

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

export function parseMastodonStatus(src, status) {
    const media = Array.isArray(status?.media_attachments)
        ? status.media_attachments.find(m => m?.type === 'image' && isImageHttps(m?.url))
        : null;
    if (!media) throw new Error('Görsel eki yok');
    const image = String(media.url);
    const thumb = isImageHttps(media.preview_url) ? media.preview_url : image;
    const isAdultFeed = Boolean(src.params?.adult);
    const isSensitive = Boolean(status?.sensitive) || isAdultFeed;
    const tags = [
        ...(Array.isArray(status?.tags) ? status.tags.map(t => String(t?.name ?? '')).filter(Boolean) : []),
        src.params?.tag || '',
    ].filter(Boolean);
    const contentText = stripHtml(status?.content ?? '').slice(0, 140);
    const altText = String(media.description ?? '').trim().slice(0, 140);
    const title = altText || contentText || `${src.label} · ${status.id}`;
    const rating = isAdultFeed ? Rating.ADULT : (isSensitive ? Rating.SKETCHY : Rating.SAFE);
    const item = makeItem(src.id, `masto:${src.key}:${status.id}`, {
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
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseMisskeyNote(src, note) {
    const file = Array.isArray(note?.files)
        ? note.files.find(f => String(f?.type ?? '').startsWith('image/') && String(f?.url ?? '').startsWith('https://'))
        : null;
    if (!file) throw new Error('Görsel eki yok');
    const image = validateHttps(String(file.url));
    const thumb = file.thumbnailUrl && String(file.thumbnailUrl).startsWith('https://')
        ? validateHttps(String(file.thumbnailUrl)) : image;
    const isAdultFeed = Boolean(src.params?.adult);
    const isSensitive = Boolean(file.isSensitive) || isAdultFeed;
    const tags = [
        ...(Array.isArray(note?.tags) ? note.tags.map(String) : []),
        src.params?.tag || '',
    ].filter(Boolean);
    const text = stripHtml(note?.text ?? '').slice(0, 140);
    const item = makeItem(src.id, `misskey:${src.key}:${note.id}`, {
        title: text || `${src.label} · ${note.id}`,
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
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseDanbooruPost(src, v) {
    if (v?.is_deleted || v?.is_banned || v?.is_pending) throw new Error('Kullanılamayan kayıt');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const r = String(v?.rating ?? '').toLowerCase();
    const rating = r === 'g' ? Rating.SAFE
        : (r === 's' || r === 'q') ? Rating.SKETCHY
        : r === 'e' ? Rating.ADULT : Rating.UNKNOWN;
    const image = String(v?.file_url ?? '');
    const preview = String(v?.large_file_url ?? image);
    const thumb = String(v?.preview_file_url ?? preview);
    if (!isImageHttps(image) || !isImageHttps(thumb)) throw new Error('Desteklenmeyen dosya');
    const item = makeItem(src.id, `danbooru:${id}`, {
        title: `Danbooru · ${id}`,
        thumbnail: thumb,
        preview_url: isImageHttps(preview) ? preview : image,
        image,
        landing: `https://${src.params.host}/posts/${id}`,
        rating,
        tags: String(v?.tag_string ?? '').split(/\s+/).filter(Boolean).slice(0, 256),
        width: parseDimension(v?.image_width),
        height: parseDimension(v?.image_height),
        author: String(v?.tag_string_artist ?? ''),
        created_at: parseDateSec(v?.created_at),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseE621Post(src, v) {
    if (v?.flags?.deleted) throw new Error('Silinmiş kayıt');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const orig = v?.files?.original || v?.file || {};
    const samp = v?.files?.sample || v?.sample || {};
    const prev = v?.files?.preview || v?.preview || {};
    const image = String(orig.url ?? '');
    const preview = String(samp.jpg ?? samp.url ?? image);
    const thumb = String(prev.jpg ?? prev.url ?? preview);
    if (!isImageHttps(image) || !isImageHttps(thumb)) throw new Error('Desteklenmeyen dosya');
    const r = String(v?.rating ?? '').toLowerCase();
    const rating = r === 's' ? Rating.SAFE : r === 'q' ? Rating.SKETCHY : r === 'e' ? Rating.ADULT : Rating.UNKNOWN;
    const rawTags = v?.tags;
    const tags = Array.isArray(rawTags)
        ? rawTags.map(String).slice(0, 256)
        : [
            ...(rawTags?.general || []),
            ...(rawTags?.species || []),
            ...(rawTags?.character || []),
            ...(rawTags?.artist || []),
        ].map(String).slice(0, 256);
    const author = Array.isArray(rawTags?.artist)
        ? rawTags.artist.join(', ')
        : String(v?.uploader_name ?? '');
    const item = makeItem(src.id, `e621:${id}`, {
        title: `e621 · ${id}`,
        thumbnail: thumb,
        preview_url: isImageHttps(preview) ? preview : image,
        image,
        landing: `https://${src.params.host}/posts/${id}`,
        rating,
        tags,
        width: parseDimension(orig.width),
        height: parseDimension(orig.height),
        author,
        created_at: parseDateSec(v?.created_at),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseGelbooruPost(src, v) {
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const {host, imgBase} = src.params;
    const dir = String(v?.directory ?? '').trim();
    const imgName = String(v?.image ?? '').trim();
    const baseName = imgName.replace(/\.[^.]+$/, '');
    const image = String(v?.file_url ?? '') || (dir && imgName ? `${imgBase}/images/${dir}/${imgName}` : '');
    const thumb = String(v?.preview_url ?? '') || (dir && baseName ? `https://${host}/thumbnails/${dir}/thumbnail_${baseName}.jpg` : image);
    const sample = String(v?.sample_url ?? '') || image;
    if (!isImageHttps(image) || !isImageHttps(thumb)) throw new Error('Desteklenmeyen görsel');
    const r = String(v?.rating ?? '').toLowerCase();
    const rating = (r === 'safe' || r === 'general' || r === 's' || r === 'g') ? Rating.SAFE
        : (r === 'questionable' || r === 'sensitive' || r === 'q') ? Rating.SKETCHY
        : (r === 'explicit' || r === 'e') ? Rating.ADULT : Rating.ADULT;
    const item = makeItem(src.id, `${src.key}:${id}`, {
        title: `${src.label} · ${id}`,
        thumbnail: thumb,
        preview_url: isImageHttps(sample) ? sample : image,
        image,
        landing: `https://${host}/index.php?page=post&s=view&id=${id}`,
        rating,
        tags: String(v?.tags ?? '').split(/\s+/).filter(Boolean).slice(0, 256),
        width: parseDimension(v?.width),
        height: parseDimension(v?.height),
        author: String(v?.owner ?? ''),
        created_at: parseDateSec(v?.change),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parsePahealXml(src, xmlText) {
    const out = [];
    const tags = xmlText.match(/<post\b[^>]*>/gi) || [];
    for (const tag of tags.slice(0, 32)) {
        const id = xmlAttr(tag, 'id');
        const image = xmlAttr(tag, 'file_url');
        const thumb = xmlAttr(tag, 'preview_url') || image;
        const fname = xmlAttr(tag, 'file_name').toLowerCase();
        if (!id || !image || /\.(mp4|webm|gif|swf)$/.test(fname)) continue;
        try {
            validateHttps(image);
            validateHttps(thumb);
        } catch { continue; }
        const item = makeItem(src.id, `paheal:${id}`, {
            title: `Rule34 Paheal · ${id}`,
            thumbnail: thumb,
            preview_url: image,
            image,
            landing: `https://rule34.paheal.net/post/view/${id}`,
            rating: Rating.ADULT,
            tags: xmlAttr(tag, 'tags').split(/\s+/).filter(Boolean).slice(0, 256),
            width: parseDimension(xmlAttr(tag, 'width')),
            height: parseDimension(xmlAttr(tag, 'height')),
            author: xmlAttr(tag, 'author'),
            created_at: parseDateSec(xmlAttr(tag, 'date')),
        });
        if (protectExtraItem(item)) out.push(item);
    }
    return out;
}

export function parsePhilomenaItem(src, v) {
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const abs = u => {
        const s = String(u ?? '').trim();
        if (!s) return '';
        if (s.startsWith('//')) return `https:${s}`;
        if (s.startsWith('/')) return `https://${src.params.host}${s}`;
        return s;
    };
    const reps = v?.representations || {};
    const image = abs(reps.full ?? v?.view_url ?? '');
    const preview = abs(reps.large ?? reps.medium ?? image);
    const thumb = abs(reps.small ?? reps.thumb ?? preview);
    if (!isImageHttps(image) || !isImageHttps(thumb)) throw new Error('Desteklenmeyen dosya');
    const tagList = Array.isArray(v?.tags) ? v.tags.map(t => String(t).toLowerCase()) : [];
    const tagSet = new Set(tagList);
    const rating = tagSet.has('explicit') ? Rating.ADULT
        : (tagSet.has('questionable') || tagSet.has('suggestive')) ? Rating.SKETCHY
        : tagSet.has('safe') ? Rating.SAFE : Rating.SKETCHY;
    const item = makeItem(src.id, `${src.key}:${id}`, {
        title: `${src.label} · ${id}`,
        thumbnail: thumb,
        preview_url: isImageHttps(preview) ? preview : image,
        image,
        landing: `https://${src.params.host}/images/${id}`,
        rating,
        tags: tagList.slice(0, 256),
        width: parseDimension(v?.width),
        height: parseDimension(v?.height),
        author: String(v?.uploader ?? ''),
        created_at: parseDateSec(v?.created_at || v?.first_seen_at),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseEShuushuuItem(src, v) {
    const id = Number(v?.image_id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const image = String(v?.url ?? '');
    const preview = String(v?.large_url ?? v?.medium_url ?? image);
    const thumb = String(v?.medium_url ?? v?.thumbnail_url ?? image);
    if (!image.startsWith('https://') || !thumb.startsWith('https://')) throw new Error('URL eksik');
    validateHttps(image);
    validateHttps(thumb);
    return makeItem(src.id, `eshuushuu:${id}`, {
        title: String(v?.caption || `E-Shuushuu · ${id}`).trim(),
        thumbnail: thumb,
        preview_url: preview.startsWith('https://') ? preview : image,
        image,
        landing: `https://e-shuushuu.net/image/${id}/`,
        rating: Rating.SAFE,
        tags: ['anime', 'illustration', 'sfw'],
        width: parseDimension(v?.width),
        height: parseDimension(v?.height),
        author: String(v?.user?.username ?? ''),
        created_at: parseDateSec(v?.submitted_on),
    });
}

export function parseNekosMoeItem(src, v) {
    const id = String(v?.id ?? '').trim();
    if (!id) throw new Error('Geçersiz kimlik');
    const image = `https://nekos.moe/image/${id}`;
    const thumb = `https://nekos.moe/thumbnail/${id}`;
    const item = makeItem(src.id, `nekosmoe:${id}`, {
        title: v?.artist ? `Nekos.moe · ${v.artist}` : `Nekos.moe · ${id}`,
        thumbnail: thumb,
        preview_url: image,
        image,
        landing: `https://nekos.moe/post/${id}`,
        rating: v?.nsfw ? Rating.ADULT : Rating.SAFE,
        tags: Array.isArray(v?.tags) ? v.tags.map(String).slice(0, 128) : [],
        author: String(v?.artist ?? v?.uploader?.username ?? ''),
        created_at: parseDateSec(v?.createdAt),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseRedditPost(src, post) {
    if (!post || post.removed_by_category || post.is_video || post.stickied)
        throw new Error('Görsel gönderisi değil');
    const id = String(post.id ?? '').trim();
    if (!id) throw new Error('Geçersiz kimlik');

    let image = '';
    let previewUrl = '';
    let thumb = '';
    let width = 0;
    let height = 0;

    const rawUrl = String(post.url_overridden_by_dest || post.url || '').trim().replace(/&amp;/g, '&');
    // Skip dead/video-only hosts immediately
    if (/^https?:\/\/(?:v\.redd\.it|(?:www\.)?(?:gfycat|redgifs)\.com)\//i.test(rawUrl))
        throw new Error('Video veya geçersiz barındırıcı');

    if (isImageHttps(rawUrl)) {
        image = rawUrl;
    } else if (post.is_gallery && post.media_metadata && typeof post.media_metadata === 'object') {
        const orderedIds = Array.isArray(post?.gallery_data?.items)
            ? post.gallery_data.items.map(x => x?.media_id).filter(Boolean)
            : Object.keys(post.media_metadata);
        for (const mid of orderedIds) {
            const meta = post.media_metadata[mid];
            if (!meta || meta.status !== 'valid' || meta.e !== 'Image') continue;
            const mime = String(meta.m || 'image/jpeg').toLowerCase();
            const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
            const cand = meta?.s?.u ? String(meta.s.u).replace(/&amp;/g, '&') : `https://i.redd.it/${mid}.${ext}`;
            if (cand.startsWith('https://')) {
                image = cand.includes('preview.redd.it') ? `https://i.redd.it/${mid}.${ext}` : cand;
                if (cand.includes('preview.redd.it'))
                    previewUrl = cand;
                width = parseDimension(meta?.s?.x);
                height = parseDimension(meta?.s?.y);
                if (Array.isArray(meta.p) && meta.p.length > 0) {
                    const pick = meta.p.find(p => (p.x || 0) >= 320 && (p.x || 0) <= 640) || meta.p[meta.p.length - 1];
                    if (pick?.u) thumb = String(pick.u).replace(/&amp;/g, '&');
                    const hi = meta.p[meta.p.length - 1];
                    if (!previewUrl && hi?.u) previewUrl = String(hi.u).replace(/&amp;/g, '&');
                }
                break;
            }
        }
    }

    if (!image) throw new Error('Doğrudan görsel yok');
    validateHttps(image);

    const prevImg = post?.preview?.images?.[0];
    if (prevImg?.source) {
        if (!width) width = parseDimension(prevImg.source.width);
        if (!height) height = parseDimension(prevImg.source.height);
        if (!previewUrl && prevImg.source.url) {
            const u = String(prevImg.source.url).replace(/&amp;/g, '&');
            if (u.startsWith('https://')) previewUrl = u;
        }
    }
    if (Array.isArray(prevImg?.resolutions) && prevImg.resolutions.length > 0) {
        if (!thumb) {
            const pick = prevImg.resolutions.find(r => (r.width || 0) >= 320 && (r.width || 0) <= 640) ||
                prevImg.resolutions[prevImg.resolutions.length - 1];
            if (pick?.url) {
                const u = String(pick.url).replace(/&amp;/g, '&');
                if (u.startsWith('https://')) thumb = u;
            }
        }
        if (!previewUrl) {
            const hi = prevImg.resolutions[prevImg.resolutions.length - 1];
            if (hi?.url) {
                const u = String(hi.url).replace(/&amp;/g, '&');
                if (u.startsWith('https://')) previewUrl = u;
            }
        }
    }
    if (!previewUrl) previewUrl = image;
    if (!thumb) thumb = previewUrl;
    validateHttps(thumb);
    validateHttps(previewUrl);

    const title = stripHtml(String(post.title ?? '')).trim() || `r/${src.params.subreddit} · ${id}`;
    if (!width || !height) {
        const dm = title.match(/[\[(]?\s*(\d{3,5})\s*[x×]\s*(\d{3,5})\s*[\])]?/i);
        if (dm) {
            width = parseDimension(dm[1]);
            height = parseDimension(dm[2]);
        }
    }
    const isAdult = Boolean(src.params?.adult) || Boolean(post.over_18);
    const flair = stripHtml(String(post.link_flair_text ?? '')).trim().toLowerCase();
    const tags = [
        String(post.subreddit || src.params.subreddit || '').toLowerCase(),
        ...(flair ? [flair] : []),
        ...(isAdult ? ['nsfw', 'reddit'] : ['wallpaper', 'reddit']),
    ].filter(Boolean);
    const perm = String(post.permalink ?? '');
    const landing = perm.startsWith('/') ? `https://www.reddit.com${perm}` : `https://www.reddit.com/r/${src.params.subreddit}/comments/${id}/`;

    const item = makeItem(src.id, `reddit:${src.params.subreddit.toLowerCase()}:${id}`, {
        title,
        thumbnail: thumb,
        preview_url: previewUrl,
        image,
        landing,
        rating: isAdult ? Rating.ADULT : Rating.SAFE,
        tags: [...new Set(tags)].slice(0, 24),
        width,
        height,
        author: post.author && post.author !== '[deleted]' ? `u/${post.author}` : '',
        license: `Reddit · r/${src.params.subreddit}`,
        created_at: parseDateSec(post.created_utc || post.created),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

// =============================================================================
// GITHUB TREE DISK CACHE (7-day TTL, zero API spam)
// =============================================================================

function githubTreeCachePath(repo, branch) {
    const dir = GLib.build_filenamev([cacheDir(), 'github-trees']);
    ensureDir(dir, 0o700);
    return GLib.build_filenamev([dir, `${sha256Hex(`${repo}@${branch}`).slice(0, 16)}.json`]);
}

async function loadGithubTree(engine, repo, branch, cancellable) {
    const cachePath = githubTreeCachePath(repo, branch);
    if (GLib.file_test(cachePath, GLib.FileTest.IS_REGULAR)) {
        try {
            const [, bytes] = GLib.file_get_contents(cachePath);
            const cached = JSON.parse(decoder.decode(bytes));
            if (cached && Array.isArray(cached.files) && (Date.now() - cached.ts) < GITHUB_TREE_TTL_MS)
                return cached.files;
        } catch {}
    }
    const url = `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
    const data = await engine.fetchJson(url, cancellable);
    const files = (Array.isArray(data?.tree) ? data.tree : [])
        .filter(e => e?.type === 'blob' && IMAGE_EXT_RE.test(String(e?.path ?? '')) && (!e.size || e.size >= 40_000))
        .map(e => ({path: e.path, size: e.size || 0}));
    writeFileAsync(cachePath, JSON.stringify({ts: Date.now(), files})).catch(() => {});
    return files;
}

// =============================================================================
// MAIN DISPATCHER FOR ALL EXTRA ADAPTERS
// =============================================================================

export async function searchExtraSource(engine, src, config, page, cancellable) {
    const needle = config.query.trim().toLowerCase();
    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const effectiveQuery = config.query.trim() || topicTerms.join(' ');

    switch (src.adapter) {
    case 'github_repo': {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const {repo, branch} = src.params;
        const files = await loadGithubTree(engine, repo, branch, cancellable);
        let filtered = needle
            ? files.filter(f => tokensMatch(needle, f.path))
            : files.slice();
        if (config.gallery_order === 'random') {
            const salt = Math.floor(Math.random() * 1e6) || 1;
            filtered.sort((a, b) => detHash(a.path, salt) - detHash(b.path, salt));
        } else if (config.gallery_order === 'resolution') {
            filtered.sort((a, b) => (b.size || 0) - (a.size || 0));
        }
        const pageSize = 24;
        const start = (page - 1) * pageSize;
        const slice = filtered.slice(start, start + pageSize);
        const parsed = [];
        for (const f of slice) {
            try {
                const it = parseGithubTreeItem(src, f);
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: filtered.length > start + pageSize};
    }

    case 'win_spotlight': {
        if (!config.policy.safe || page > 3) return {items: [], rejected: 0, hasMore: false};
        const locales = [['US', 'en-US'], ['GB', 'en-GB'], ['JP', 'ja-JP']];
        const [country, locale] = locales[(page - 1) % locales.length];
        const url = `https://fd.api.iris.microsoft.com/v4/api/selection?&placement=88000820&bcnt=4&country=${country}&locale=${locale}&fmt=json`;
        const data = await engine.fetchJson(url, cancellable);
        const list = Array.isArray(data?.batchrsp?.items) ? data.batchrsp.items : [];
        const parsed = [];
        for (const entry of list) {
            try {
                const it = parseWinSpotlightEntry(entry);
                if (!needle || tokensMatch(needle, `${it.title} ${it.author}`))
                    parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: page < 3};
    }

    case 'peapix': {
        if (!config.policy.safe || page > 1) return {items: [], rejected: 0, hasMore: false};
        const url = src.params.feed === 'bing'
            ? `https://peapix.com/bing/feed?country=${src.params.country || 'us'}`
            : 'https://peapix.com/spotlight/feed';
        const data = await engine.fetchJson(url, cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            try {
                const it = parsePeapixItem(src, v);
                if (!needle || tokensMatch(needle, `${it.title} ${it.author}`))
                    parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: false};
    }

    case 'artstation': {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const sortKind = config.gallery_order === 'newest' ? 'latest' : (src.params.sort || 'trending');
        const actualPage = config.gallery_order === 'random'
            ? ((page - 1 + Math.floor(Math.random() * 15)) % 25) + 1
            : page;
        const url = queryUrl(`https://www.artstation.com/api/v2/community/explore/projects/${sortKind}.json`, {
            page: actualPage,
            per_page: 24,
        });
        const data = await engine.fetchJson(url, cancellable);
        const list = Array.isArray(data?.data) ? data.data : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            try {
                const it = parseArtStationItem(src, v);
                if (!needle || tokensMatch(needle, `${it.title} ${it.author}`))
                    parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 20};
    }

    case 'deviantart_rss': {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const sortPrefix = config.gallery_order === 'newest' ? 'sort:time' : 'boost:popular';
        const q = `${sortPrefix} ${effectiveQuery || src.params.defaultQuery || 'wallpaper'}`.trim();
        const url = queryUrl('https://backend.deviantart.com/rss.xml', {
            q,
            type: 'deviation',
            offset: (page - 1) * 24,
        });
        const xml = await engine.fetchText(url, 20 * 1024 * 1024, cancellable, {
            Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        });
        const parsed = parseDeviantArtRss(src, xml);
        for (const it of parsed) {
            if (needle) it._serverMatchedQuery = true;
            if (topicTerms.length > 0) it._serverMatchedTopics = true;
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: parsed.length >= 12 && page < 5};
    }

    case 'space_rss': {
        if (!config.policy.safe || page > 1) return {items: [], rejected: 0, hasMore: false};
        const xml = await engine.fetchText(src.params.url, 2 * 1024 * 1024, cancellable);
        const parsed = parseSpaceRss(src, xml).filter(it => !needle || tokensMatch(needle, `${it.title} ${it.tags.join(' ')}`));
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: false};
    }

    case 'polyhaven': {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const data = await engine.fetchJson('https://api.polyhaven.com/assets?t=hdris', cancellable);
        let entries = Object.entries(data || {}).filter(([, v]) => v && typeof v === 'object');
        if (needle) {
            entries = entries.filter(([slug, v]) =>
                tokensMatch(needle, `${slug} ${v.name || ''} ${(v.tags || []).join(' ')} ${(v.categories || []).join(' ')}`));
        }
        if (config.gallery_order === 'random') {
            const salt = Math.floor(Math.random() * 1e6) || 1;
            entries.sort((a, b) => detHash(a[0], salt) - detHash(b[0], salt));
        } else if (config.gallery_order === 'newest') {
            entries.sort((a, b) => (b[1].date_published || 0) - (a[1].date_published || 0));
        } else {
            entries.sort((a, b) => (b[1].download_count || 0) - (a[1].download_count || 0));
        }
        const pageSize = 24;
        const start = (page - 1) * pageSize;
        const parsed = [];
        for (const [slug, v] of entries.slice(start, start + pageSize)) {
            const it = makeItem('Polyhaven', `polyhaven:${slug}`, {
                title: String(v.name || slug),
                thumbnail: `https://cdn.polyhaven.com/asset_img/thumbs/${slug}.png?width=512`,
                preview_url: `https://cdn.polyhaven.com/asset_img/primary/${slug}.png?width=1920`,
                image: `https://cdn.polyhaven.com/asset_img/primary/${slug}.png?width=3840`,
                landing: `https://polyhaven.com/a/${slug}`,
                rating: Rating.SAFE,
                tags: [...(v.categories || []), ...(v.tags || []), 'hdri', 'sky', 'landscape'].map(String).slice(0, 24),
                width: 3840,
                height: 1920,
                author: Object.keys(v.authors || {}).join(', '),
                license: 'CC0 · Poly Haven',
                created_at: Number(v.date_published) || 0,
            });
            if (needle) it._serverMatchedQuery = true;
            parsed.push(it);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: entries.length > start + pageSize};
    }

    case 'flickr_public': {
        if (!config.policy.safe || page > 1) return {items: [], rejected: 0, hasMore: false};
        const tags = (effectiveQuery || src.params.defaultTags || 'landscape,wallpaper')
            .split(/[\s,]+/).filter(Boolean).slice(0, 4).join(',');
        const url = queryUrl('https://www.flickr.com/services/feeds/photos_public.gne', {
            format: 'json',
            nojsoncallback: 1,
            tags,
        });
        const data = await engine.fetchJson(url, cancellable);
        const list = Array.isArray(data?.items) ? data.items : [];
        const parsed = [];
        for (const v of list.slice(0, 24)) {
            const m = String(v?.media?.m ?? '');
            if (!m.startsWith('https://')) continue;
            const big = m.replace('_m.jpg', '_b.jpg');
            try { validateHttps(big); } catch { continue; }
            const it = makeItem(src.id, `flickr:${sha256Hex(v.link || big).slice(0, 14)}`, {
                title: String(v?.title || 'Flickr').trim(),
                thumbnail: m,
                preview_url: big,
                image: big,
                landing: String(v?.link ?? ''),
                rating: Rating.SAFE,
                tags: String(v?.tags ?? '').split(/\s+/).filter(Boolean).slice(0, 24),
                author: String(v?.author ?? '').replace(/^nobody@flickr\.com\s*\("?([^"]+)"?\)$/, '$1'),
                license: 'Flickr Public Feed',
                created_at: parseDateSec(v?.published || v?.date_taken),
            });
            if (needle) it._serverMatchedQuery = true;
            parsed.push(it);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: false};
    }

    case 'wikimedia_cat': {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const params = {
            action: 'query',
            format: 'json',
            generator: 'categorymembers',
            gcmtitle: src.params.category,
            gcmtype: 'file',
            gcmlimit: 24,
            gcmsort: config.gallery_order === 'newest' ? 'timestamp' : 'sortkey',
            gcmdir: config.gallery_order === 'newest' ? 'desc' : 'asc',
            prop: 'imageinfo',
            iiprop: 'url|size|timestamp|extmetadata',
            iiurlwidth: 640,
        };
        const data = await engine.fetchJson(queryUrl('https://commons.wikimedia.org/w/api.php', params), cancellable);
        const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
        const parsed = [];
        for (const v of pages) {
            const info = v?.imageinfo?.[0];
            if (!info || !isImageHttps(info.url)) continue;
            const w = parseDimension(info.width);
            const h = parseDimension(info.height);
            if (w > 0 && w < 1024) continue;
            const title = String(v.title ?? '').replace(/^File:/, '').replace(/\.[^.]+$/, '');
            if (needle && !tokensMatch(needle, title)) continue;
            const thumb = isImageHttps(info.thumburl) ? info.thumburl : info.url;
            parsed.push(makeItem(src.id, `wikicat:${src.key}:${v.pageid}`, {
                title,
                thumbnail: thumb,
                preview_url: thumb,
                image: info.url,
                landing: String(info.descriptionurl ?? ''),
                rating: Rating.SAFE,
                tags: ['wikimedia', 'featured', src.key],
                width: w,
                height: h,
                author: stripHtml(info?.extmetadata?.Artist?.value ?? ''),
                license: String(info?.extmetadata?.LicenseShortName?.value ?? 'Wikimedia Commons'),
                created_at: parseDateSec(info.timestamp),
            }));
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: false};
    }

    case 'gbif': {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const params = {
            mediaType: 'StillImage',
            limit: 24,
            offset: (page - 1) * 24,
        };
        if (effectiveQuery) params.q = effectiveQuery;
        const data = await engine.fetchJson(queryUrl('https://api.gbif.org/v1/occurrence/search', params), cancellable);
        const list = Array.isArray(data?.results) ? data.results : [];
        const parsed = [];
        for (const r of list) {
            const m = Array.isArray(r?.media) ? r.media.find(x => x?.type === 'StillImage' && String(x?.identifier ?? '').startsWith('https://')) : null;
            if (!m) continue;
            const img = String(m.identifier);
            try { validateHttps(img); } catch { continue; }
            const name = String(r.vernacularName || r.species || r.scientificName || 'Wildlife').trim();
            const place = String(r.country || r.locality || '').trim();
            const it = makeItem('GBIF', `gbif:${r.key}`, {
                title: place ? `${name} · ${place}` : name,
                thumbnail: img,
                preview_url: img,
                image: img,
                landing: `https://www.gbif.org/occurrence/${r.key}`,
                rating: Rating.SAFE,
                tags: [r.kingdom, r.class, r.order, r.species, 'wildlife', 'nature'].filter(Boolean).map(String),
                author: String(m.creator || m.rightsHolder || ''),
                license: String(m.license || 'CC · GBIF'),
                created_at: parseDateSec(r.eventDate || m.created),
            });
            if (needle) it._serverMatchedQuery = true;
            parsed.push(it);
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: data?.endOfRecords === false};
    }

    case 'lemmy': {
        if (!config.policy.safe && !config.policy.adult) return {items: [], rejected: 0, hasMore: false};
        const sortMap = {newest: 'New', random: 'Active', resolution: 'TopMonth', wide: 'TopMonth', source: 'Hot'};
        const params = {
            community_name: src.params.community,
            sort: sortMap[config.gallery_order] || 'Hot',
            limit: 30,
            page,
        };
        const endpoint = effectiveQuery
            ? queryUrl(`https://${src.params.host}/api/v3/search`, {
                q: effectiveQuery,
                type_: 'Posts',
                community_name: src.params.community,
                sort: sortMap[config.gallery_order] || 'TopAll',
                limit: 30,
                page,
            })
            : queryUrl(`https://${src.params.host}/api/v3/post/list`, params);
        const data = await engine.fetchJson(endpoint, cancellable);
        const list = Array.isArray(data) ? data : (Array.isArray(data?.posts) ? data.posts : []);
        const parsed = [];
        for (const entry of list) {
            try {
                const it = parseLemmyPost(src, entry);
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => protectExtraItem(w) && policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 20};
    }

    case 'mastodon': {
        const isAdult = Boolean(src.params?.adult);
        if (isAdult && !config.policy.adult && !config.policy.sketchy)
            return {items: [], rejected: 0, hasMore: false};
        if (!isAdult && !config.policy.safe && !config.policy.sketchy)
            return {items: [], rejected: 0, hasMore: false};
        if (page > 2) return {items: [], rejected: 0, hasMore: false};
        const tag = (needle && !isAdult ? needle.replace(/[^a-z0-9]/gi, '') : '') || src.params.tag || 'wallpaper';
        const url = queryUrl(`https://${src.params.host}/api/v1/timelines/tag/${encodeURIComponent(tag)}`, {
            limit: 30,
            only_media: 'true',
        });
        const data = await engine.fetchJson(url, cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const st of list) {
            try {
                const it = parseMastodonStatus(src, st);
                if (needle && isAdult && !tokensMatch(needle, `${it.title} ${it.tags.join(' ')}`)) continue;
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: false};
    }

    case 'misskey': {
        const isAdult = Boolean(src.params?.adult);
        if (isAdult && !config.policy.adult && !config.policy.sketchy)
            return {items: [], rejected: 0, hasMore: false};
        if (!isAdult && !config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        if (page > 1) return {items: [], rejected: 0, hasMore: false};
        const tag = src.params.tag || 'wallpaper';
        const data = await engine.fetchPostJson(`https://${src.params.host}/api/notes/search-by-tag`, {
            tag,
            withFiles: true,
            limit: 30,
        }, cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const note of list) {
            try {
                const it = parseMisskeyNote(src, note);
                if (needle && !tokensMatch(needle, `${it.title} ${it.tags.join(' ')}`)) continue;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: false};
    }

    case 'eshuushuu': {
        if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
        const url = queryUrl('https://e-shuushuu.net/api/v1/images/', {
            page: config.gallery_order === 'random' ? ((page + Math.floor(Math.random() * 40)) % 100) + 1 : page,
            per_page: 24,
        });
        const data = await engine.fetchJson(url, cancellable);
        const list = Array.isArray(data?.images) ? data.images : [];
        const parsed = [];
        for (const v of list) {
            try {
                const it = parseEShuushuuItem(src, v);
                if (needle && !tokensMatch(needle, `${it.title} ${it.author}`)) continue;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
    }

    case 'danbooru': {
        if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
            return {items: [], rejected: 0, hasMore: false};
        const tags = [];
        const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult].filter(Boolean).length;
        if (classes === 1) {
            tags.push(config.policy.safe ? 'rating:g' : config.policy.sketchy ? 'rating:q' : 'rating:e');
        } else if (classes === 2 && !config.policy.safe) {
            tags.push('-rating:g');
        }
        const qWords = config.query.trim().split(/\s+/).filter(Boolean);
        if (qWords.length > 0) tags.push(qWords[0].toLowerCase());
        else if (tags.length < 2) {
            if (config.gallery_order === 'newest') tags.push('order:id_desc');
            else if (config.gallery_order === 'random') tags.push('order:random');
            else tags.push('order:score');
        }
        if (tags.length > 2) tags.length = 2;
        const data = await engine.fetchJson(queryUrl(`https://${src.params.host}/posts.json`, {
            limit: 24,
            page,
            tags: tags.join(' '),
        }), cancellable);
        const list = Array.isArray(data) ? data : [];
        const parsed = [];
        for (const v of list) {
            try {
                const it = parseDanbooruPost(src, v);
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
    }

    case 'e621': {
        if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
            return {items: [], rejected: 0, hasMore: false};
        const tags = ['-animated', '-cub', '-bestiality'];
        const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult].filter(Boolean).length;
        if (classes === 1)
            tags.push(config.policy.safe ? 'rating:s' : config.policy.sketchy ? 'rating:q' : 'rating:e');
        else if (classes === 2 && !config.policy.safe)
            tags.push('-rating:s');
        const qWords = config.query.trim().split(/\s+/).filter(Boolean);
        for (const w of qWords.slice(0, 1)) tags.push(w.toLowerCase());
        if (config.gallery_order === 'newest') tags.push('order:id_desc');
        else if (config.gallery_order === 'random') tags.push('order:random');
        else if (config.gallery_order === 'resolution') tags.push('order:mpixels');
        else tags.push('order:score');
        if (tags.length > 6) tags.length = 6;
        const data = await engine.fetchJson(queryUrl(`https://${src.params.host}/posts.json`, {
            limit: 24,
            page,
            tags: tags.join(' '),
        }), cancellable);
        const list = Array.isArray(data) ? data : (Array.isArray(data?.posts) ? data.posts : []);
        const parsed = [];
        for (const v of list) {
            try {
                const it = parseE621Post(src, v);
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
    }

    case 'gelbooru': {
        if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
            return {items: [], rejected: 0, hasMore: false};
        const tags = [];
        const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult].filter(Boolean).length;
        if (classes === 1)
            tags.push(config.policy.safe ? 'rating:safe' : config.policy.sketchy ? 'rating:questionable' : 'rating:explicit');
        const qWords = config.query.trim().split(/\s+/).filter(Boolean);
        for (const w of qWords.slice(0, 2)) tags.push(w.toLowerCase());
        if (config.gallery_order === 'newest') tags.push('sort:id:desc');
        else if (src.params.host !== 'xbooru.com') tags.push('sort:score:desc');
        const pid = config.gallery_order === 'random' ? ((page - 1 + Math.floor(Math.random() * 20)) % 35) : (page - 1);
        const data = await engine.fetchJson(queryUrl(`https://${src.params.host}/index.php`, {
            page: 'dapi',
            s: 'post',
            q: 'index',
            json: 1,
            limit: 24,
            pid,
            tags: tags.join(' '),
        }), cancellable);
        const list = Array.isArray(data) ? data : (Array.isArray(data?.post) ? data.post : []);
        const parsed = [];
        for (const v of list) {
            try {
                const it = parseGelbooruPost(src, v);
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 20};
    }

    case 'paheal': {
        if (!config.policy.adult) return {items: [], rejected: 0, hasMore: false};
        const params = {limit: 24, page};
        if (effectiveQuery) params.tags = effectiveQuery.split(/\s+/).slice(0, 2).join(' ');
        const xml = await engine.fetchText(queryUrl('https://rule34.paheal.net/api/danbooru/find_posts', params), 2 * 1024 * 1024, cancellable);
        const parsed = parsePahealXml(src, xml);
        for (const it of parsed) {
            if (needle) it._serverMatchedQuery = true;
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: parsed.length >= 16};
    }

    case 'philomena': {
        if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
            return {items: [], rejected: 0, hasMore: false};
        const qParts = ['-animated', '-foalcon', '-lolicon', '-filly', '-foal', '-loli', '-shota', '-cub'];
        const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult].filter(Boolean).length;
        if (classes === 1)
            qParts.push(config.policy.safe ? 'safe' : config.policy.sketchy ? 'questionable' : 'explicit');
        else if (classes === 2 && !config.policy.safe)
            qParts.push('(questionable || explicit)');
        if (effectiveQuery) qParts.push(effectiveQuery);
        if (qParts.length === 0) qParts.push('*');
        const sf = config.gallery_order === 'newest' ? 'created_at'
            : config.gallery_order === 'resolution' ? 'width'
            : config.gallery_order === 'random' ? 'random' : 'score';
        const isV3 = src.params.api === 'v3';
        const base = isV3
            ? `https://${src.params.host}/api/v3/search/posts`
            : `https://${src.params.host}/api/v1/json/search/images`;
        const data = await engine.fetchJson(queryUrl(base, {
            q: qParts.join(', '),
            filter_id: src.params.filterId || 2,
            per_page: 24,
            page,
            sf,
            sd: 'desc',
        }), cancellable);
        const list = Array.isArray(data?.images) ? data.images : (Array.isArray(data?.posts) ? data.posts : []);
        const parsed = [];
        for (const v of list) {
            try {
                const it = parsePhilomenaItem(src, v);
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
    }

    case 'nekos_moe': {
        if (!config.policy.safe && !config.policy.adult) return {items: [], rejected: 0, hasMore: false};
        const body = {
            limit: 24,
            skip: (page - 1) * 24,
            sort: config.gallery_order === 'newest' ? 'newest' : 'likes',
        };
        if (config.policy.adult && !config.policy.safe) body.nsfw = true;
        else if (config.policy.safe && !config.policy.adult) body.nsfw = false;
        if (effectiveQuery) body.tags = effectiveQuery.split(/\s+/).slice(0, 3);
        const data = await engine.fetchPostJson('https://nekos.moe/api/v1/images/search', body, cancellable);
        const list = Array.isArray(data?.images) ? data.images : [];
        const parsed = [];
        for (const v of list) {
            try {
                const it = parseNekosMoeItem(src, v);
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
    }

    case 'reddit': {
        const isAdultSub = Boolean(src.params?.adult);
        if (isAdultSub && !config.policy.adult && !config.policy.sketchy)
            return {items: [], rejected: 0, hasMore: false};
        if (!isAdultSub && !config.policy.safe && !config.policy.adult && !config.policy.sketchy)
            return {items: [], rejected: 0, hasMore: false};

        const sub = src.params.subreddit;
        const cursorKey = `${src.id}:${config.gallery_order}:${effectiveQuery}`;
        if (page === 1) engine._redditCursors?.delete(cursorKey);

        // Path 1: Official Reddit OAuth2 API when user connected their Reddit account
        const token = typeof engine.getRedditAccessToken === 'function'
            ? await engine.getRedditAccessToken(cancellable)
            : null;
        if (token) {
            const after = page > 1 ? (engine._redditCursors?.get(cursorKey) || '') : '';
            if (page > 1 && !after) return {items: [], rejected: 0, hasMore: false};
            let url;
            if (effectiveQuery) {
                url = queryUrl(`https://oauth.reddit.com/r/${encodeURIComponent(sub)}/search.json`, {
                    q: effectiveQuery,
                    restrict_sr: 1,
                    sort: config.gallery_order === 'newest' ? 'new' : 'top',
                    t: 'year',
                    limit: 25,
                    raw_json: 1,
                    include_over_18: isAdultSub || config.policy.adult ? 'on' : 'off',
                    after: after || undefined,
                });
            } else {
                const listing = config.gallery_order === 'newest' ? 'new'
                    : (config.gallery_order === 'resolution' || config.gallery_order === 'wide') ? 'top' : 'hot';
                url = queryUrl(`https://oauth.reddit.com/r/${encodeURIComponent(sub)}/${listing}.json`, {
                    limit: 25,
                    t: listing === 'top' ? 'month' : undefined,
                    raw_json: 1,
                    after: after || undefined,
                });
            }
            const data = await engine.fetchJson(url, cancellable, {
                Authorization: `Bearer ${token}`,
                'User-Agent': REDDIT_USER_AGENT,
            });
            const children = Array.isArray(data?.data?.children) ? data.data.children : [];
            const nextAfter = String(data?.data?.after ?? '');
            if (nextAfter && engine._redditCursors) engine._redditCursors.set(cursorKey, nextAfter);
            const parsed = [];
            for (const ch of children) {
                try {
                    const it = parseRedditPost(src, ch?.data);
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                } catch {}
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: Boolean(nextAfter)};
        }

        // Path 2: Zero-login public Reddit archive via Arctic Shift API
        const beforeTs = page > 1 ? (engine._redditCursors?.get(cursorKey) || '') : '';
        if (page > 1 && !beforeTs) return {items: [], rejected: 0, hasMore: false};
        const params = {
            subreddit: sub,
            limit: 20,
            sort: 'desc',
            before: beforeTs || undefined,
            title: effectiveQuery ? effectiveQuery.slice(0, 64) : undefined,
        };
        const url = queryUrl('https://arctic-shift.photon-reddit.com/api/posts/search', params);
        let data = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                data = await engine.fetchJson(url, cancellable);
                break;
            } catch (err) {
                const msg = String(err?.message || '');
                if (attempt < 2 && (msg.includes('422') || msg.includes('429')) && !cancellable?.is_cancelled()) {
                    // Gently widen the shared Arctic Shift pacing window so parallel lanes don't cascade 422s
                    engine.bumpHostBackoff?.('arctic-shift.photon-reddit.com', 1800 * (attempt + 1));
                    await new Promise((resolve, reject) => {
                        let cid = 0;
                        const tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1600 * (attempt + 1), () => {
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
                    continue;
                }
                throw err;
            }
        }
        const posts = Array.isArray(data?.data) ? data.data : [];
        let oldestSec = 0;
        const parsed = [];
        for (const post of posts) {
            const ts = parseDateSec(post?.created_utc || post?.created);
            if (ts > 0 && (oldestSec === 0 || ts < oldestSec)) oldestSec = ts;
            try {
                const it = parseRedditPost(src, post);
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            } catch {}
        }
        if (oldestSec > 0 && engine._redditCursors)
            engine._redditCursors.set(cursorKey, String(oldestSec - 1));
        const items = parsed.filter(w => policyAccepts(config.policy, w));
        return {items, rejected: parsed.length - items.length, hasMore: posts.length >= 20 && oldestSec > 0};
    }

    default:
        throw new Error(`Desteklenmeyen adaptör: ${src.adapter}`);
    }
}
