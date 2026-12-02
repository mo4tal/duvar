// Core data model, fail-closed content policy, 17-source registry, and smart sorting.
import {catalogAccepts, isValidTopicId} from './catalog.js';

export const APP_VERSION = '0.10.0';

export const Rating = Object.freeze({
    SAFE: 'safe',
    SKETCHY: 'sketchy',
    ADULT: 'adult',
    UNKNOWN: 'unknown',
});

export const WALLHAVEN_TOP_RANGES = Object.freeze(['1d', '3d', '1w', '1M', '3M', '6M', '1y']);

export function ratingLabel(rating, t = null) {
    switch (rating) {
    case Rating.SAFE: return t ? t('filters.sfw_title') : 'SFW';
    case Rating.SKETCHY: return t ? t('filters.questionable_title') : 'Şüpheli';
    case Rating.ADULT: return t ? t('filters.explicit_title') : 'Yetişkin';
    default: return t ? t('filters.unknown_title') : 'Etiketsiz';
    }
}

export function normalizeTag(s) {
    return String(s ?? '').trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
}

export function parseTerms(s) {
    const out = new Set();
    for (const part of String(s ?? '').split(',')) {
        const clean = normalizeTag(part);
        if (clean) {
            out.add(clean);
            if (out.size >= 64) break;
        }
    }
    return out;
}

export function parseDimension(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0)
        return Math.min(32768, Math.trunc(value));
    if (typeof value === 'string') {
        const n = parseInt(value.trim(), 10);
        if (Number.isFinite(n) && n >= 0)
            return Math.min(32768, n);
    }
    return 0;
}

export function defaultPolicy() {
    return {
        safe: true,
        sketchy: false,
        adult: false,
        unknown: false,
        include_enabled: false,
        exclude_enabled: true,
        include_tags: '',
        exclude_tags: '',
        all_included: true,
        minimum_width: 0,
        minimum_height: 0,
        general_topics: [],
        sensitive_topics: [],
        orientation: 'any',
        formats: [],
        allow_missing_dimensions: false,
    };
}

export function defaultBehavior() {
    return {
        history_enabled: false,
        search_history: [],
        library_query: '',
        library_source: '',
        library_format: '',
        library_orientation: 'any',
        library_sort: 'downloaded',
        library_missing: false,
        checkerboard: false,
        queue_query: '',
        queue_filter: 'all',
    };
}

export function defaultConfig() {
    return {
        schema_version: 2,
        behavior: defaultBehavior(),
        policy: defaultPolicy(),
        remember_sensitive: false,
        wallhaven: true,
        openverse: true,
        picsum: true,
        inaturalist: false,
        nasa: false,
        bing: false,
        commons: false,
        civitai: false,
        konachan: false,
        safebooru: false,
        yandere: false,
        aibooru: false,
        nekos: false,
        vam: false,
        cleveland: false,
        met: false,
        local: false,
        gallery_order: 'source',
        local_directory: '',
        download_directory: '',
        query: '',
        sort: 'toplist',
        wallhaven_top_range: '1M',
        categories: [true, true, true],
        favorites: [],
        cache_mib: 256,
    };
}

export function ratingAllowed(policy, rating) {
    switch (rating) {
    case Rating.SAFE: return Boolean(policy.safe);
    case Rating.SKETCHY: return Boolean(policy.sketchy);
    case Rating.ADULT: return Boolean(policy.adult);
    default: return Boolean(policy.unknown);
    }
}

export function policyNeedsTags(policy) {
    return (policy.include_enabled && parseTerms(policy.include_tags).size > 0) ||
        (policy.exclude_enabled && parseTerms(policy.exclude_tags).size > 0) ||
        (policy.general_topics?.length ?? 0) > 0 ||
        (policy.sensitive_topics?.length ?? 0) > 0;
}

export function wallhavenPurity(policy, hasApiKey = true) {
    const allowAdult = Boolean(policy.adult && hasApiKey);
    return `${policy.safe ? '1' : '0'}${policy.sketchy ? '1' : '0'}${allowAdult ? '1' : '0'}`;
}

