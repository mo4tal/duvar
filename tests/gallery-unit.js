// Pure-GJS unit tests covering catalog, fail-closed policy, 87-source registry,
// DiscoveryMemory (5 GB quota, seen-decay, local affinity, sensitive RAM isolation),
// cross-source dedupe, extra adapters, async recursive local indexer,
// URL validation, trash/restore, all 10 locales, and GNOME 51 icon verification.
import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {
    clampCropRect, computeAspectCropRect, cropQualityTelemetry,
    moveCropRect, resizeCropRect,
} from '../extension/prefs/gallery/canvasMath.js';
import {applyPixbufTransforms, renderCroppedPixbuf} from '../extension/prefs/gallery/cropper.js';
import {
    parseArtStationItem, parseBlueskyFeedItems, parseBlueskyFeedPost, parseDanbooruPost, parseDeviantArtRss, parseE621Post,
    parseEShuushuuItem, parseGelbooruPost, parseGithubTreeItem, parseLemmyPost,
    parseMastodonStatus, parseMastodonStatusItems, parseMisskeyNote, parseMisskeyNoteItems, parseNekosBestItem, parseNekosMoeItem, parsePahealXml,
    parsePeapixItem, parsePhilomenaItem, parseRedditPost, parseRedditPostItems, parseSmkItem, parseSpaceRss, parseWinSpotlightEntry, protectExtraItem,
} from '../extension/prefs/gallery/extraAdapters.js';
import {allTopics, catalogAccepts, selectedTopicQueryTerms, topicSearchKey} from '../extension/prefs/gallery/catalog.js';
import {contentHashFingerprint, dedupeWallpapers, DiscoveryMemory, SeenFlag} from '../extension/prefs/gallery/discovery.js';
import {LocalInventoryIndex} from '../extension/prefs/gallery/matcher.js';
import {
    allSources, APP_VERSION, compatibilityNotes, CURRENT_SCHEMA_VERSION, defaultConfig, defaultPolicy,
    describeSourceShort, enabledSources, makeCustomRedditSource, normalizeSubredditName,
    persistentConfig, policyAccepts, Rating, sortWallpapers, SOURCE_BY_KEY, SOURCES,
    summarizeSourceNames, validateConfig, wallhavenPurity,
} from '../extension/prefs/gallery/model.js';
import {
    buildBooruTags, GalleryEngine, isDeletedPlaceholderDims, isPermanentDeadError, parseBooru, parseCivitai, parseDate,
    parseInaturalist, parseInaturalistItems, parseKonachan, parseOpenverse, parsePicsum, parseSafebooru,
    parseWallhaven, readImageHeaderDims, validateHttpsUrl,
} from '../extension/prefs/gallery/engine.js';
import {isConfigWritable, loadConfig, restoreTrashedFile, saveConfig, trashFile} from '../extension/prefs/gallery/store.js';
import {createI18n, SUPPORTED_LANGUAGES} from '../extension/prefs/i18n.js';

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

const metaJson = JSON.parse(new TextDecoder().decode(GLib.file_get_contents('extension/metadata.json')[1]));
assert(APP_VERSION === '0.16.0', `Expected APP_VERSION 0.16.0, got ${APP_VERSION}`);
assert(APP_VERSION === metaJson['version-name'], `APP_VERSION (${APP_VERSION}) must match metadata.json (${metaJson['version-name']})`);
assert(CURRENT_SCHEMA_VERSION === 3, `Expected CURRENT_SCHEMA_VERSION 3, got ${CURRENT_SCHEMA_VERSION}`);

// 1. 200-topic catalog uniqueness, Turkish normalization & server query term extraction
const gen = allTopics(false);
const sens = allTopics(true);
assert(gen.length === 100 && sens.length === 100, 'Expected 100 general + 100 sensitive topics');
assert(new Set([...gen, ...sens].map(t => t.id)).size === 200, 'All 200 topic IDs must be unique');
assert(topicSearchKey('İSTANBUL') === topicSearchKey('istanbul'), 'Turkish İ casefold');
assert(topicSearchKey('DAĞLAR') === topicSearchKey('Dağlar'), 'Turkish Ğ casefold');

const topicTerms = selectedTopicQueryTerms({...defaultPolicy(), adult: true, sensitive_topics: ['s003', 's004']}, 3);
assert(topicTerms.includes('glamour') && topicTerms.includes('boudoir'), `Expected sensitive query terms, got ${topicTerms.join(',')}`);

// 2. Fail-closed policy & session-only sensitive permissions
const defPol = defaultPolicy();
const mkItem = (rating, tags = null, w = 1920, h = 1080, extra = {}) => ({
    id: 'x', provider: 'fixture', title: 'Alpine mountain', thumbnail: '',
    image: 'https://example.org/a.jpg', landing: '', rating, tags, width: w, height: h,
    author: '', license: '', local: false, created_at: 0, ...extra,
});
assert(policyAccepts(defPol, mkItem(Rating.SAFE)), 'Safe passes default policy');
for (const r of [Rating.SKETCHY, Rating.ADULT, Rating.UNKNOWN])
    assert(!policyAccepts(defPol, mkItem(r)), `${r} must fail default policy for remote sources`);

// Local folder unrated items pass when user enables Local source; explicitly rated SFW local items still follow SFW switch
assert(policyAccepts(defPol, mkItem(Rating.UNKNOWN, null, 1920, 1080, {local: true, provider: 'Yerel'})), 'Local folder unrated file passes');
assert(!policyAccepts({...defPol, safe: false}, mkItem(Rating.SAFE, null, 1920, 1080, {local: true, provider: 'fixture'})), 'Explicitly SFW local favorite hides when SFW off');

const tagPol = {...defaultPolicy(), include_enabled: true, include_tags: 'space', exclude_tags: 'watermark'};
assert(!policyAccepts(tagPol, mkItem(Rating.SAFE, ['space', 'watermark'])), 'Exclusion wins');
assert(!policyAccepts(tagPol, mkItem(Rating.SAFE, null)), 'Missing tags fail closed');
assert(policyAccepts(tagPol, mkItem(Rating.SAFE, null, 1920, 1080, {_serverMatchedTags: true})), 'Server-matched Wallhaven tags pass without N+1 detail fetch');
assert(policyAccepts(tagPol, mkItem(Rating.SAFE, ['SPACE'])), 'Case-insensitive include passes');

const resPol = {...defaultPolicy(), minimum_width: 3840};
assert(!policyAccepts(resPol, mkItem(Rating.SAFE, null, 1920, 1080)), 'Min width enforced');
assert(!policyAccepts(resPol, mkItem(Rating.SAFE, null, 0, 0)), 'Unknown dims fail min width');
assert(wallhavenPurity(defPol) === '100', 'Wallhaven SFW purity');
assert(wallhavenPurity({...defPol, sketchy: true, adult: true}, false) === '110', 'Wallhaven drops adult bit gracefully without key');
assert(wallhavenPurity({...defPol, sketchy: true, adult: true}, true) === '111', 'Wallhaven keeps adult bit with key');

const topicItem = mkItem(Rating.SAFE, ['mountain'], 3840, 2160);
assert(catalogAccepts(['g001'], [], topicItem), 'Topic g001 matches mountain');
assert(!catalogAccepts(['g005'], [], topicItem), 'Topic g005 does not match mountain');

const cfg = defaultConfig();
cfg.policy.adult = true;
cfg.policy.safe = false;
assert(!persistentConfig(cfg).policy.adult && persistentConfig(cfg).policy.safe, 'Sensitive stays session-only');
cfg.remember_sensitive = true;
assert(persistentConfig(cfg).policy.adult, 'remember_sensitive persists adult');
const validated = validateConfig({local_directory: 'relative/path', cache_mib: 99999, memory_mib: 99999, wallhaven_top_range: 'bad'});
assert(validated.local_directory === '' && validated.cache_mib === 5120 && validated.memory_mib === 5120 && validated.wallhaven_top_range === '1M', 'Config validation clamps 5 GB limits & rejects invalid values');

