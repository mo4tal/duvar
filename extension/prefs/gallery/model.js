// Core data model, fail-closed content policy, 199-source registry (+ custom Reddit), and ultra-fast Yin-Yang discovery ranking.
import {catalogAccepts, isValidTopicId} from './catalog.js';
import {dedupeWallpapers} from './discovery.js';
import {enrichWallpaper, expandQueryContext} from './matcher.js';
import {
    makeCustomRedditSource, normalizeSubredditName,
    SOURCE_BY_ID, SOURCE_BY_KEY, SOURCES,
} from './sourcesCatalog.js';

export {makeCustomRedditSource, normalizeSubredditName, SOURCE_BY_ID, SOURCE_BY_KEY, SOURCES};
export const APP_VERSION = '0.15.0';
export const CURRENT_SCHEMA_VERSION = 3;

export const Rating = Object.freeze({
    SAFE: 'safe',
    SKETCHY: 'sketchy',
    ADULT: 'adult',
    UNKNOWN: 'unknown',
});

export const WALLHAVEN_TOP_RANGES = Object.freeze(['1d', '3d', '1w', '1M', '3M', '6M', '1y']);
export const WALLHAVEN_SORTS = Object.freeze(['toplist', 'hot', 'date_added', 'views', 'favorites', 'random']);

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
        hide_seen: false,
        queue_query: '',
        queue_filter: 'all',
        crop_on_apply: true,
        crop_output_mode: 'screen',
        crop_grid: 'thirds',
        crop_show_panel: true,
    };
}