export function urlExtension(urlStr) {
    const raw = String(urlStr ?? '').split('?')[0].split('#')[0];
    const dot = raw.lastIndexOf('.');
    if (dot < 0) return '';
    const ext = raw.slice(dot + 1).toLowerCase();
    return ext === 'jpeg' ? 'jpg' : ext;
}

export function policyAccepts(policy, item) {
    // User's own explicitly enabled Local folder files are visible without forcing global
    // unrated remote archive access; explicitly rated items (e.g. downloaded SFW/NSFW)
    // always follow ratingAllowed().
    const isUnratedLocalFolder = Boolean(item.local && item.provider === 'Yerel' && item.rating === Rating.UNKNOWN);
    if (!isUnratedLocalFolder && !ratingAllowed(policy, item.rating))
        return false;
    const w = item.width | 0;
    const h = item.height | 0;
    const missingDims = w === 0 || h === 0;
    if (!(policy.allow_missing_dimensions && missingDims)) {
        if ((policy.minimum_width | 0) > 0 && w < (policy.minimum_width | 0))
            return false;
        if ((policy.minimum_height | 0) > 0 && h < (policy.minimum_height | 0))
            return false;
    }
    if (policy.orientation && policy.orientation !== 'any') {
        if (missingDims) {
            if (!policy.allow_missing_dimensions) return false;
        } else if (
            (policy.orientation === 'landscape' && w <= h) ||
            (policy.orientation === 'portrait' && w >= h) ||
            (policy.orientation === 'square' && w !== h)
        ) {
            return false;
        }
    }
    if (Array.isArray(policy.formats) && policy.formats.length > 0) {
        const ext = urlExtension(item.image);
        if (!policy.formats.includes(ext))
            return false;
    }
    const inc = parseTerms(policy.include_tags);
    const exc = parseTerms(policy.exclude_tags);
    const hasTagRules = (policy.include_enabled && inc.size > 0) || (policy.exclude_enabled && exc.size > 0);

    // If a source (like Wallhaven search) already applied include/exclude/topic terms server-side
    // and does not return per-item tags in list responses, trust the server match instead of
    // silently dropping every result or firing 24 sequential detail requests.
    if (hasTagRules && !Array.isArray(item.tags)) {
        if (!item._serverMatchedTags)
            return false;
    }
    if (!item._serverMatchedTopics &&
        !catalogAccepts(policy.general_topics ?? [], policy.sensitive_topics ?? [], item))
        return false;

    if (Array.isArray(item.tags)) {
        const tagSet = new Set(item.tags.map(normalizeTag));
        if (policy.exclude_enabled) {
            for (const term of exc) {
                if (tagSet.has(term)) return false;
            }
        }
        if (policy.include_enabled && inc.size > 0) {
            if (policy.all_included) {
                for (const term of inc) {
                    if (!tagSet.has(term)) return false;
                }
                return true;
            }
            for (const term of inc) {
                if (tagSet.has(term)) return true;
            }
            return false;
        }
    }
    return true;
}