// 3. 206-source live-verified registry (<= 20 curated static repos, 50 SFW Reddit, 50 NSFW Reddit, 26 opt-in adult_art, 7 WSelector Wallhaven feeds, custom subreddits)
assert(SOURCES.length === 206, `Expected 206 sources registered, got ${SOURCES.length}`);
assert(new Set(SOURCES.map(s => s.id)).size === 206, 'Unique source IDs');
assert(new Set(SOURCES.map(s => s.key)).size === 206, 'Unique source keys');
for (const whKey of ['wallhaven_latest', 'wallhaven_hot', 'wallhaven_favorites', 'wallhaven_views', 'wallhaven_general', 'wallhaven_anime', 'wallhaven_people'])
    assert(SOURCE_BY_KEY.has(whKey) && SOURCE_BY_KEY.get(whKey).adapter === 'wallhaven', `Missing WSelector Wallhaven feed: ${whKey}`);
assert(validateConfig({sort: 'latest'}).sort === 'date_added', 'Legacy sort=latest normalizes to Wallhaven date_added');
assert(validateConfig({sort: 'hot'}).sort === 'hot', 'Wallhaven sort=hot accepted');
assert(validateConfig({}).wallhaven_auto_res === true, 'wallhaven_auto_res defaults to true');
assert(validateConfig({}).behavior.crop_on_apply === true, 'behavior.crop_on_apply defaults to true');
assert(SOURCES.every(s => typeof s.desc === 'string' && s.desc.length > 10 && typeof s.descTr === 'string' && s.descTr.length > 10), 'Every source has clear EN + TR descriptions');
const staticRepos = SOURCES.filter(s => s.curatedStatic);
assert(staticRepos.length === 20, `Expected exactly 20 curated static GitHub repos (<=20 cap), got ${staticRepos.length}`);
const redditSfw = SOURCES.filter(s => s.group === 'reddit_sfw');
const redditNsfw = SOURCES.filter(s => s.group === 'reddit_nsfw');
assert(redditSfw.length === 50 && redditSfw.every(s => !s.nsfwCapable && !s.defaultEnabled), `Expected 50 SFW Reddit sources, got ${redditSfw.length}`);
assert(redditNsfw.length === 50 && redditNsfw.every(s => s.nsfwCapable && !s.defaultEnabled), `Expected 50 NSFW Reddit sources, got ${redditNsfw.length}`);
const nsfwGroup = SOURCES.filter(s => s.group === 'adult_art');
assert(nsfwGroup.length === 26 && nsfwGroup.every(s => s.nsfwCapable && !s.defaultEnabled), `Expected 26 opt-in NSFW-capable sources, got ${nsfwGroup.length}`);
assert(!SOURCE_BY_KEY.has('manebooru') && !SOURCE_BY_KEY.has('reddit_nsfw_hentaiwallpaper'), 'Broken/banned sources Manebooru and r/HentaiWallpaper removed');
assert(enabledSources(defaultConfig()).length === 4, 'Default enabled sources: Wallhaven + Openverse + Picsum + WinSpotlight');
assert(normalizeSubredditName('https://www.reddit.com/r/EarthPorn/') === 'EarthPorn', 'Subreddit URL normalization');
assert(normalizeSubredditName('r/cyberpunk_2077') === 'cyberpunk_2077', 'Subreddit r/ prefix normalization');
assert(normalizeSubredditName('bad sub!@#') === '', 'Invalid subreddit name rejected');
const customCfg = validateConfig({custom_subreddits: [{name: 'r/OLED_Wallpapers', nsfw: false, enabled: true}]});
assert(customCfg.custom_subreddits.length === 1 && customCfg.custom_subreddits[0].name === 'OLED_Wallpapers', 'Custom subreddit validated');
assert(allSources(customCfg).length === 207 && enabledSources(customCfg).some(s => s.id === 'CustomReddit:OLED_Wallpapers'), 'Custom subreddit integrated into enabledSources');
assert(summarizeSourceNames(['A', 'B', 'C', 'D', 'E'], 3) === 'A, B, C (+2)', 'Concise source name summarizer');
assert(describeSourceShort(SOURCE_BY_KEY.get('wallhaven'), null, 'tr').includes('HD/4K'), 'Detailed Turkish source description');
assert(compatibilityNotes({...defaultConfig(), wallhaven: false, openverse: false, picsum: false, win_spotlight: false}).length === 1, 'Empty sources warning');
assert(compatibilityNotes({...defaultConfig(), policy: {...defaultPolicy(), adult: true}}, null, {hasWallhavenKey: false}).length >= 1, 'Wallhaven adult key compatibility note');

// 4. URL validation & provider parsers (Wallhaven, Openverse, Civitai, Booru)
assert(validateHttpsUrl('https://wallhaven.cc/api/v1/search').startsWith('https://'), 'Valid HTTPS passes');
for (const bad of ['http://example.org/a.jpg', 'https://localhost/a.jpg', 'https://127.0.0.1/a.jpg', 'https://user:pass@example.org/a.jpg']) {
    let threw = false;
    try { validateHttpsUrl(bad); } catch { threw = true; }
    assert(threw, `Bad URL must be rejected: ${bad}`);
}

const wh = parseWallhaven({
    id: 'abc123', purity: 'sfw', category: 'people', path: 'https://w.wallhaven.cc/full/ab/wallhaven-abc123.jpg',
    thumbs: {small: 'https://th.wallhaven.cc/small/ab/abc123.jpg', large: 'https://th.wallhaven.cc/lg/ab/abc123.jpg'},
    dimension_x: 3840, dimension_y: 2160, created_at: '2026-01-02 03:04:05',
});
assert(wh.id === 'wh:abc123' && wh.width === 3840 && wh.created_at > 0, 'Wallhaven parser');

const ov = parseOpenverse({
    id: 'ov1', source: 'flickr', title: 'Portrait', url: 'https://example.org/m.jpg',
    thumbnail: 'https://example.org/t.jpg', mature: true, width: 2560, height: 1440,
});
assert(ov.id === 'ov:ov1' && ov.rating === Rating.ADULT, 'Openverse mature parser');

const civ = parseCivitai({
    id: 98765, url: 'https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/abc/width=1920/test.jpeg',
    nsfwLevel: 'Mature', width: 1920, height: 1080, username: 'artist',
    createdAt: '2026-05-01T10:00:00Z', meta: {Model: 'RealVis', prompt: 'portrait photography, studio light'},
});
assert(civ.id === 'civitai:98765' && civ.rating === Rating.ADULT && civ.thumbnail.includes('/width=480/'), 'Civitai parser & thumbnail resize');

let civBlocked = false;
try {
    parseCivitai({
        id: 98766, url: 'https://image.civitai.com/abc/test.jpg',
        nsfwLevel: 'X', width: 1024, height: 1024, meta: {prompt: 'underage character'},
    });
} catch { civBlocked = true; }
assert(civBlocked, 'Civitai underage prompt must be blocked');

const booru = parseBooru('AIBooru', {
    id: 10, rating: 's', tag_string: 'landscape scenic', file_url: 'https://example.org/a.png',
    preview_file_url: 'https://example.org/t.jpg', image_width: 4096, image_height: 2160,
});
assert(booru.rating === Rating.SKETCHY && booru.width === 4096, 'AIBooru parser');

// AIBooru 2-tag limit must NEVER drop rating:e even when query + order are present
const aiTagsAdult = buildBooruTags('AIBooru', {
    ...defaultConfig(),
    query: 'realistic portrait',
    gallery_order: 'source',
    policy: {...defaultPolicy(), safe: false, adult: true},
});
assert(aiTagsAdult.length <= 2 && aiTagsAdult[0] === 'rating:e', `AIBooru must keep rating:e first, got: ${aiTagsAdult.join(' ')}`);

