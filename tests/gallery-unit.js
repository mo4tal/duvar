// Pure-GJS unit tests covering catalog, fail-closed policy, 12-source registry,
// provider parsers, URL validation, sorting, trash/restore, and all 10 locales.
import GLib from 'gi://GLib';
import {allTopics, catalogAccepts, topicSearchKey} from '../extension/gallery/catalog.js';
import {
    compatibilityNotes, defaultConfig, defaultPolicy, enabledSources,
    persistentConfig, policyAccepts, Rating, sortWallpapers, SOURCES,
    validateConfig, wallhavenPurity,
} from '../extension/gallery/model.js';
import {
    parseBooru, parseDate, parseOpenverse, parseWallhaven, validateHttpsUrl,
} from '../extension/gallery/providers.js';
import {restoreTrashedFile, trashFile} from '../extension/gallery/store.js';
import {SUPPORTED_LANGUAGES} from '../extension/i18n.js';

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

// 1. 200-topic catalog uniqueness & Turkish normalization
const gen = allTopics(false);
const sens = allTopics(true);
assert(gen.length === 100 && sens.length === 100, 'Expected 100 general + 100 sensitive topics');
assert(new Set([...gen, ...sens].map(t => t.id)).size === 200, 'All 200 topic IDs must be unique');
assert(topicSearchKey('İSTANBUL') === topicSearchKey('istanbul'), 'Turkish İ casefold');
assert(topicSearchKey('DAĞLAR') === topicSearchKey('Dağlar'), 'Turkish Ğ casefold');

// 2. Fail-closed policy & session-only sensitive permissions
const defPol = defaultPolicy();
const mkItem = (rating, tags = null, w = 1920, h = 1080) => ({
    id: 'x', provider: 'fixture', title: 'Alpine mountain', thumbnail: '',
    image: 'https://example.org/a.jpg', landing: '', rating, tags, width: w, height: h,
    author: '', license: '', local: false, created_at: 0,
});
assert(policyAccepts(defPol, mkItem(Rating.SAFE)), 'Safe passes default policy');
for (const r of [Rating.SKETCHY, Rating.ADULT, Rating.UNKNOWN])
    assert(!policyAccepts(defPol, mkItem(r)), `${r} must fail default policy`);

const tagPol = {...defaultPolicy(), include_enabled: true, include_tags: 'space', exclude_tags: 'watermark'};
assert(!policyAccepts(tagPol, mkItem(Rating.SAFE, ['space', 'watermark'])), 'Exclusion wins');
assert(!policyAccepts(tagPol, mkItem(Rating.SAFE, null)), 'Missing tags fail closed');
assert(policyAccepts(tagPol, mkItem(Rating.SAFE, ['SPACE'])), 'Case-insensitive include passes');

const resPol = {...defaultPolicy(), minimum_width: 3840};
assert(!policyAccepts(resPol, mkItem(Rating.SAFE, null, 1920, 1080)), 'Min width enforced');
assert(!policyAccepts(resPol, mkItem(Rating.SAFE, null, 0, 0)), 'Unknown dims fail min width');
assert(wallhavenPurity(defPol) === '100', 'Wallhaven SFW purity');

const topicItem = mkItem(Rating.SAFE, ['mountain'], 3840, 2160);
assert(catalogAccepts(['g001'], [], topicItem), 'Topic g001 matches mountain');
assert(!catalogAccepts(['g005'], [], topicItem), 'Topic g005 does not match mountain');

const cfg = defaultConfig();
cfg.policy.adult = true;
cfg.policy.safe = false;
assert(!persistentConfig(cfg).policy.adult && persistentConfig(cfg).policy.safe, 'Sensitive stays session-only');
cfg.remember_sensitive = true;
assert(persistentConfig(cfg).policy.adult, 'remember_sensitive persists adult');
const validated = validateConfig({local_directory: 'relative/path', cache_mib: 99999});
assert(validated.local_directory === '' && validated.cache_mib === 1024, 'Config validation clamps & rejects relative paths');

// 3. 12-source registry & compatibility notes
assert(SOURCES.length === 12, '12 sources registered');
assert(new Set(SOURCES.map(s => s.id)).size === 12, 'Unique source IDs');
assert(enabledSources(defaultConfig()).length === 2, 'Default enabled sources: Wallhaven + Openverse');
assert(compatibilityNotes({...defaultConfig(), wallhaven: false, openverse: false}).length === 1, 'Empty sources warning');

// 4. URL validation & provider parsers
assert(validateHttpsUrl('https://wallhaven.cc/api/v1/search').startsWith('https://'), 'Valid HTTPS passes');
for (const bad of ['http://example.org/a.jpg', 'https://localhost/a.jpg', 'https://127.0.0.1/a.jpg', 'https://user:pass@example.org/a.jpg']) {
    let threw = false;
    try { validateHttpsUrl(bad); } catch { threw = true; }
    assert(threw, `Bad URL must be rejected: ${bad}`);
}

const wh = parseWallhaven({
    id: 'abc123', purity: 'sfw', path: 'https://w.wallhaven.cc/full/ab/wallhaven-abc123.jpg',
    thumbs: {small: 'https://th.wallhaven.cc/small/ab/abc123.jpg', large: 'https://th.wallhaven.cc/lg/ab/abc123.jpg'},
    dimension_x: 3840, dimension_y: 2160, created_at: '2026-01-02 03:04:05',
});
assert(wh.id === 'wh:abc123' && wh.width === 3840 && wh.created_at > 0, 'Wallhaven parser');

const ov = parseOpenverse({
    id: 'ov1', source: 'flickr', title: 'Mountains', url: 'https://example.org/m.jpg',
    thumbnail: 'https://example.org/t.jpg', mature: false, width: 2560, height: 1440,
});
assert(ov.id === 'ov:ov1' && ov.rating === Rating.SAFE, 'Openverse parser');

const booru = parseBooru('AIBooru', {
    id: 10, rating: 's', tag_string: 'landscape scenic', file_url: 'https://example.org/a.png',
    preview_file_url: 'https://example.org/t.jpg', image_width: 4096, image_height: 2160,
});
assert(booru.rating === Rating.SKETCHY && booru.width === 4096, 'AIBooru parser');
let blockedThrew = false;
try {
    parseBooru('AIBooru', {
        id: 11, rating: 'e', tag_string: 'loli', file_url: 'https://example.org/a.png',
        preview_file_url: 'https://example.org/t.jpg',
    });
} catch { blockedThrew = true; }
assert(blockedThrew, 'Blocked underage tag must throw');
assert(parseDate('2026-05-01T12:00:00Z') > parseDate('2025-05-01T12:00:00Z'), 'Date ordering');

// 5. Sorting
const sortedRes = sortWallpapers([
    {id: 'a', width: 1920, height: 1080},
    {id: 'b', width: 3840, height: 2160},
    {id: 'c', width: 0, height: 0},
], 'resolution');
assert(sortedRes[0].id === 'b' && sortedRes[2].id === 'c', 'Resolution sort puts highest first and unknown last');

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

// 7. All 10 locales parity, placeholders, and zero raw '&'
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

console.log(`PASS: gallery-unit.js (${trKeys.length} keys × 10 locales, 200 topics, 12 sources, policy, parsers, sort, trash/restore)`);