export function validateConfig(raw) {
    const def = defaultConfig();
    const cfg = {
        ...def,
        ...(raw && typeof raw === 'object' ? raw : {}),
        policy: {
            ...def.policy,
            ...(raw?.policy && typeof raw.policy === 'object' ? raw.policy : {}),
        },
        behavior: {
            ...def.behavior,
            ...(raw?.behavior && typeof raw.behavior === 'object' ? raw.behavior : {}),
        },
    };
    for (const key of ['local_directory', 'download_directory']) {
        const val = typeof cfg[key] === 'string' ? cfg[key] : '';
        cfg[key] = val.startsWith('/') && !val.includes('\0') ? val : '';
    }
    const seenFavs = new Set();
    cfg.favorites = (Array.isArray(cfg.favorites) ? cfg.favorites : [])
        .filter(f => f && typeof f.id === 'string' && f.id.length > 0 && !seenFavs.has(f.id) && seenFavs.add(f.id))
        .slice(0, 128);
    cfg.query = String(cfg.query ?? '').trim().slice(0, 256);
    cfg.policy.formats = [...new Set((Array.isArray(cfg.policy.formats) ? cfg.policy.formats : [])
        .filter(f => ['jpg', 'png', 'webp'].includes(f)))].sort();
    if (!['any', 'landscape', 'portrait', 'square'].includes(cfg.policy.orientation))
        cfg.policy.orientation = 'any';
    cfg.policy.include_tags = String(cfg.policy.include_tags ?? '').slice(0, 512);
    cfg.policy.exclude_tags = String(cfg.policy.exclude_tags ?? '').slice(0, 512);
    cfg.policy.minimum_width = Math.max(0, Math.min(16384, Number(cfg.policy.minimum_width) || 0));
    cfg.policy.minimum_height = Math.max(0, Math.min(16384, Number(cfg.policy.minimum_height) || 0));
    cfg.policy.general_topics = [...new Set((Array.isArray(cfg.policy.general_topics) ? cfg.policy.general_topics : [])
        .filter(id => isValidTopicId(id, false)))].sort();
    cfg.policy.sensitive_topics = [...new Set((Array.isArray(cfg.policy.sensitive_topics) ? cfg.policy.sensitive_topics : [])
        .filter(id => isValidTopicId(id, true)))].sort();
    cfg.cache_mib = Math.max(32, Math.min(1024, Number(cfg.cache_mib) || 256));
    if (!['source', 'newest', 'resolution', 'wide', 'random'].includes(cfg.gallery_order))
        cfg.gallery_order = 'source';
    if (!['latest', 'toplist', 'random'].includes(cfg.sort))
        cfg.sort = 'toplist';
    if (!WALLHAVEN_TOP_RANGES.includes(cfg.wallhaven_top_range))
        cfg.wallhaven_top_range = '1M';
    if (!Array.isArray(cfg.categories) || cfg.categories.length !== 3)
        cfg.categories = [true, true, true];
    else
        cfg.categories = cfg.categories.map(Boolean);
    if (!cfg.behavior.history_enabled)
        cfg.behavior.search_history = [];
    else
        cfg.behavior.search_history = (Array.isArray(cfg.behavior.search_history) ? cfg.behavior.search_history : [])
            .filter(s => typeof s === 'string' && s.trim().length > 0)
            .slice(0, 20);
    return cfg;
}

export function persistentConfig(cfg) {
    const copy = JSON.parse(JSON.stringify(cfg));
    if (!copy.remember_sensitive) {
        copy.policy.safe = true;
        copy.policy.sketchy = false;
        copy.policy.adult = false;
        copy.policy.unknown = false;
    }
    return copy;
}