const aiTagsSens = buildBooruTags('AIBooru', {
    ...defaultConfig(),
    query: '',
    gallery_order: 'source',
    policy: {...defaultPolicy(), safe: false, sketchy: true, adult: true},
});
assert(aiTagsSens[0] === '-rating:g', `AIBooru sketchy+adult should send -rating:g, got: ${aiTagsSens.join(' ')}`);

let blockedThrew = false;
try {
    parseBooru('AIBooru', {
        id: 11, rating: 'e', tag_string: 'loli', file_url: 'https://example.org/a.png',
        preview_file_url: 'https://example.org/t.jpg',
    });
} catch { blockedThrew = true; }
assert(blockedThrew, 'Blocked underage tag must throw');
assert(parseDate('2026-05-01T12:00:00Z') > parseDate('2025-05-01T12:00:00Z'), 'Date ordering');

// New keyless SFW parsers: Picsum, iNaturalist, Konachan, Safebooru
const pic = parsePicsum({
    id: '42', author: 'Jane Doe', width: 5000, height: 3333,
    url: 'https://unsplash.com/photos/abc', download_url: 'https://picsum.photos/id/42/5000/3333',
});
assert(pic.id === 'picsum:42' && pic.rating === Rating.SAFE && pic.width === 5000 && pic.thumbnail.includes('/id/42/640/400'), 'Picsum parser');

const inat = parseInaturalist({
    id: 123456,
    created_at: '2026-04-10T08:00:00Z',
    place_guess: 'Yosemite, California',
    taxon: {name: 'Bubo virginianus', preferred_common_name: 'Great Horned Owl', iconic_taxon_name: 'Aves'},
    photos: [{url: 'https://inaturalist-open-data.s3.amazonaws.com/photos/1/square.jpeg', license_code: 'cc-by', original_dimensions: {width: 2048, height: 1365}}],
});
assert(inat.id === 'inat:123456' && inat.rating === Rating.SAFE && inat.image.includes('/original.jpeg') && inat.thumbnail.includes('/medium.jpeg'), 'iNaturalist parser');

const kona = parseKonachan({
    id: 777, rating: 's', tags: 'scenery mountain_sky', width: 3840, height: 2160,
    file_url: 'https://konachan.net/image/abc/777.jpg', preview_url: 'https://konachan.net/data/preview/abc/777.jpg',
    sample_url: 'https://konachan.net/sample/abc/777.jpg', created_at: 1700000000,
});
assert(kona.id === 'konachan:777' && kona.rating === Rating.SAFE && kona.width === 3840, 'Konachan SFW parser');
let konaNonSfwBlocked = false;
try {
    parseKonachan({
        id: 778, rating: 'e', tags: 'scenery', width: 1920, height: 1080,
        file_url: 'https://konachan.net/image/abc/778.jpg', preview_url: 'https://konachan.net/data/preview/abc/778.jpg',
    });
} catch { konaNonSfwBlocked = true; }
assert(konaNonSfwBlocked, 'Konachan parser must fail-closed on non-SFW rating');

const sb = parseSafebooru({
    id: 888, rating: 'safe', tags: 'blue_sky clouds', width: 2560, height: 1440,
    directory: '4000', image: 'abc123.png', change: 1710000000,
});
assert(sb.id === 'safebooru:888' && sb.rating === Rating.SAFE && sb.image.endsWith('/4000/abc123.png') && sb.thumbnail.endsWith('/thumbnail_abc123.jpg'), 'Safebooru parser');

const konaTagsRes = buildBooruTags('Konachan', {...defaultConfig(), query: 'forest', gallery_order: 'resolution'});
assert(konaTagsRes.includes('rating:s') && konaTagsRes.includes('forest') && konaTagsRes.includes('order:mpixels'), `Konachan resolution tags: ${konaTagsRes.join(' ')}`);

// 5. Sorting (resolution, wide desktop preference, recommended relevance & multi-source interleaving)
const sortedRes = sortWallpapers([
    {id: 'a', width: 1920, height: 1080},
    {id: 'b', width: 3840, height: 2160},
    {id: 'c', width: 0, height: 0},
], 'resolution');
assert(sortedRes[0].id === 'b' && sortedRes[2].id === 'c', 'Resolution sort puts highest first and unknown last');

const sortedWide = sortWallpapers([
    {id: 'tiny-banner', width: 400, height: 100},
    {id: 'ultrawide', width: 3440, height: 1440},
    {id: 'hd', width: 1920, height: 1080},
], 'wide');
assert(sortedWide[0].id === 'ultrawide' && sortedWide[2].id === 'tiny-banner', 'Wide sort prioritizes desktop-grade wide wallpapers over tiny banners');

const sortedRec = sortWallpapers([
    {id: 'ov:1', provider: 'Openverse / flickr', title: 'Random icon', tags: ['icon'], width: 320, height: 320},
    {id: 'ov:2', provider: 'Openverse / flickr', title: 'Autumn forest path', tags: ['forest', 'nature'], width: 3840, height: 2160},
    {id: 'wh:1', provider: 'Wallhaven', title: 'Wallhaven · general · 1', tags: null, width: 3840, height: 2160, _serverMatchedQuery: true},
    {id: 'wh:2', provider: 'Wallhaven', title: 'Wallhaven · general · 2', tags: null, width: 2560, height: 1440, _serverMatchedQuery: true},
], 'source', 1, 'forest');
assert(sortedRec[0].id === 'ov:2' && sortedRec[1].id === 'wh:1', `Recommended sort must rank matching 4K first and interleave sources, got: ${sortedRec.map(x => x.id).join(',')}`);

// 5b. Extra adapter parsers (GitHub, Spotlight, Peapix, ArtStation, DeviantArt, Space RSS, Lemmy, Mastodon, Misskey, Danbooru, e621, Gelbooru, Paheal, Philomena, E-Shuushuu, Nekos.moe)
const ghItem = parseGithubTreeItem(SOURCE_BY_KEY.get('gh_walls'), {path: 'nord/mountain-4k.png', size: 250000});
assert(ghItem.image.startsWith('https://raw.githubusercontent.com/dharmx/walls/main/nord/mountain-4k.png') && ghItem.tags.includes('nord'), 'GitHub tree parser');

const spotItem = parseWinSpotlightEntry({
    item: JSON.stringify({ad: {title: 'Alpine Lake', iconHoverText: 'Dolomites, Italy\r\n© Photographer', landscapeImage: {asset: 'https://res.public.onecdn.static.microsoft/x_3840x2160.jpg'}}}),
});
assert(spotItem.width === 3840 && spotItem.height === 2160 && spotItem.rating === Rating.SAFE, 'Windows Spotlight parser');

const pxItem = parsePeapixItem(SOURCE_BY_KEY.get('peapix_spotlight'), {
    title: 'Busan Bridge', fullUrl: 'https://img.peapix.com/a_1920.jpg', thumbUrl: 'https://img.peapix.com/a_640.jpg', pageUrl: 'https://peapix.com/spotlight/1',
});
assert(pxItem.id.startsWith('peapix:') && pxItem.image.endsWith('_1920.jpg'), 'Peapix parser');

const asItem = parseArtStationItem(SOURCE_BY_KEY.get('artstation_trending'), {
    id: 123, hash_id: 'abc', title: 'Cyber City', hide_as_adult: false,
    small_square_cover_url: 'https://cdnb.artstation.com/p/a/20261201090347/small_square/test.jpg', user: {full_name: 'Artist'},
});
assert(asItem.image === 'https://cdnb.artstation.com/p/a/large/test.jpg' && asItem.preview_url === 'https://cdnb.artstation.com/p/a/medium/test.jpg', 'ArtStation parser strips timestamp prefix before /large/ and /medium/');

