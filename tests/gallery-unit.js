// Pure-GJS unit tests covering catalog, fail-closed policy, 17-source registry,
// provider parsers (incl. Picsum, iNaturalist, Konachan, Safebooru, Civitai & Booru),
// smart relevance + multi-source sorting, async recursive local indexer,
// URL validation, trash/restore, all 10 locales, and GNOME 51 icon verification.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {allTopics, catalogAccepts, selectedTopicQueryTerms, topicSearchKey} from '../extension/gallery/catalog.js';
import {
    APP_VERSION, compatibilityNotes, defaultConfig, defaultPolicy, enabledSources,
    persistentConfig, policyAccepts, Rating, sortWallpapers, SOURCES,
    validateConfig, wallhavenPurity,
} from '../extension/gallery/model.js';
import {
    buildBooruTags, GalleryEngine, parseBooru, parseCivitai, parseDate,
    parseInaturalist, parseKonachan, parseOpenverse, parsePicsum, parseSafebooru,
    parseWallhaven, validateHttpsUrl,
} from '../extension/gallery/providers.js';
import {restoreTrashedFile, trashFile} from '../extension/gallery/store.js';
import {SUPPORTED_LANGUAGES} from '../extension/i18n.js';

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

assert(APP_VERSION === '0.10.0', `Expected APP_VERSION 0.10.0, got ${APP_VERSION}`);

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
const validated = validateConfig({local_directory: 'relative/path', cache_mib: 99999, wallhaven_top_range: 'bad'});
assert(validated.local_directory === '' && validated.cache_mib === 1024 && validated.wallhaven_top_range === '1M', 'Config validation clamps & rejects invalid values');

// 3. 17-source registry & compatibility notes
assert(SOURCES.length === 17, `Expected 17 sources registered, got ${SOURCES.length}`);
assert(new Set(SOURCES.map(s => s.id)).size === 17, 'Unique source IDs');
assert(SOURCES.some(s => s.id === 'Civitai' && s.nsfwCapable && s.anonymous), 'Civitai registered');
for (const id of ['Picsum', 'iNaturalist', 'Konachan', 'Safebooru'])
    assert(SOURCES.some(s => s.id === id && s.anonymous && !s.nsfwCapable), `${id} SFW keyless source registered`);
assert(enabledSources(defaultConfig()).length === 3, 'Default enabled sources: Wallhaven + Openverse + Picsum');
assert(compatibilityNotes({...defaultConfig(), wallhaven: false, openverse: false, picsum: false}).length === 1, 'Empty sources warning');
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

// 8. All 10 locales parity, placeholders, zero raw '&', and zero missing t('...') keys
const decoder = new TextDecoder('utf-8');
const flatten = (obj, prefix = '') => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object') Object.assign(out, flatten(v, key));
        else out[key] = String(v);
    }
    return out;
};
const rootDir = GLib.get_current_dir();
const trFlat = flatten(JSON.parse(decoder.decode(GLib.file_get_contents(`${rootDir}/locales/tr.json`)[1])));
const trKeys = Object.keys(trFlat).sort();
assert(SUPPORTED_LANGUAGES.length === 10 && SUPPORTED_LANGUAGES[0] === 'tr', '10 languages with tr default');
for (const lang of SUPPORTED_LANGUAGES) {
    const [ok, bytes] = GLib.file_get_contents(`${rootDir}/locales/${lang}.json`);
    assert(ok, `Locale ${lang} readable`);
    const flat = flatten(JSON.parse(decoder.decode(bytes)));
    assert(Object.keys(flat).length === trKeys.length, `Locale ${lang} key count matches tr (${trKeys.length})`);
    for (const k of trKeys) {
        const val = flat[k];
        assert(typeof val === 'string' && val.length > 0, `Empty key ${lang}:${k}`);
        assert(!val.includes('&'), `Raw & forbidden in ${lang}:${k}`);
        const phTr = [...trFlat[k].matchAll(/\{[a-z_]+\}/g)].map(m => m[0]).sort().join(',');
        const phVal = [...val.matchAll(/\{[a-z_]+\}/g)].map(m => m[0]).sort().join(',');
        assert(phTr === phVal, `Placeholder mismatch in ${lang}:${k}: ${phTr} vs ${phVal}`);
    }
}

// 9. Automated GNOME 51 Adwaita + bundled icon audit across all extension JS files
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
for (const f of jsFiles) {
    const txt = decoder.decode(GLib.file_get_contents(f)[1]);
    for (const m of txt.matchAll(/['"]([a-z0-9-]+-symbolic|io\.github\.mo4tal\.Duvar)['"]/g)) {
        const iconName = m[1];
        checkedIcons.add(iconName);
        assert(iconTheme.has_icon(iconName), `Missing icon in GNOME 51 Adwaita + bundled icons: ${iconName} (${f})`);
    }
    for (const m of txt.matchAll(/\bt\(\s*['"]([a-z0-9_]+\.[a-z0-9_]+)['"]/g)) {
        const key = m[1];
        assert(Object.prototype.hasOwnProperty.call(trFlat, key), `Missing i18n key in locales/tr.json: ${key} (${f})`);
    }
}

console.log(`PASS: gallery-unit.js (${trKeys.length} keys × 10 locales, 200 topics, 17 sources, recursive local index, ${checkedIcons.size} unique icons verified)`);