// 17-source capability registry with logical UI grouping
export const SOURCES = Object.freeze([
    {id: 'Wallhaven', label: 'Wallhaven', key: 'wallhaven', group: 'photo', realPhoto: true, nsfwCapable: true, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'Openverse', label: 'Openverse', key: 'openverse', group: 'photo', realPhoto: true, nsfwCapable: true, search: true, dates: false, dimensions: true, tags: true, ratings: true, license: true, anonymous: true, unknownPermission: false},
    {id: 'Picsum', label: 'Lorem Picsum', key: 'picsum', group: 'photo', realPhoto: true, nsfwCapable: false, search: false, dates: false, dimensions: true, tags: false, ratings: false, license: true, anonymous: true, unknownPermission: false},
    {id: 'iNaturalist', label: 'iNaturalist', key: 'inaturalist', group: 'photo', realPhoto: true, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: false},
    {id: 'NASA', label: 'NASA', key: 'nasa', group: 'photo', realPhoto: true, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: false},
    {id: 'Bing', label: 'Bing', key: 'bing', group: 'photo', realPhoto: true, nsfwCapable: false, search: false, dates: true, dimensions: true, tags: false, ratings: false, license: true, anonymous: true, unknownPermission: false},
    {id: 'Commons', label: 'Wikimedia Commons', key: 'commons', group: 'photo', realPhoto: true, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: true},
    {id: 'Civitai', label: 'Civitai', key: 'civitai', group: 'adult_art', realPhoto: true, nsfwCapable: true, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'Konachan', label: 'Konachan (SFW)', key: 'konachan', group: 'adult_art', realPhoto: false, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'Safebooru', label: 'Safebooru', key: 'safebooru', group: 'adult_art', realPhoto: false, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'Yande.re', label: 'Yande.re', key: 'yandere', group: 'adult_art', realPhoto: false, nsfwCapable: true, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'AIBooru', label: 'AIBooru', key: 'aibooru', group: 'adult_art', realPhoto: true, nsfwCapable: true, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'NekosAPI', label: 'NekosAPI', key: 'nekos', group: 'adult_art', realPhoto: false, nsfwCapable: true, search: true, dates: false, dimensions: false, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'V&A', label: 'Victoria and Albert Museum', key: 'vam', group: 'museum', realPhoto: false, nsfwCapable: false, search: true, dates: false, dimensions: false, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: true},
    {id: 'Cleveland', label: 'Cleveland Museum of Art', key: 'cleveland', group: 'museum', realPhoto: false, nsfwCapable: false, search: true, dates: false, dimensions: true, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: true},
    {id: 'The Met', label: 'The Met', key: 'met', group: 'museum', realPhoto: false, nsfwCapable: false, search: true, dates: true, dimensions: false, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: true},
    {id: 'Yerel', label: 'Yerel klasör', key: 'local', group: 'local', realPhoto: true, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: false, ratings: false, license: false, anonymous: true, unknownPermission: false},
]);

export function enabledSources(config) {
    return SOURCES.filter(s => Boolean(config[s.key]));
}

export function sourceLabel(source, t = null) {
    if (source.id === 'Yerel')
        return t ? t('sources.local_folder') : source.label;
    return source.label;
}

export function compatibilityNotes(config, t = null, opts = {}) {
    const active = enabledSources(config);
    if (active.length === 0)
        return [t ? t('compat.no_sources') : 'Hiçbir kaynak etkin değil; Kaynaklar penceresinden en az bir kaynak aç.'];
    const notes = [];
    if (config.wallhaven && config.policy.adult && opts.hasWallhavenKey === false) {
        notes.push(t
            ? t('compat.wh_adult_key_needed')
            : 'Wallhaven yetişkin (NSFW) sınıfı için ücretsiz API anahtarı gerekir; şimdilik SFW/Şüpheli sonuçlar gösterilir.');
    }
    const unknownBlocked = active.filter(s => s.unknownPermission && !config.policy.unknown).map(s => sourceLabel(s, t));
    if (unknownBlocked.length > 0) {
        const list = unknownBlocked.join(', ');
        notes.push(t ? t('compat.unknown_blocked', {sources: list}) : `Etiketsiz içerik izni kapalı olduğu için ${list} gizlenir.`);
    }
    if (config.gallery_order === 'newest') {
        const noDates = active.filter(s => !s.dates).map(s => sourceLabel(s, t));
        if (noDates.length > 0) {
            const list = noDates.join(', ');
            notes.push(t ? t('compat.no_dates', {sources: list}) : `Tarih bilgisi sunmayan kaynaklar (${list}) listenin sonunda gruplanır.`);
        }
    }
    if (['resolution', 'wide'].includes(config.gallery_order) ||
        config.policy.minimum_width > 0 || config.policy.minimum_height > 0 ||
        config.policy.orientation !== 'any') {
        const noDims = active.filter(s => !s.dimensions).map(s => sourceLabel(s, t));
        if (noDims.length > 0) {
            const list = noDims.join(', ');
            const key = config.policy.allow_missing_dimensions ? 'compat.no_dims_tail' : 'compat.no_dims_hidden';
            notes.push(t ? t(key, {sources: list}) : `Ön boyut verisi sunmayan kaynaklar (${list}) filtrelenir.`);
        }
    }
    if (policyNeedsTags(config.policy)) {
        const noTags = active.filter(s => !s.tags && s.id !== 'Yerel').map(s => sourceLabel(s, t));
        if (noTags.length > 0) {
            const list = noTags.join(', ');
            notes.push(t ? t('compat.no_tags', {sources: list}) : `Etiket verisi olmayan kaynaklar (${list}) konu/etiket kuralında elenir.`);
        }
    }
    return notes;
}