const rdBackup = parseRedditPost(SOURCE_BY_KEY.get('reddit_wallpaper'), {
    id: 'abc99',
    title: 'Mountain [3840x2160]',
    url_overridden_by_dest: 'https://i.redd.it/deleted404.jpg',
    preview: {
        images: [{
            source: {url: 'https://preview.redd.it/deleted404.jpg?auto=webp&amp;s=123', width: 3840, height: 2160},
            resolutions: [{url: 'https://preview.redd.it/deleted404.jpg?width=640&amp;s=123', width: 640, height: 360}],
        }],
    },
    created_utc: 1710000000,
});
assert(rdBackup.preview_url.startsWith('https://preview.redd.it/deleted404.jpg?auto=webp&s=123') && rdBackup.thumbnail.includes('width=640'), 'Reddit parser preserves full-res preview.redd.it backup for 404 resilience');

let imgurNsfwSkipped = false;
try {
    parseRedditPost(SOURCE_BY_KEY.get('reddit_nsfw_animewallpapernsfw'), {
        id: 'deadimgur',
        title: 'Old purged post',
        url_overridden_by_dest: 'https://i.imgur.com/purged123.jpg',
        over_18: true,
    });
} catch { imgurNsfwSkipped = true; }
assert(imgurNsfwSkipped, 'Reddit parser skips dead May-2023 purged Imgur NSFW URLs');

let deletedSelftextSkipped = false;
try {
    parseRedditPost(SOURCE_BY_KEY.get('reddit_wallpaper'), {
        id: 'del1',
        title: 'Deleted post',
        selftext: '[deleted]',
        url_overridden_by_dest: 'https://i.redd.it/gone.jpg',
    });
} catch { deletedSelftextSkipped = true; }
assert(deletedSelftextSkipped, 'Reddit parser skips [deleted] selftext posts');

assert(isDeletedPlaceholderDims(161, 81, false), 'Imgur 161x81 removed banner flagged as deleted placeholder');
assert(isDeletedPlaceholderDims(130, 60, false), 'Reddit 130x60 deleted stub flagged as deleted placeholder');
assert(!isDeletedPlaceholderDims(1920, 1080, false), 'Real 1080p wallpaper passes placeholder check');
assert(!isDeletedPlaceholderDims(1, 1, true), 'Local files bypass remote placeholder check');
assert(isPermanentDeadError(new Error('HTTP 404')) && isPermanentDeadError(new Error('HTTP 410')) &&
    isPermanentDeadError(new Error('HTTP 404 (Imgur görseli silinmiş)')), 'Permanent 404/410/removed errors classified as dead');
assert(!isPermanentDeadError(new Error('HTTP 429 (12s)')) && !isPermanentDeadError(new Error('İptal edildi')), 'Transient 429/cancel errors not classified as permanently dead');

const aiTags = buildBooruTags('AIBooru', {...defaultConfig(), gallery_order: 'source'});
assert(aiTags.includes('order:id_desc'), `AIBooru default sort uses order:id_desc, got: ${aiTags.join(' ')}`);

const engBuckets = new GalleryEngine(64);
assert(engBuckets.sourceHostBucket(SOURCE_BY_KEY.get('reddit_wallpaper')).throttled === true &&
    engBuckets.sourceHostBucket(SOURCE_BY_KEY.get('reddit_wallpaper')).maxActive === 1, 'Arctic Shift Reddit bucket is throttled to 1 lane');
assert(engBuckets.sourceHostBucket(SOURCE_BY_KEY.get('wallhaven')).throttled === false, 'Wallhaven runs on unthrottled lane');
assert(engBuckets.sourceHostBucket(SOURCE_BY_KEY.get('bsky_photo')).host === 'public.api.bsky.app', 'Bluesky bucket registered');
engBuckets.destroy();

const daItems = parseDeviantArtRss(SOURCE_BY_KEY.get('da_wallpapers'),
    '<item><title>Sunset</title><link>https://www.deviantart.com/a/1</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><media:rating>nonadult</media:rating><media:content url="https://images-wixmp.example.com/a.jpg" width="3840" height="2160"/><media:thumbnail url="https://images-wixmp.example.com/t.jpg"/></item>');
assert(daItems.length === 1 && daItems[0].width === 3840, 'DeviantArt RSS parser');

const spItems = parseSpaceRss(SOURCE_BY_KEY.get('esa_webb'),
    '<item><title>Carina</title><link>https://esawebb.org/images/weic1/</link><description>&lt;img src="https://cdn.esawebb.org/archives/images/news/weic1.jpg"/&gt;</description></item>');
assert(spItems.length === 1 && spItems[0].image.includes('/large/'), 'ESA Space RSS parser');

const lmItem = parseLemmyPost(SOURCE_BY_KEY.get('lemmy_wallpapers'), {
    post: {id: 55, name: 'Glacier [3840x2160]', url: 'https://lemmy.world/pictrs/image/a.png', nsfw: false, published: '2026-12-01T10:00:00Z'},
    creator: {name: 'user1'},
});
assert(lmItem.width === 3840 && lmItem.rating === Rating.SAFE, 'Lemmy parser');

const msItem = parseMastodonStatus(SOURCE_BY_KEY.get('masto_wallpapers'), {
    id: '999', sensitive: false, created_at: '2026-12-01T10:00:00Z',
    tags: [{name: 'wallpaper'}], media_attachments: [{type: 'image', url: 'https://files.mastodon.social/a.png', preview_url: 'https://files.mastodon.social/s.png', meta: {original: {width: 3840, height: 2160}}}],
});
assert(msItem.width === 3840 && msItem.rating === Rating.SAFE, 'Mastodon parser');

const mkItemNote = parseMisskeyNote(SOURCE_BY_KEY.get('misskey_nsfw'), {
    id: 'n1', text: 'Art', tags: ['nsfw', 'art'], createdAt: '2026-12-01T10:00:00Z',
    files: [{type: 'image/jpeg', isSensitive: true, url: 'https://proxy.misskeyusercontent.jp/a.jpg', thumbnailUrl: 'https://proxy.misskeyusercontent.jp/t.jpg', properties: {width: 1920, height: 1080}}],
});
assert(mkItemNote.rating === Rating.ADULT && mkItemNote.width === 1920, 'Misskey parser');

const danPost = parseDanbooruPost(SOURCE_BY_KEY.get('danbooru'), {
    id: 500, rating: 'e', tag_string: 'landscape solo', file_url: 'https://cdn.donmai.us/a.jpg', preview_file_url: 'https://cdn.donmai.us/t.jpg', image_width: 2560, image_height: 1440,
});
assert(danPost.rating === Rating.ADULT && danPost.width === 2560, 'Danbooru parser');

const e6Post = parseE621Post(SOURCE_BY_KEY.get('e621'), {
    id: 600, rating: 'e', flags: {deleted: false}, file: {url: 'https://static1.e621.net/a.png', width: 2000, height: 1200}, preview: {url: 'https://static1.e621.net/t.jpg'}, tags: {general: ['scenery'], artist: ['art1']},
});
assert(e6Post.rating === Rating.ADULT && e6Post.width === 2000, 'e621 parser');

const gbPost = parseGelbooruPost(SOURCE_BY_KEY.get('tbib'), {
    id: 700, rating: 'explicit', directory: '100', image: 'abc.jpg', width: 1920, height: 1080, tags: 'scenery',
});
assert(gbPost.rating === Rating.ADULT && gbPost.image.includes('/images/100/abc.jpg'), 'Gelbooru parser');

const phItems = parsePahealXml(SOURCE_BY_KEY.get('r34_paheal'),
    "<posts><post id='750' file_name='a.png' file_url='https://r34i.paheal-cdn.net/1/2/abc' preview_url='https://r34t.paheal.net/1/2/abc' width='1920' height='1080' tags='scenery art' date='2026-12-01 10:00:00' author='a1'/></posts>");
assert(phItems.length === 1 && phItems[0].rating === Rating.ADULT, 'Rule34 Paheal XML parser');