export function defaultConfig() {
    const sourceFlags = {};
    for (const src of SOURCES)
        sourceFlags[src.key] = Boolean(src.defaultEnabled);
    return {
        schema_version: CURRENT_SCHEMA_VERSION,
        behavior: defaultBehavior(),
        policy: defaultPolicy(),
        remember_sensitive: false,
        ...sourceFlags,
        gallery_order: 'source',
        local_directory: '',
        download_directory: '',
        query: '',
        sort: 'toplist',
        wallhaven_top_range: '1M',
        wallhaven_auto_res: true,
        categories: [true, true, true],
        custom_subreddits: [],
        favorites: [],
        cache_mib: 256,
        memory_mib: 1024,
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
    cfg.cache_mib = Math.max(32, Math.min(5120, Number(cfg.cache_mib) || 256));
    cfg.memory_mib = Math.max(64, Math.min(5120, Number(cfg.memory_mib) || 1024));
    cfg.behavior.hide_seen = Boolean(cfg.behavior.hide_seen);
    cfg.behavior.crop_on_apply = cfg.behavior.crop_on_apply !== false;
    if (!['screen', 'native'].includes(cfg.behavior.crop_output_mode))
        cfg.behavior.crop_output_mode = 'screen';
    if (!['thirds', 'golden', 'center', 'diagonal', 'none'].includes(cfg.behavior.crop_grid))
        cfg.behavior.crop_grid = 'thirds';
    cfg.behavior.crop_show_panel = cfg.behavior.crop_show_panel !== false;
    if (!['source', 'newest', 'resolution', 'wide', 'random'].includes(cfg.gallery_order))
        cfg.gallery_order = 'source';
    if (cfg.sort === 'latest')
        cfg.sort = 'date_added';
    if (!WALLHAVEN_SORTS.includes(cfg.sort))
        cfg.sort = 'toplist';
    if (!WALLHAVEN_TOP_RANGES.includes(cfg.wallhaven_top_range))
        cfg.wallhaven_top_range = '1M';
    cfg.wallhaven_auto_res = raw?.wallhaven_auto_res === undefined ? true : Boolean(cfg.wallhaven_auto_res);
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
    const seenCustomSubs = new Set();
    cfg.custom_subreddits = (Array.isArray(cfg.custom_subreddits) ? cfg.custom_subreddits : [])
        .map(entry => {
            const name = normalizeSubredditName(typeof entry === 'string' ? entry : entry?.name);
            if (!name) return null;
            const low = name.toLowerCase();
            if (seenCustomSubs.has(low)) return null;
            seenCustomSubs.add(low);
            return {
                name,
                nsfw: Boolean(typeof entry === 'object' && entry?.nsfw),
                enabled: typeof entry === 'object' && entry?.enabled !== undefined ? Boolean(entry.enabled) : true,
            };
        })
        .filter(Boolean)
        .slice(0, 100);
    return cfg;
}

export function persistentConfig(cfg) {
    const copy = JSON.parse(JSON.stringify(cfg));
    if (!copy.remember_sensitive) {
        copy.policy.safe = true;
        copy.policy.sketchy = false;
        copy.policy.adult = false;
        copy.policy.unknown = false;
        copy.policy.sensitive_topics = [];
    }
    return copy;
}

export function customRedditSources(config) {
    if (!Array.isArray(config?.custom_subreddits)) return [];
    const out = [];
    for (const entry of config.custom_subreddits) {
        const src = makeCustomRedditSource(entry);
        if (src) out.push(src);
    }
    return out;
}

export function allSources(config) {
    const custom = customRedditSources(config);
    return custom.length > 0 ? [...SOURCES, ...custom] : SOURCES;
}

export function findSourceById(id, config = null) {
    const builtIn = SOURCE_BY_ID.get(id);
    if (builtIn) return builtIn;
    if (config && Array.isArray(config.custom_subreddits)) {
        for (const entry of config.custom_subreddits) {
            const src = makeCustomRedditSource(entry);
            if (src && src.id === id) return src;
        }
    }
    return null;
}

export function enabledSources(config) {
    const activeBuiltIn = SOURCES.filter(s => Boolean(config[s.key]));
    const custom = customRedditSources(config).filter(s => {
        if (config[s.key] !== undefined) return Boolean(config[s.key]);
        return Boolean(s.defaultEnabled);
    });
    return custom.length > 0 ? [...activeBuiltIn, ...custom] : activeBuiltIn;
}

export function summarizeSourceNames(names, maxVisible = 3) {
    if (!Array.isArray(names) || names.length === 0) return '';
    if (names.length <= maxVisible) return names.join(', ');
    const shown = names.slice(0, maxVisible).join(', ');
    return `${shown} (+${names.length - maxVisible})`;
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
    if (active.some(s => s.adapter === 'wallhaven') && config.policy.adult && opts.hasWallhavenKey === false) {
        notes.push(t
            ? t('compat.wh_adult_key_needed')
            : 'Wallhaven yetişkin (NSFW) sınıfı için ücretsiz API anahtarı gerekir; şimdilik SFW/Şüpheli sonuçlar gösterilir.');
    }
    const unknownBlocked = active.filter(s => s.unknownPermission && !config.policy.unknown).map(s => sourceLabel(s, t));
    if (unknownBlocked.length > 0) {
        const list = summarizeSourceNames(unknownBlocked, 3);
        notes.push(t ? t('compat.unknown_blocked', {sources: list}) : `Etiketsiz içerik izni kapalı olduğu için ${list} gizlenir.`);
    }
    if (config.gallery_order === 'newest') {
        const noDates = active.filter(s => !s.dates).map(s => sourceLabel(s, t));
        if (noDates.length > 0) {
            const list = summarizeSourceNames(noDates, 3);
            notes.push(t ? t('compat.no_dates', {sources: list}) : `Tarih bilgisi sunmayan kaynaklar (${list}) listenin sonunda gruplanır.`);
        }
    }
    if (['resolution', 'wide'].includes(config.gallery_order) ||
        config.policy.minimum_width > 0 || config.policy.minimum_height > 0 ||
        config.policy.orientation !== 'any') {
        const noDims = active.filter(s => !s.dimensions).map(s => sourceLabel(s, t));
        if (noDims.length > 0) {
            const list = summarizeSourceNames(noDims, 3);
            const key = config.policy.allow_missing_dimensions ? 'compat.no_dims_tail' : 'compat.no_dims_hidden';
            notes.push(t ? t(key, {sources: list}) : `Ön boyut verisi sunmayan kaynaklar (${list}) filtrelenir.`);
        }
    }
    if (policyNeedsTags(config.policy)) {
        const noTags = active.filter(s => !s.tags && s.id !== 'Yerel').map(s => sourceLabel(s, t));
        if (noTags.length > 0) {
            const list = summarizeSourceNames(noTags, 3);
            notes.push(t ? t('compat.no_tags', {sources: list}) : `Etiket verisi olmayan kaynaklar (${list}) konu/etiket kuralında elenir.`);
        }
    }
    return notes;
}

export function describeSourceShort(source, t = null, lang = 'tr') {
    const lead = (lang === 'tr' && source.descTr) ? source.descTr : (source.desc || '');
    const badges = [];
    if (source.curatedStatic)
        badges.push(t ? t('sources.badge_static') : 'Statik depo');
    else if (source.id !== 'Yerel')
        badges.push(t ? t('sources.badge_live') : 'Canlı');
    if (source.nsfwCapable) badges.push('SFW / NSFW');
    else if (source.unknownPermission) badges.push(t ? t('filters.unknown_title') : 'Etiketsiz');
    else if (source.id !== 'Yerel') badges.push('SFW');
    if (source.license) badges.push(t ? t('sources.badge_cc') : 'Açık lisans');
    if (source.id === 'Wallhaven')
        badges.push(t ? t('sources.badge_wh_key') : 'NSFW için API anahtarı');
    else if (source.id === 'Yerel')
        badges.push(t ? t('sources.badge_local_recursive') : 'Alt klasörler · Önbellekli');
    const tail = badges.join(' · ');
    return lead ? `${lead} — ${tail}` : tail;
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

function desktopQualityScore(item, meta, display) {
    let score = 0;
    const w = item.width || 0;
    const h = item.height || 0;
    const screenW = display?.width || 1920;
    const screenH = display?.height || 1080;
    const screenRatio = display?.ratio || (screenW / screenH);

    if (w >= 3840 && h >= 2160) score += 26;
    else if (w >= 2560 && h >= 1440) score += 20;
    else if (w >= 1920 && h >= 1080) score += 13;
    else if (w >= 1280 && h >= 720) score += 6;
    else if (w > 0 && h > 0 && Math.max(w, h) < 800) score -= 24;
    else if (meta?.hintDims) {
        // Gentle inferred resolution tier bonus for sparse-metadata sources (never overrides verified pixels)
        const hw = meta.hintDims.width;
        if (hw >= 3840) score += 10;
        else if (hw >= 2560) score += 7;
        else if (hw >= 1920) score += 4;
    }

    const ratio = (w > 0 && h > 0) ? (w / h) : (meta?.aspectRatio || 0);
    if (w > 0 && h > 0 && w >= screenW && h >= screenH) score += 10;
    if (ratio > 0) {
        const ratioDiff = Math.abs(ratio - screenRatio);
        if (ratioDiff <= 0.18) score += 12;
        else if (ratio >= 1.25 && ratio <= 2.6) score += 6;
        else if (ratio < 0.85) score -= 12; // Desktop-first priority
    }
    return score;
}

function recommendedScore(item, meta, idx, queryCtx, opts) {
    let score = -idx * 0.14 + desktopQualityScore(item, meta, opts.display);
    if (opts.memory) {
        score += opts.memory.affinityBonus(item);
        score += opts.memory.noveltyDelta(item.id, opts.nowSec, opts.respectSession !== false);
    }
    if (queryCtx && queryCtx.tokens.length > 0) {
        const titleFold = meta.titleFold;
        const authorFold = meta.authorFold;
        const tokenSet = meta.tokens;
        let matchedRaw = 0;
        let matchedExpanded = 0;

        if (titleFold.includes(queryCtx.raw)) score += 44;
        for (const tok of queryCtx.tokens) {
            if (tokenSet.has(tok)) {
                score += 20;
                matchedRaw++;
            } else if (titleFold.includes(tok)) {
                score += 14;
                matchedRaw++;
            } else if (authorFold.includes(tok)) {
                score += 6;
                matchedRaw++;
            }
        }
        // Bilingual TR<->EN & semantic synonym expansion (catches "dağ" -> "mountain", "uzay" -> "nebula", etc.)
        for (const exp of queryCtx.expandedTokens) {
            if (tokenSet.has(exp)) matchedExpanded++;
        }
        if (matchedExpanded > 0)
            score += Math.min(24, matchedExpanded * 8);
        if (matchedRaw === queryCtx.tokens.length) score += 18;
        else if (matchedRaw === 0 && matchedExpanded === 0 && !item._serverMatchedQuery) score -= 30;
        else if (matchedRaw === 0 && matchedExpanded === 0 && item._serverMatchedQuery) score += 10;
    }
    // Slight freshness bonus for items uploaded within the last 14 days
    if (item.created_at > 0 && opts.nowSec > 0) {
        const ageDays = (opts.nowSec - item.created_at) / 86400;
        if (ageDays >= 0 && ageDays <= 14)
            score += Math.max(0, 6 - ageDays * 0.4);
    }
    return score;
}

export function sortWallpapers(items, order, seed = 1, query = '', opts = {}) {
    const memory = opts.memory || null;
    const nowSec = opts.nowSec || Math.floor(Date.now() / 1000);
    const display = opts.display || null;
    const respectSession = opts.respectSession !== false;
    const localInventory = opts.localInventory || null;
    const localActive = Boolean(opts.localActive);
    const visualCache = opts.visualCache || null;
    const isSeen = item => {
        if (!memory) return false;
        return respectSession
            ? memory.hasSeenBeforeSession(item.id)
            : memory.hasSeen(item.id);
    };

    let list = dedupeWallpapers(items);

    // Enrich metadata once per item and match remote items against local inventory.
    const metaById = new Map();
    const localByPath = new Map();
    if (localActive) {
        for (const it of list) {
            if (it.local && it.image?.startsWith('file://'))
                localByPath.set(it.image, it);
        }
    }
    const filtered = [];
    for (const item of list) {
        const vis = visualCache ? (visualCache.get(item.id) || null) : null;
        const meta = enrichWallpaper(item, vis);
        metaById.set(item.id, meta);

        if (!item.local && localInventory && localInventory.size > 0) {
            const match = localInventory.matchRemoteItem(item, meta?.dhash64 || item._dhash64 || '');
            if (match?.entry) {
                item._ownedLocal = {
                    path: match.entry.path,
                    uri: match.entry.uri,
                    reason: match.reason,
                    distance: match.distance,
                };
                // If Local folder is active in this Explore view and the exact local copy is already present,
                // keep the instant local card and merge rich remote tags/author into it instead of duplicating!
                if (localActive && match.entry.uri && localByPath.has(match.entry.uri)) {
                    const localItem = localByPath.get(match.entry.uri);
                    if (localItem && Array.isArray(item.tags) && item.tags.length > 0 && !localItem._mergedRemoteTags) {
                        localItem._mergedRemoteTags = true;
                        const locMeta = metaById.get(localItem.id) || enrichWallpaper(localItem);
                        if (locMeta) {
                            for (const tg of item.tags.slice(0, 16)) locMeta.tokens.add(normalizeTag(tg));
                            locMeta.tokenList = [...locMeta.tokens];
                        }
                    }
                    continue;
                }
            } else if (item._ownedLocal) {
                item._ownedLocal = null;
            }
        }
        filtered.push(item);
    }
    list = filtered;

    if (opts.hideSeen && memory)
        list = list.filter(item => !isSeen(item));
    const unseenRank = item => (memory ? (isSeen(item) ? 0 : 1) : 0);

    if (order === 'source') {
        const queryCtx = expandQueryContext(query);
        const scored = list.map((item, idx) => ({
            item,
            idx,
            group: String(item.provider || '').split('/')[0].trim() || 'other',
            score: recommendedScore(item, metaById.get(item.id) || enrichWallpaper(item), idx, queryCtx, {
                memory, nowSec, display, respectSession,
            }),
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
        // Fair multi-source round-robin ordered by each source's best fresh/relevant match.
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
            if (ta === 0 && tb === 0) {
                const ua = unseenRank(a);
                const ub = unseenRank(b);
                if (ua !== ub) return ub - ua;
                return ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0));
            }
            if (ta === 0) return 1;
            if (tb === 0) return -1;
            // Within the same timestamp bucket (1 hour), prefer unseen and higher resolution
            const ba = Math.floor(ta / 3600);
            const bb = Math.floor(tb / 3600);
            if (ba !== bb) return tb - ta;
            const ua = unseenRank(a);
            const ub = unseenRank(b);
            if (ua !== ub) return ub - ua;
            if (ta !== tb) return tb - ta;
            return ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0));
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
            const ua = unseenRank(a);
            const ub = unseenRank(b);
            if (ua !== ub) return ub - ua;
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
            if (ra === 0 && rb === 0) return unseenRank(b) - unseenRank(a);
            if (ra === 0) return 1;
            if (rb === 0) return -1;
            // Prioritize desktop-grade wide images (>=1280px wide, landscape) over tiny banners.
            const qa = wa >= 1280 && ra >= 1.25 ? 2 : (wa >= 1280 ? 1 : 0);
            const qb = wb >= 1280 && rb >= 1.25 ? 2 : (wb >= 1280 ? 1 : 0);
            if (qa !== qb) return qb - qa;
            if (Math.abs(rb - ra) > 0.02) return rb - ra;
            const ua = unseenRank(a);
            const ub = unseenRank(b);
            if (ua !== ub) return ub - ua;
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
        return list.sort((a, b) => {
            // Put unseen items ahead of already-seen items so Random stays genuinely fresh
            const ua = unseenRank(a);
            const ub = unseenRank(b);
            if (ua !== ub) return ub - ua;
            return hash(a.id) - hash(b.id);
        });
    }
    return list;
}