export function describeSourceShort(source, t = null) {
    const parts = [];
    if (source.realPhoto) parts.push(t ? t('sources.badge_photo') : 'Fotoğraf');
    if (source.nsfwCapable) parts.push('SFW / NSFW');
    else if (source.unknownPermission) parts.push(t ? t('filters.unknown_title') : 'Etiketsiz');
    else if (source.id !== 'Yerel') parts.push('SFW');
    if (source.dimensions) parts.push(t ? t('sources.badge_hd') : 'Boyut');
    if (source.license) parts.push(t ? t('sources.badge_cc') : 'Açık lisans');
    if (source.id === 'Wallhaven')
        parts.push(t ? t('sources.badge_wh_key') : 'NSFW için API anahtarı');
    else if (source.id === 'Yerel')
        parts.push(t ? t('sources.badge_local_recursive') : 'Alt klasörler · Önbellekli');
    else
        parts.push(t ? t('sources.cap_keyless') : 'Anahtarsız');
    return parts.join(' · ');
}

export function describeSource(source, t = null) {
    const yn = b => (t ? t(b ? 'sources.cap_yes' : 'sources.cap_no') : (b ? 'Var' : 'Yok'));
    const extra = source.id === 'Wallhaven' ? (t ? t('sources.cap_wh_adult_key') : ' (yetişkin sınıfı anahtar ister)') : '';
    const access = t ? t(source.anonymous ? 'sources.cap_keyless' : 'sources.cap_keyed') : (source.anonymous ? 'Anahtarsız' : 'Anahtarlı');
    if (t) {
        return [
            t('sources.cap_line1', {search: yn(source.search), dates: yn(source.dates), dimensions: yn(source.dimensions)}),
            t('sources.cap_line2', {tags: yn(source.tags), ratings: yn(source.ratings), license: yn(source.license)}),
            t('sources.cap_line3', {access, extra}),
        ].join('\n');
    }
    return `Arama: ${yn(source.search)} · Tarih: ${yn(source.dates)} · Boyut: ${yn(source.dimensions)}\n` +
        `Etiket: ${yn(source.tags)} · Güvenlik derecesi: ${yn(source.ratings)} · Lisans: ${yn(source.license)}\n` +
        `Erişim: ${access}${extra}`;
}

function recommendedScore(item, idx, queryNorm, queryTokens) {
    let score = -idx * 0.2;
    const w = item.width || 0;
    const h = item.height || 0;
    if (w >= 3840 && h >= 2160) score += 24;
    else if (w >= 2560 && h >= 1440) score += 18;
    else if (w >= 1920 && h >= 1080) score += 12;
    else if (w >= 1280 && h >= 720) score += 5;
    else if (w > 0 && h > 0 && Math.max(w, h) < 800) score -= 18;
    if (w > 0 && h > 0) {
        const ratio = w / h;
        if (ratio >= 1.25 && ratio <= 2.6) score += 6;
    }
    if (queryTokens.length > 0) {
        const titleNorm = normalizeTag(item.title);
        const authorNorm = normalizeTag(item.author);
        const tagList = Array.isArray(item.tags) ? item.tags.map(normalizeTag).filter(Boolean) : [];
        const tagJoined = tagList.join(' ');
        let matchedTokens = 0;
        if (titleNorm.includes(queryNorm)) score += 40;
        if (tagJoined.includes(queryNorm)) score += 34;
        for (const tok of queryTokens) {
            let hit = false;
            if (titleNorm.includes(tok)) {
                score += new RegExp(`(?:^|\\s)${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s)`).test(titleNorm) ? 18 : 10;
                hit = true;
            }
            if (tagList.includes(tok)) {
                score += 16;
                hit = true;
            } else if (tagJoined.includes(tok)) {
                score += 8;
                hit = true;
            }
            if (!hit && authorNorm.includes(tok)) {
                score += 5;
                hit = true;
            }
            if (hit) matchedTokens++;
        }
        if (matchedTokens === queryTokens.length) score += 14;
        else if (matchedTokens === 0 && !item._serverMatchedQuery) score -= 22;
        else if (matchedTokens === 0 && item._serverMatchedQuery) score += 12;
    }
    return score;
}