const derpiPost = parsePhilomenaItem(SOURCE_BY_KEY.get('derpibooru'), {
    id: 800, width: 2560, height: 1440, tags: ['explicit', 'scenery'],
    representations: {full: 'https://derpicdn.net/a.png', small: 'https://derpicdn.net/s.png'},
});
assert(derpiPost.rating === Rating.ADULT && derpiPost.width === 2560, 'Philomena parser');

const eshPost = parseEShuushuuItem(SOURCE_BY_KEY.get('eshuushuu'), {
    image_id: 900, width: 2560, height: 1440, url: 'https://cdn.e-shuushuu.net/fullsize/a.jpg', medium_url: 'https://cdn.e-shuushuu.net/medium/a.jpg',
});
assert(eshPost.rating === Rating.SAFE && eshPost.width === 2560, 'E-Shuushuu parser');

const nmoePost = parseNekosMoeItem(SOURCE_BY_KEY.get('nekos_moe'), {
    id: 'abc123', nsfw: true, tags: ['scenery'], artist: 'art',
});
assert(nmoePost.rating === Rating.ADULT && nmoePost.image === 'https://nekos.moe/image/abc123', 'Nekos.moe parser');

const nbPost = parseNekosBestItem(SOURCE_BY_KEY.get('nekos_best'), {
    url: 'https://nekos.best/api/v2/waifu/sample-123.png', artist_name: 'Artist',
    source_url: 'https://www.pixiv.net/en/artworks/123', dimensions: {width: 1920, height: 1080},
});
assert(nbPost.rating === Rating.SAFE && nbPost.width === 1920, 'Nekos.best parser');

const bskyPost = parseBlueskyFeedPost(SOURCE_BY_KEY.get('bsky_photo'), {
    post: {
        uri: 'at://did:plc:abc/app.bsky.feed.post/xyz123',
        author: {handle: 'photog.bsky.social', displayName: 'Photog'},
        record: {text: 'Sunset over #alps', createdAt: '2026-12-02T10:00:00Z'},
        labels: [],
        embed: {images: [{thumb: 'https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/img1', fullsize: 'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/img1', alt: 'Alpine sunset', aspectRatio: {width: 3840, height: 2160}}]},
    },
});
assert(bskyPost.rating === Rating.SAFE && bskyPost.width === 3840 && bskyPost.tags.includes('alps'), 'Bluesky SFW feed parser');

let bskyAdultBlockedOnSfw = false;
try {
    parseBlueskyFeedPost(SOURCE_BY_KEY.get('bsky_photo'), {
        post: {
            uri: 'at://did:plc:abc/app.bsky.feed.post/xyz999',
            author: {handle: 'a.bsky.social'},
            record: {text: 'test'},
            labels: [{val: 'porn'}],
            embed: {images: [{thumb: 'https://cdn.bsky.app/t', fullsize: 'https://cdn.bsky.app/f'}]},
        },
    });
} catch { bskyAdultBlockedOnSfw = true; }
assert(bskyAdultBlockedOnSfw, 'Bluesky SFW feed must drop adult-labeled posts');

const smkPost = parseSmkItem(SOURCE_BY_KEY.get('smk'), {
    object_number: 'KKS2004-95',
    titles: [{title: 'Valley Landscape', language: 'engelsk'}],
    artist: ['John Marin'],
    image_thumbnail: 'https://iip-thumb.smk.dk/iiif/jp2/test/full/!1024,/0/default.jpg',
    image_iiif_id: 'https://iip.smk.dk/iiif/jp2/test',
    image_width: 5760,
    image_height: 3840,
});
assert(smkPost.rating === Rating.UNKNOWN && smkPost.width === 5760 && smkPost.image.includes('!2560,2560'), 'SMK CC0 museum parser');

const redSingle = parseRedditPost(SOURCE_BY_KEY.get('reddit_wallpaper'), {
    id: 'r1', title: 'Alpine Peak [3840x2160]', url: 'https://i.redd.it/sample123.jpeg',
    over_18: false, subreddit: 'wallpaper', author: 'photog', created_utc: 1764000000,
    permalink: '/r/wallpaper/comments/r1/alpine/',
});
assert(redSingle.width === 3840 && redSingle.height === 2160 && redSingle.rating === Rating.SAFE, 'Reddit single image parser');

// Multi-image expansion across Reddit gallery, Bluesky, Mastodon, Misskey & iNaturalist
const redMultiGallery = parseRedditPostItems(SOURCE_BY_KEY.get('reddit_wallpaper'), {
    id: 'gal1', title: 'Day and Night Pair', is_gallery: true, over_18: false, subreddit: 'wallpaper',
    gallery_data: {items: [{media_id: 'm1', caption: 'Day'}, {media_id: 'm2', caption: 'Night'}]},
    media_metadata: {
        m1: {status: 'valid', e: 'Image', m: 'image/png', s: {x: 3840, y: 2160, u: 'https://preview.redd.it/m1.png?s=1'}},
        m2: {status: 'valid', e: 'Image', m: 'image/jpeg', s: {x: 3840, y: 2160, u: 'https://preview.redd.it/m2.jpg?s=2'}},
    },
});
assert(redMultiGallery.length === 2 && redMultiGallery[0].id === 'reddit:wallpaper:gal1' && redMultiGallery[1].id === 'reddit:wallpaper:gal1#2' &&
    redMultiGallery[0].title.includes('(1/2)') && redMultiGallery[1].title.includes('(2/2)'), 'Reddit gallery expands all slides');

const bskyMulti = parseBlueskyFeedItems(SOURCE_BY_KEY.get('bsky_photo'), {
    post: {
        uri: 'at://did:plc:abc/app.bsky.feed.post/multi1',
        author: {handle: 'p.bsky.social'},
        record: {text: 'Two shots #landscape'},
        labels: [],
        embed: {images: [
            {thumb: 'https://cdn.bsky.app/t1', fullsize: 'https://cdn.bsky.app/f1', aspectRatio: {width: 2000, height: 1200}},
            {thumb: 'https://cdn.bsky.app/t2', fullsize: 'https://cdn.bsky.app/f2', aspectRatio: {width: 2400, height: 1600}},
        ]},
    },
});
assert(bskyMulti.length === 2 && bskyMulti[1].id.endsWith('#2') && bskyMulti[1].width === 2400, 'Bluesky expands multi-image posts');

const mastoMulti = parseMastodonStatusItems(SOURCE_BY_KEY.get('masto_wallpapers'), {
    id: 'm99', sensitive: false, tags: [{name: 'wallpaper'}],
    media_attachments: [
        {type: 'image', url: 'https://files.mastodon.social/1.jpg', preview_url: 'https://files.mastodon.social/t1.jpg', meta: {original: {width: 1920, height: 1080}}},
        {type: 'image', url: 'https://files.mastodon.social/2.jpg', preview_url: 'https://files.mastodon.social/t2.jpg', meta: {original: {width: 2560, height: 1440}}},
    ],
});
assert(mastoMulti.length === 2 && mastoMulti[1].id.endsWith('#2') && mastoMulti[1].width === 2560, 'Mastodon expands multi-image posts');

const misskeyMulti = parseMisskeyNoteItems(SOURCE_BY_KEY.get('misskey_r18'), {
    id: 'mk9', text: 'Set', tags: ['R18'],
    files: [
        {type: 'image/png', isSensitive: true, url: 'https://proxy.misskeyusercontent.jp/1.png', properties: {width: 1600, height: 2200}},
        {type: 'image/png', isSensitive: true, url: 'https://proxy.misskeyusercontent.jp/2.png', properties: {width: 1800, height: 2400}},
    ],
});
assert(misskeyMulti.length === 2 && misskeyMulti[1].id.endsWith('#2') && misskeyMulti[1].width === 1800, 'Misskey expands multi-image notes');

const inatMulti = parseInaturalistItems({
    id: 555,
    taxon: {preferred_common_name: 'Red Fox'},
    photos: [
        {url: 'https://inaturalist-open-data.s3.amazonaws.com/photos/1/square.jpg', original_dimensions: {width: 2048, height: 1365}},
        {url: 'https://inaturalist-open-data.s3.amazonaws.com/photos/2/square.jpg', original_dimensions: {width: 2048, height: 1536}},
    ],
});
assert(inatMulti.length === 2 && inatMulti[1].id === 'inat:555#2' && inatMulti[1].title.includes('(2/2)'), 'iNaturalist expands multi-photo observations');

const redGallery = parseRedditPost(SOURCE_BY_KEY.get('reddit_nsfw_ecchi'), {
    id: 'r2', title: 'Art Set', is_gallery: true, over_18: true, subreddit: 'ecchi',
    gallery_data: {items: [{media_id: 'galimg1'}]},
    media_metadata: {galimg1: {status: 'valid', e: 'Image', m: 'image/png', s: {x: 2560, y: 1440, u: 'https://preview.redd.it/galimg1.png?auto=webp'}}},
});
assert(redGallery.rating === Rating.ADULT && redGallery.image === 'https://i.redd.it/galimg1.png' && redGallery.width === 2560, 'Reddit gallery & NSFW parser');

let redBlocked = false;
try {
    parseRedditPost(SOURCE_BY_KEY.get('reddit_nsfw_ecchi'), {
        id: 'r3', title: 'lolicon art', url: 'https://i.redd.it/bad.jpg', over_18: true, subreddit: 'ecchi',
    });
} catch { redBlocked = true; }
assert(redBlocked, 'Reddit NSFW blocked-tag safety guard');

// 5c. DiscoveryMemory (compact persistence, session-frozen stability, unseen priority, affinity, RAM-only sensitive isolation) + MD5 mirror dedupe
const memTmp = GLib.dir_make_tmp('duvar-mem-test-XXXXXX');
const prevDataHome = GLib.getenv('XDG_DATA_HOME');
GLib.setenv('XDG_DATA_HOME', memTmp, true);
try {
    const mem = new DiscoveryMemory(5120, false);
    const seenSfw = {id: 'wh:seen1', provider: 'Wallhaven', title: 'Forest', tags: ['forest', 'mountain'], width: 3840, height: 2160, rating: Rating.SAFE, image: 'https://example.org/1.jpg'};
    const unseenSfw = {id: 'wh:fresh1', provider: 'Wallhaven', title: 'Alpine', tags: ['forest', 'mountain'], width: 3840, height: 2160, rating: Rating.SAFE, image: 'https://example.org/2.jpg'};
    const sensItem = {id: 'dan:adult1', provider: 'Danbooru', title: 'Adult', tags: ['art'], width: 1920, height: 1080, rating: Rating.ADULT, image: 'https://example.org/3.jpg'};
    mem.beginBrowseSession();
    mem.recordSeen(seenSfw, 1_700_000_000);
    // During the SAME browse session, newly seen card must NOT lose novelty mid-scroll
    assert(mem.noveltyDelta(seenSfw.id, 1_700_000_005) === 28 && !mem.hasSeenBeforeSession(seenSfw.id), 'Session-frozen novelty prevents mid-scroll card reshuffling');
    const engagedFresh = {id: 'wh:engaged1', provider: 'Wallhaven', title: 'Peak', tags: ['mountain'], width: 3840, height: 2160, rating: Rating.SAFE, image: 'https://example.org/4.jpg'};
    mem.recordEngagement(engagedFresh, SeenFlag.OPENED, 2, 1_700_000_006);
    assert(!mem.hasSeenBeforeSession(engagedFresh.id), 'Newly engaged item stays in _sessionNewKeys until next beginBrowseSession()');
    // Starting next browse session activates full seen-decay penalty
    mem.beginBrowseSession();
    assert(mem.hasSeenBeforeSession(engagedFresh.id), 'Engaged item becomes seen-before-session after beginBrowseSession()');
    mem.recordSeen(sensItem, 1_700_000_000);
    mem.recordEngagement(seenSfw, SeenFlag.APPLIED, 8, 1_700_000_010);
    mem.flush(true);
    assert(mem.noveltyDelta(unseenSfw.id, 1_700_000_020) > mem.noveltyDelta(seenSfw.id, 1_700_000_020), 'Unseen item gets higher novelty score than previously seen item');
    assert(mem.affinityBonus(unseenSfw) > 0, 'Local affinity boosts matching provider/tags/aspect');
    const rankedWithMem = sortWallpapers([seenSfw, unseenSfw], 'source', 1, '', {memory: mem, nowSec: 1_700_000_020, display: {width: 2560, height: 1440, ratio: 16 / 9}});
    assert(rankedWithMem[0].id === 'wh:fresh1', 'Recommended sort places unseen matching wallpaper ahead of already-seen');
    const hiddenSeen = sortWallpapers([seenSfw, unseenSfw], 'source', 1, '', {memory: mem, hideSeen: true, nowSec: 1_700_000_020});
    assert(hiddenSeen.length === 1 && hiddenSeen[0].id === 'wh:fresh1', 'hideSeen hides previously seen wallpapers');

    // Cross-mirror MD5 hash deduplication (e.g., TBIB vs another mirror hosting the exact same MD5 file)
    const mirrorHash = 'aa4e3855a48b8cd04bb10843e7a527e7';
    assert(contentHashFingerprint({image: `https://tbib.org/images/1/${mirrorHash}.jpg`}) === `md5:${mirrorHash}`, 'MD5 fingerprint extracted');
    const mirrorDeduped = dedupeWallpapers([
        {id: 'tbib:1', provider: 'TBIB', image: `https://tbib.org/images/1/${mirrorHash}.jpg`, width: 2892, height: 4096},
        {id: 'other:1', provider: 'XBooru', image: `https://img.xbooru.com/images/1/${mirrorHash}.jpg`, width: 2892, height: 4096},
    ]);
    assert(mirrorDeduped.length === 1, 'Mirror posts sharing identical MD5 hash are deduplicated across providers');

    // Reload from disk: SFW persists, sensitive stayed RAM-only when remember_sensitive=false
    const memReloaded = new DiscoveryMemory(5120, false);
    assert(memReloaded.hasSeen(seenSfw.id), 'SFW seen record persists cleanly on disk');
    assert(!memReloaded.hasSeen(sensItem.id), 'Sensitive seen record never leaks to disk when remember_sensitive is false');
    memReloaded.clearAll();

    // Cross-source dedupe removes identical canonical URLs across different remote providers
    const deduped = dedupeWallpapers([
        {id: 'a:1', provider: 'Wallhaven', image: 'https://cdn.example.org/pic.jpg?w=1920'},
        {id: 'b:2', provider: 'Openverse', image: 'https://cdn.example.org/pic.jpg?w=1280'},
        {id: 'c:3', provider: 'Picsum', image: 'https://cdn.example.org/other.jpg'},
    ]);
    assert(deduped.length === 2, `Cross-source dedupe expected 2, got ${deduped.length}`);
} finally {
    if (prevDataHome) GLib.setenv('XDG_DATA_HOME', prevDataHome, true);
    else GLib.unsetenv('XDG_DATA_HOME');
    GLib.spawn_command_line_sync(`rm -rf ${GLib.shell_quote(memTmp)}`);
}

// 6. Trash & restore preserves bytes and refuses overwrite
const tmpDir = GLib.dir_make_tmp('duvar-trash-test-XXXXXX');
const tmpFile = GLib.build_filenamev([tmpDir, 'sample.png']);
GLib.file_set_contents(tmpFile, 'duvar-test-bytes');
const tok = trashFile(tmpFile);
assert(!GLib.file_test(tmpFile, GLib.FileTest.EXISTS), 'Trashed file removed from original path');
restoreTrashedFile(tok);
const [, restoredBytes] = GLib.file_get_contents(tmpFile);
assert(new TextDecoder().decode(restoredBytes) === 'duvar-test-bytes', 'Restored bytes match');
GLib.unlink(tmpFile);
GLib.rmdir(tmpDir);