export function sortWallpapers(items, order, seed = 1, query = '') {
    const list = items.slice();
    if (order === 'source') {
        const queryNorm = normalizeTag(query);
        const queryTokens = queryNorm ? queryNorm.split(' ').filter(Boolean) : [];
        const scored = list.map((item, idx) => ({
            item,
            idx,
            group: String(item.provider || '').split('/')[0].trim() || 'other',
            score: recommendedScore(item, idx, queryNorm, queryTokens),
        }));
        const buckets = new Map();
        for (const entry of scored) {
            let arr = buckets.get(entry.group);
            if (!arr) {
                arr = [];
                buckets.set(entry.group, arr);
            }
            arr.push(entry);
        }
        const groups = [...buckets.values()];
        for (const arr of groups)
            arr.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
        if (groups.length <= 1)
            return groups.length === 1 ? groups[0].map(e => e.item) : [];
        // Fair multi-source round-robin ordered by each source's best match so no single
        // fast network response monopolizes the top of the grid.
        groups.sort((a, b) => (b[0].score - a[0].score) || (a[0].idx - b[0].idx));
        const out = [];
        let round = 0;
        let added = true;
        while (added) {
            added = false;
            for (const arr of groups) {
                if (round < arr.length) {
                    out.push(arr[round].item);
                    added = true;
                }
            }
            round++;
        }
        return out;
    }
    if (order === 'newest') {
        return list.sort((a, b) => {
            const ta = a.created_at || 0;
            const tb = b.created_at || 0;
            if (ta !== tb) {
                if (ta === 0) return 1;
                if (tb === 0) return -1;
                return tb - ta;
            }
            const pa = (a.width || 0) * (a.height || 0);
            const pb = (b.width || 0) * (b.height || 0);
            if (pa !== pb) return pb - pa;
            return String(a.id).localeCompare(String(b.id));
        });
    }
    if (order === 'resolution') {
        return list.sort((a, b) => {
            const pa = (a.width || 0) * (a.height || 0);
            const pb = (b.width || 0) * (b.height || 0);
            if (pa !== pb) {
                if (pa === 0) return 1;
                if (pb === 0) return -1;
                return pb - pa;
            }
            const ta = a.created_at || 0;
            const tb = b.created_at || 0;
            if (ta !== tb) return tb - ta;
            return String(a.id).localeCompare(String(b.id));
        });
    }
    if (order === 'wide') {
        return list.sort((a, b) => {
            const wa = a.width || 0;
            const ha = a.height || 0;
            const wb = b.width || 0;
            const hb = b.height || 0;
            const ra = wa > 0 && ha > 0 ? wa / ha : 0;
            const rb = wb > 0 && hb > 0 ? wb / hb : 0;
            if (ra === 0 && rb === 0) return 0;
            if (ra === 0) return 1;
            if (rb === 0) return -1;
            // Prioritize desktop-grade wide images (>=1280px wide) over tiny thin icons/banners.
            const qa = wa >= 1280 ? 1 : 0;
            const qb = wb >= 1280 ? 1 : 0;
            if (qa !== qb) return qb - qa;
            if (Math.abs(rb - ra) > 0.01) return rb - ra;
            return (wb * hb) - (wa * ha);
        });
    }
    if (order === 'random') {
        const hash = str => {
            let h = (seed ^ 0x811c9dc5) >>> 0;
            for (let i = 0; i < str.length; i++) {
                h ^= str.charCodeAt(i);
                h = Math.imul(h, 0x01000193) >>> 0;
            }
            return h;
        };
        return list.sort((a, b) => hash(a.id) - hash(b.id));
    }
    return list;
}