// 7. Async recursive local folder indexer test (subfolders + sort-before-slice)
const localRoot = GLib.dir_make_tmp('duvar-local-idx-XXXXXX');
const subDir = GLib.build_filenamev([localRoot, 'Portraits']);
GLib.mkdir_with_parents(subDir, 0o700);
// Minimal valid 1x1 PNG bytes
const TINY_PNG = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
    0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54,
    0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00,
    0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
]);
const f1 = GLib.build_filenamev([localRoot, 'root.png']);
const f2 = GLib.build_filenamev([subDir, 'nested.png']);
GLib.file_set_contents(f1, TINY_PNG);
GLib.file_set_contents(f2, TINY_PNG);

const loop = new GLib.MainLoop(null, false);
let asyncErr = null;
(async () => {
    try {
        const eng = new GalleryEngine(128);
        const localCfg = {...defaultConfig(), local: true, local_directory: localRoot};
        const res = await eng.search('Yerel', localCfg, 1, '', null);
        assert(res.items.length === 2, `Expected 2 local items (recursive), got ${res.items.length}`);
        assert(res.items.some(i => i.title === 'Portraits/nested.png'), 'Subfolder image discovered with relative folder title');
        assert(res.items.every(i => i.width === 1 && i.height === 1), 'Local image dimensions extracted');
        eng.destroy();
    } catch (e) {
        asyncErr = e;
    } finally {
        GLib.unlink(f1);
        GLib.unlink(f2);
        GLib.rmdir(subDir);
        GLib.rmdir(localRoot);
        loop.quit();
    }
})();
loop.run();
if (asyncErr) throw asyncErr;

// 8. All 10 locales parity, strict nested structure (ZERO dotted keys!), placeholders, zero raw '&', and live createI18n() lookup
const decoder = new TextDecoder('utf-8');
const flatten = (obj, prefix = '', lang = '') => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        assert(!k.includes('.'), `Forbidden flat dotted key "${k}" in locales/${lang || 'tr'}.json (must be nested object!)`);
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flatten(v, key, lang));
        else {
            assert(prefix.length > 0, `Top-level non-section scalar key "${k}" in locales/${lang || 'tr'}.json`);
            out[key] = String(v);
        }
    }
    return out;
};
const rootDir = GLib.get_current_dir();
const trFlat = flatten(JSON.parse(decoder.decode(GLib.file_get_contents(`${rootDir}/locales/tr.json`)[1])), '', 'tr');
const trKeys = Object.keys(trFlat).sort();
assert(SUPPORTED_LANGUAGES.length === 10 && SUPPORTED_LANGUAGES[0] === 'tr', '10 languages with tr default');
const i18nByLang = new Map();
for (const lang of SUPPORTED_LANGUAGES) {
    const [ok, bytes] = GLib.file_get_contents(`${rootDir}/locales/${lang}.json`);
    assert(ok, `Locale ${lang} readable`);
    const flat = flatten(JSON.parse(decoder.decode(bytes)), '', lang);
    assert(Object.keys(flat).length === trKeys.length, `Locale ${lang} key count matches tr (${trKeys.length})`);
    const runtimeI18n = createI18n(rootDir, {
        settings_schema: {has_key: key => key === 'ui-language'},
        get_string: () => lang,
    });
    assert(runtimeI18n.lang() === lang, `createI18n resolved lang ${runtimeI18n.lang()}, expected ${lang}`);
    i18nByLang.set(lang, runtimeI18n);
    for (const k of trKeys) {
        const val = flat[k];
        assert(typeof val === 'string' && val.length > 0, `Empty key ${lang}:${k}`);
        assert(!val.includes('&'), `Raw & forbidden in ${lang}:${k}`);
        const phTr = [...trFlat[k].matchAll(/\{[a-z_]+\}/g)].map(m => m[0]).sort().join(',');
        const phVal = [...val.matchAll(/\{[a-z_]+\}/g)].map(m => m[0]).sort().join(',');
        assert(phTr === phVal, `Placeholder mismatch in ${lang}:${k}: ${phTr} vs ${phVal}`);
        const resolved = runtimeI18n.t(k);
        assert(resolved !== k && resolved.length > 0, `Runtime createI18n() failed to resolve ${lang}:${k}`);
    }
}

// 9. Automated GNOME 51 Adwaita + bundled icon audit & live runtime i18n check across all extension JS files
const iconTheme = Gtk.IconTheme.new();
iconTheme.set_theme_name('Adwaita');
iconTheme.add_search_path('/usr/share/icons');
iconTheme.add_search_path(`${rootDir}/extension/icons`);
const jsFiles = [];
const walkJs = dirPath => {
    const gdir = Gio.File.new_for_path(dirPath);
    const en = gdir.enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
    let info;
    while ((info = en.next_file(null)) !== null) {
        const name = info.get_name();
        const full = GLib.build_filenamev([dirPath, name]);
        if (info.get_file_type() === Gio.FileType.DIRECTORY) walkJs(full);
        else if (name.endsWith('.js')) jsFiles.push(full);
    }
    en.close(null);
};
walkJs(`${rootDir}/extension`);
const checkedIcons = new Set();
const checkedTKeys = new Set();
for (const f of jsFiles) {
    const txt = decoder.decode(GLib.file_get_contents(f)[1]);
    for (const m of txt.matchAll(/['"]([a-z0-9-]+-symbolic|io\.github\.mo4tal\.Duvar)['"]/g)) {
        const iconName = m[1];
        checkedIcons.add(iconName);
        assert(iconTheme.has_icon(iconName), `Missing icon in GNOME 51 Adwaita + bundled icons: ${iconName} (${f})`);
    }
    for (const m of txt.matchAll(/\bt\(\s*['"]([a-z0-9_]+\.[a-z0-9_]+)['"]/g)) {
        const key = m[1];
        checkedTKeys.add(key);
        assert(Object.prototype.hasOwnProperty.call(trFlat, key), `Missing i18n key in locales/tr.json: ${key} (${f})`);
        for (const [lang, rt] of i18nByLang.entries()) {
            const res = rt.t(key);
            assert(res !== key && !/\b(?:sources|explore|about|common|settings|filters|downloads|lightbox|palette)\.[a-z0-9_]+/.test(res),
                `Runtime i18n unresolved for ${lang}:${key} -> ${res} (${f})`);
        }
    }
}

// 10. Regression tests: header dimension parsing, SAFE blocked-tag guard, dHash dedupe & schema_version=3 persistence
{
    // PNG header (161x81 Imgur removed stub vs 1920x1080 wallpaper)
    const mkPngHdr = (w, h) => {
        const b = new Uint8Array(24);
        b.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 0);
        b[16] = (w >>> 24) & 0xff; b[17] = (w >>> 16) & 0xff; b[18] = (w >>> 8) & 0xff; b[19] = w & 0xff;
        b[20] = (h >>> 24) & 0xff; b[21] = (h >>> 16) & 0xff; b[22] = (h >>> 8) & 0xff; b[23] = h & 0xff;
        return b;
    };
    const stubPng = readImageHeaderDims(mkPngHdr(161, 81));
    assert(stubPng && stubPng.width === 161 && stubPng.height === 81, 'PNG header dims 161x81');
    assert(isDeletedPlaceholderDims(stubPng.width, stubPng.height, false), '161x81 PNG detected as placeholder before upscaling');
    const hdPng = readImageHeaderDims(mkPngHdr(1920, 1080));
    assert(hdPng && hdPng.width === 1920 && hdPng.height === 1080 && !isDeletedPlaceholderDims(hdPng.width, hdPng.height, false), '1920x1080 PNG passes');

    // JPEG SOF0 header (130x60 Reddit stub)
    const jpgStub = new Uint8Array([0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x11, 0x08, 0x00, 0x3C, 0x00, 0x82, 0x03, 0x01, 0x11, 0x00, 0x00]);
    const stubJpg = readImageHeaderDims(jpgStub);
    assert(stubJpg && stubJpg.width === 130 && stubJpg.height === 60 && isDeletedPlaceholderDims(stubJpg.width, stubJpg.height, false), '130x60 JPEG stub detected');

    // GIF header (100x50)
    const gifStub = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 100, 0, 50, 0]);
    const gDims = readImageHeaderDims(gifStub);
    assert(gDims && gDims.width === 100 && gDims.height === 50, 'GIF header dims');

    // SAFE items must still obey BLOCKED_TAGS
    assert(!protectExtraItem({rating: Rating.SAFE, title: 'cute loli wallpaper', tags: ['wallpaper']}), 'protectExtraItem blocks unsafe keywords even on SAFE rating');
    assert(protectExtraItem({rating: Rating.SAFE, title: 'Alpine sunrise', tags: ['mountains']}), 'protectExtraItem allows clean SAFE item');

    // LocalInventoryIndex.replaceAll must not double-insert dHash buckets on duplicate paths
    const inv = new LocalInventoryIndex();
    inv.replaceAll([
        {path: '/tmp/a.jpg', width: 1920, height: 1080, dhash64: '0123456789abcdef'},
        {path: '/tmp/a.jpg', remoteId: 'wh:abc123', dhash64: '0123456789abcdef'},
    ]);
    for (let i = 0; i < 4; i++) {
        for (const arr of inv._dhashBuckets[i].values())
            assert(arr.length === 1, `Expected 1 entry in dHash bucket ${i}, got ${arr.length}`);
    }

    // Config persistence round-trip with schema_version=3 (must remain writable across restarts)
    const prevXdgCfg = GLib.getenv('XDG_CONFIG_HOME');
    const tmpCfgDir = GLib.dir_make_tmp('duvar-cfg-unit-XXXXXX');
    try {
        GLib.setenv('XDG_CONFIG_HOME', tmpCfgDir, true);
        const c1 = defaultConfig();
        c1.query = 'alps';
        c1.policy.adult = true;
        c1.policy.sensitive_topics = ['s003'];
        c1.remember_sensitive = false;
        assert(saveConfig(c1), 'First saveConfig succeeds');
        const c2 = loadConfig();
        assert(isConfigWritable(), 'schema_version=3 config remains writable after reload');
        assert(c2.query === 'alps', 'Saved query persisted across reload');
        assert(c2.policy.adult === false && c2.policy.sensitive_topics.length === 0, 'Fail-closed persistentConfig strips sensitive flags & topics when remember_sensitive is off');
        c2.query = 'aurora';
        assert(saveConfig(c2), 'Second saveConfig succeeds after reload');
        const c3 = loadConfig();
        assert(c3.query === 'aurora', 'Second mutation persisted');

        // Future schema_version > CURRENT_SCHEMA_VERSION locks writes cleanly
        const prefPath = GLib.build_filenamev([tmpCfgDir, 'duvar', 'preferences.json']);
        GLib.file_set_contents(prefPath, JSON.stringify({schema_version: 99, query: 'future'}));
        loadConfig();
        assert(!isConfigWritable(), 'Future schema_version=99 sets configWritable=false');
    } finally {
        if (prevXdgCfg) GLib.setenv('XDG_CONFIG_HOME', prevXdgCfg, true);
        else GLib.unsetenv('XDG_CONFIG_HOME');
        try { GLib.spawn_command_line_sync(`rm -rf "${tmpCfgDir}"`); } catch {}
    }

    // Budgeted filterAliveItems preserves unprobed items cleanly when wall-clock budget expires
    {
        const eng = new GalleryEngine(64);
        let probeCalls = 0;
        eng.probeImageAlive = async () => {
            probeCalls++;
            await new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => { r(); return GLib.SOURCE_REMOVE; }));
            return true;
        };
        const sample = Array.from({length: 12}, (_, idx) => ({
            id: `alive:${idx}`,
            image: `https://example.org/${idx}.jpg`,
            local: false,
        }));
        const out = await eng.filterAliveItems(sample, null, 2, 50);
        assert(out.length === 12, `Budgeted filterAliveItems expected 12 preserved items, got ${out.length}`);
        assert(probeCalls < 12, `Expected wall-clock budget to skip remaining probes (called ${probeCalls}/12)`);
        eng.destroy();
    }

    // 10. Pro Canvas crop math, 8-handle aspect lock, magnetic snap & real GdkPixbuf export
    {
        const maxR = computeAspectCropRect(3840, 2160, 16 / 9, 'max');
        assert(Math.abs(maxR.w - 1) < 1e-6 && Math.abs(maxR.h - 1) < 1e-6, '16:9 image fits 16:9 max crop 100%');

        const portR = computeAspectCropRect(1200, 2000, 16 / 9, 'top');
        assert(Math.abs(portR.w - 1) < 1e-6 && portR.y > 0 && portR.y < 0.35, 'Top-focus preset shifts crop near upper third');

        const pxR = computeAspectCropRect(3840, 2160, 16 / 9, 'pixel1to1', 1920, 1080);
        assert(Math.abs(pxR.w - 0.5) < 1e-6 && Math.abs(pxR.h - 0.5) < 1e-6, '1:1 pixel preset extracts exact 1920x1080 from 4K');

        const moved = moveCropRect({x: 0.245, y: 0.245, w: 0.5, h: 0.5}, 0.004, 0.004, 0.012);
        assert(moved.snapX === 0.5 && moved.snapY === 0.5 && Math.abs(moved.rect.x - 0.25) < 1e-6, 'Magnetic center snap locks X and Y');

        for (const h of ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w']) {
            const resized = resizeCropRect({x: 0.2, y: 0.2, w: 0.5, h: 0.5}, h, -0.08, 0.06, 3000, 2000, 16 / 9);
            const effAspect = (resized.w * 3000) / (resized.h * 2000);
            assert(Math.abs(effAspect - 16 / 9) < 0.02, `Handle ${h} must preserve 16:9 aspect (got ${effAspect})`);
            assert(resized.x >= 0 && resized.y >= 0 && resized.x + resized.w <= 1.0001 && resized.y + resized.h <= 1.0001, `Handle ${h} stays within [0..1]`);
        }

        const telSuper = cropQualityTelemetry({x: 0, y: 0, w: 1, h: 1}, 3840, 2160, 1920, 1080);
        assert(telSuper.quality === 'super' && telSuper.scaleRatio === 2, '4K->1080p telemetry reports super');
        const telUp = cropQualityTelemetry({x: 0, y: 0, w: 0.25, h: 0.25}, 1920, 1080, 1920, 1080);
        assert(telUp.quality === 'upscale', 'Quarter-HD->1080p telemetry reports upscale');

        const srcPb = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 800, 600);
        const rotPb = applyPixbufTransforms(srcPb, {rotation: 90, flipH: true, flipV: false});
        assert(rotPb.get_width() === 600 && rotPb.get_height() === 800, '90deg rotation swaps dimensions');

        const outScreen = renderCroppedPixbuf(srcPb, {
            rotation: 0,
            cropRect: {x: 0.1, y: 0.1, w: 0.8, h: 0.6},
            targetW: 640,
            targetH: 360,
            outputMode: 'screen',
        });
        assert(outScreen.width === 640 && outScreen.height === 360, 'Screen mode outputs exact target resolution');

        const outNative = renderCroppedPixbuf(srcPb, {
            rotation: 0,
            cropRect: {x: 0, y: 0, w: 0.5, h: 0.5},
            targetW: 1920,
            targetH: 1080,
            outputMode: 'native',
        });
        assert(outNative.width === 400 && outNative.height === 300, 'Native mode preserves exact cropped pixel dimensions');
    }
}

console.log(`PASS: gallery-unit.js (${trKeys.length} keys × 10 locales live-resolved, ${checkedTKeys.size} UI t() calls, 200 topics, 206 sources + custom Reddit, 5 GB DiscoveryMemory, recursive local index, Pro Canvas crop & pixbuf export, ${checkedIcons.size} unique icons verified)`);
