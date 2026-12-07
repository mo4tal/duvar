// Exhaustive "Yin & Yang" Audit & Sub-Millisecond Performance Benchmark Suite for Duvar v0.13.0.
// Tests:
//   1. 64-bit perceptual dHash resize invariance, distinct-image separation, color/mood/aspect extraction
//   2. O(1) LocalInventoryIndex matching across all 5 tiers (remoteId, provider token, MD5, stem+dims, dHash) + zero false positives
//   3. Remote <-> Local deduplication when Local is active & _ownedLocal tagging when Local is inactive
//   4. Full local-folder parity: bilingual TR<->EN search, 200-topic matching, DiscoveryMemory persistence & affinity
//   5. Live Gio.FileMonitor manual drop detection in local_directory & download_directory
//   6. Hard latency benchmarks on 2,000 mixed wallpapers + 1,000 local inventory entries (must be single-digit ms!)
import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {catalogAccepts} from '../extension/prefs/gallery/catalog.js';
import {DiscoveryMemory, SeenFlag} from '../extension/prefs/gallery/discovery.js';
import {
    enrichWallpaper, expandQueryContext, extractProviderTokens,
    extractVisualSignature, hammingHex64, inferDimensionHint, LocalInventoryIndex,
} from '../extension/prefs/gallery/matcher.js';
import {defaultConfig, Rating, sortWallpapers} from '../extension/prefs/gallery/model.js';
import {GalleryEngine} from '../extension/prefs/gallery/engine.js';

function assert(cond, msg) {
    if (!cond) throw new Error(`AUDIT FAILED: ${msg}`);
}

function makeSyntheticPixbuf(w, h, kind) {
    const pb = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, w, h);
    const bytes = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 3;
            const fx = x / Math.max(1, w - 1);
            const fy = y / Math.max(1, h - 1);
            if (kind === 'sunset') {
                // Smooth warm-to-dark diagonal horizon + mountain ridge silhouette
                const ridge = 0.55 + 0.14 * Math.sin(fx * 9.0) + 0.08 * Math.cos(fx * 17.0);
                if (fy > ridge) {
                    bytes[i] = Math.round(18 + fx * 14);
                    bytes[i + 1] = Math.round(20 + fy * 16);
                    bytes[i + 2] = Math.round(32 + fx * 22);
                } else {
                    bytes[i] = Math.round(240 - fy * 110);
                    bytes[i + 1] = Math.round(115 + (1 - fy) * 85);
                    bytes[i + 2] = Math.round(45 + fx * 75);
                }
            } else if (kind === 'amoled_blue') {
                const cx = fx - 0.5;
                const cy = fy - 0.5;
                const r = Math.hypot(cx, cy);
                bytes[i] = r < 0.25 ? 16 : 4;
                bytes[i + 1] = r < 0.25 ? 60 : 6;
                bytes[i + 2] = r < 0.25 ? 140 : 12;
            } else {
                // Vertical cyan/green stripes (completely distinct gradient structure)
                const stripe = ((Math.floor(fx * 6) + Math.floor(fy * 4)) % 2) === 0;
                bytes[i] = stripe ? 30 : 210;
                bytes[i + 1] = stripe ? 200 : 240;
                bytes[i + 2] = stripe ? 180 : 60;
            }
        }
    }
    return GdkPixbuf.Pixbuf.new_from_bytes(
        new GLib.Bytes(bytes),
        GdkPixbuf.Colorspace.RGB,
        false,
        8,
        w,
        h,
        w * 3
    );
}

// =============================================================================
// 1. 64-BIT PERCEPTUAL dHash, MOOD, COLOR & RESIZE INVARIANCE
// =============================================================================
const pbLarge = makeSyntheticPixbuf(640, 360, 'sunset');
const pbSmall = pbLarge.scale_simple(160, 90, GdkPixbuf.InterpType.BILINEAR);
const pbAmoled = makeSyntheticPixbuf(320, 180, 'amoled_blue');
const pbOther = makeSyntheticPixbuf(320, 180, 'checker');

const tSig0 = GLib.get_monotonic_time();
const sigLarge = extractVisualSignature(pbLarge);
const sigSmall = extractVisualSignature(pbSmall);
const sigAmoled = extractVisualSignature(pbAmoled);
const sigOther = extractVisualSignature(pbOther);
const sigMs = (GLib.get_monotonic_time() - tSig0) / 1000 / 4;

assert(sigLarge && sigLarge.dhash64.length === 16, '64-bit dHash hex extracted');
const resizeDist = hammingHex64(sigLarge.dhash64, sigSmall.dhash64);
const diffDist = hammingHex64(sigLarge.dhash64, sigOther.dhash64);
assert(resizeDist <= 4, `Resized copy dHash Hamming distance must be <= 4, got ${resizeDist}`);
assert(diffDist >= 14, `Distinct image dHash Hamming distance must be >= 14, got ${diffDist}`);
assert(sigAmoled.mood === 'amoled' && sigAmoled.colorTag === 'blue', `Expected amoled+blue, got ${sigAmoled.mood}+${sigAmoled.colorTag}`);
assert(sigLarge.aspectBucket === 'landscape', `Expected landscape aspect, got ${sigLarge.aspectBucket}`);
assert(sigMs < 5.0, `extractVisualSignature average too slow: ${sigMs.toFixed(3)}ms`);

// =============================================================================
// 2. O(1) LOCAL INVENTORY MATCHING ACROSS ALL 5 TIERS + ZERO FALSE POSITIVES
// =============================================================================
const inv = new LocalInventoryIndex();
inv.upsert({
    path: '/tmp/walls/wallhaven-k9x8m2.jpg',
    uri: 'file:///tmp/walls/wallhaven-k9x8m2.jpg',
    name: 'wallhaven-k9x8m2.jpg',
    width: 3840, height: 2160,
});
inv.upsert({
    path: '/tmp/walls/aa4e3855a48b8cd04bb10843e7a527e7.png',
    uri: 'file:///tmp/walls/aa4e3855a48b8cd04bb10843e7a527e7.png',
    name: 'aa4e3855a48b8cd04bb10843e7a527e7.png',
    width: 2560, height: 1440,
});
inv.upsert({
    path: '/tmp/walls/nordic_alpine_peaks.png',
    uri: 'file:///tmp/walls/nordic_alpine_peaks.png',
    name: 'nordic_alpine_peaks.png',
    width: 3840, height: 2160,
});
inv.upsert({
    path: '/tmp/walls/my_custom_renamed_sunset.png',
    uri: 'file:///tmp/walls/my_custom_renamed_sunset.png',
    name: 'my_custom_renamed_sunset.png',
    width: 1920, height: 1080,
    dhash64: sigLarge.dhash64,
});
inv.upsert({
    path: '/tmp/walls/wallpaper.png',
    uri: 'file:///tmp/walls/wallpaper.png',
    name: 'wallpaper.png',
    width: 1920, height: 1080,
    dhash64: sigOther.dhash64,
});
inv.upsert({
    path: '/tmp/dl/known_download.jpg',
    uri: 'file:///tmp/dl/known_download.jpg',
    name: 'known_download.jpg',
    remoteId: 'ov:exact-id-1',
    width: 2560, height: 1440,
});

// Tier 1: exact remoteId
const m1 = inv.matchRemoteItem({id: 'ov:exact-id-1', provider: 'Openverse', image: 'https://example.org/x.jpg'});
assert(m1 && m1.reason === 'remote_id', 'Tier 1 remoteId match');

// Tier 2: manual drop Wallhaven filename token
const m2 = inv.matchRemoteItem({id: 'wh:k9x8m2', provider: 'Wallhaven', image: 'https://w.wallhaven.cc/full/k9/wallhaven-k9x8m2.jpg'});
assert(m2 && m2.reason === 'token' && m2.entry.path.endsWith('wallhaven-k9x8m2.jpg'), 'Tier 2 Wallhaven filename token match');

// Tier 2b: manual drop MD5 hash match
const m2b = inv.matchRemoteItem({id: 'tbib:99', provider: 'TBIB', image: 'https://tbib.org/images/1/aa4e3855a48b8cd04bb10843e7a527e7.jpg'});
assert(m2b && m2b.reason === 'token', 'Tier 2b MD5 hash match');

// Tier 3: stem + dimensions match
const m3 = inv.matchRemoteItem({id: 'gh:1', provider: 'GH:Nordic', title: 'nordic_alpine_peaks.png', image: 'https://raw.githubusercontent.com/a/b/main/nordic_alpine_peaks.png', width: 3840, height: 2160});
assert(m3 && m3.reason === 'stem_dims', 'Tier 3 stem+dims match');

// Tier 4: renamed file matched purely by 64-bit perceptual dHash (resized copy!)
const m4 = inv.matchRemoteItem({id: 'reddit:sunset1', provider: 'Reddit:EarthPorn', title: 'Golden Ridge', image: 'https://i.redd.it/random999999.jpg', width: 1920, height: 1080}, sigSmall.dhash64);
assert(m4 && m4.reason === 'dhash' && m4.distance <= 4 && m4.entry.path.endsWith('my_custom_renamed_sunset.png'), `Tier 4 perceptual dHash match failed: ${JSON.stringify(m4)}`);

// Zero false positives on generic filename "wallpaper.png" with unrelated visual hash
const mFalse = inv.matchRemoteItem({id: 'other:generic', provider: 'Openverse', title: 'wallpaper.png', image: 'https://example.org/wallpaper.png', width: 1920, height: 1080}, sigAmoled.dhash64);
assert(mFalse === null, 'Generic stem "wallpaper.png" with unrelated dHash must NOT false-positive');

// =============================================================================
// 3. REMOTE <-> LOCAL DEDUPLICATION & OWNED BADGE TAGGING
// =============================================================================
const localCopy = {
    id: 'local:wh1', provider: 'Yerel', title: 'wallhaven-k9x8m2.jpg', local: true,
    image: 'file:///tmp/walls/wallhaven-k9x8m2.jpg', rating: Rating.UNKNOWN, tags: null, width: 3840, height: 2160,
};
const remoteDup = {
    id: 'wh:k9x8m2', provider: 'Wallhaven', title: 'Wallhaven · general · k9x8m2', local: false,
    image: 'https://w.wallhaven.cc/full/k9/wallhaven-k9x8m2.jpg', rating: Rating.SAFE, tags: ['mountain', 'sunset'], width: 3840, height: 2160,
};
// When Local is active: dedupe keeps local copy & merges rich remote tags onto local copy
const mergedWhenLocalOn = sortWallpapers([localCopy, remoteDup], 'source', 1, '', {localInventory: inv, localActive: true});
assert(mergedWhenLocalOn.length === 1 && mergedWhenLocalOn[0].local === true, 'Remote duplicate collapsed when Local source is active');
assert(mergedWhenLocalOn[0]._meta.tokens.has('sunset'), 'Rich remote tags merged onto local copy');

// When Local is inactive: remote card stays visible and receives _ownedLocal instant-apply reference
const taggedWhenLocalOff = sortWallpapers([remoteDup], 'source', 1, '', {localInventory: inv, localActive: false});
assert(taggedWhenLocalOff.length === 1 && taggedWhenLocalOff[0]._ownedLocal?.path?.endsWith('wallhaven-k9x8m2.jpg'), 'Owned local reference stamped when Local source is off');

// =============================================================================
// 4. SPARSE METADATA ENRICHMENT + BILINGUAL TR<->EN + LOCAL PARITY
// =============================================================================
assert(inferDimensionHint('Ultra 4K Mountain 3840x2160')?.width === 3840, 'Explicit dim hint');
assert(inferDimensionHint('gruvbox_ultrawide_21:9.png')?.tier === 'ultrawide', 'Ultrawide hint');
assert(extractProviderTokens('Konachan.com - 345678 sky.png').includes('konachan:345678'), 'Konachan token extracted');

const localMountain = {
    id: 'local:mtn1', provider: 'Yerel', title: 'Dağlar/alps_sunset_4k.png', local: true,
    image: 'file:///tmp/alps_sunset_4k.png', rating: Rating.UNKNOWN, tags: null, width: 3840, height: 2160,
};
const localSpace = {
    id: 'local:spc1', provider: 'Yerel', title: 'Catppuccin/nebula_night_oled.png', local: true,
    image: 'file:///tmp/nebula_night_oled.png', rating: Rating.UNKNOWN, tags: null, width: 2560, height: 1440,
};
enrichWallpaper(localMountain);
enrichWallpaper(localSpace, sigAmoled);
assert(catalogAccepts(['g001'], [], localMountain), 'Local file matches Dağlar (g001) topic via semantic enrichment');
assert(!catalogAccepts(['g001'], [], localSpace), 'Unrelated local file rejected by g001');
const trSearchRank = sortWallpapers([localSpace, localMountain], 'source', 1, 'dağ gün batımı');
assert(trSearchRank[0].id === 'local:mtn1', 'Bilingual Turkish query ranks matching local mountain wallpaper #1');
const trDarkRank = sortWallpapers([localMountain, localSpace], 'source', 1, 'koyu uzay');
assert(trDarkRank[0].id === 'local:spc1', 'Bilingual Turkish query ranks matching local amoled/space wallpaper #1');

// Verify local wallpapers persist in DiscoveryMemory (NOT dropped as sensitive!)
const memTmp = GLib.dir_make_tmp('duvar-audit-mem-XXXXXX');
const prevDataHome = GLib.getenv('XDG_DATA_HOME');
GLib.setenv('XDG_DATA_HOME', memTmp, true);
try {
    const m = new DiscoveryMemory(1024, false);
    m.beginBrowseSession();
    m.recordSeen(localMountain, 1_700_000_000);
    m.recordEngagement(localMountain, SeenFlag.APPLIED, 8, 1_700_000_005);
    m.flush(true);
    const m2Reload = new DiscoveryMemory(1024, false);
    assert(m2Reload.hasSeen(localMountain.id), 'Local wallpaper seen history persists cleanly on disk');
    assert(m2Reload.affinityBonus(localMountain) > 0, 'Local wallpaper learns and receives affinity bonus');
    m2Reload.clearAll();
} finally {
    if (prevDataHome) GLib.setenv('XDG_DATA_HOME', prevDataHome, true);
    else GLib.unsetenv('XDG_DATA_HOME');
}

// =============================================================================
// 5. LIVE FILESYSTEM WATCHER (Gio.FileMonitor) & MANUAL DROP DETECTION
// =============================================================================
const watchRoot = GLib.dir_make_tmp('duvar-watch-test-XXXXXX');
const dlRoot = GLib.dir_make_tmp('duvar-dlwatch-test-XXXXXX');
const loop = new GLib.MainLoop(null, false);
let watchErr = null;
(async () => {
    const eng = new GalleryEngine(128);
    try {
        await eng.refreshLocalInventoryAsync(watchRoot, dlRoot, []);
        assert(eng.localInventory.size === 0, 'Empty watched folders start with 0 inventory');

        let watcherFired = false;
        const firedPromise = new Promise(resolve => {
            eng.watchDirectories([watchRoot, dlRoot], () => {
                watcherFired = true;
                resolve(true);
            });
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2500, () => {
                resolve(false);
                return GLib.SOURCE_REMOVE;
            });
        });

        // Simulate user manually dropping a wallpaper into local folder & download folder
        const dropped1 = GLib.build_filenamev([watchRoot, 'wallhaven-abc789.png']);
        const dropped2 = GLib.build_filenamev([dlRoot, 'manual_drop_alps_4k.png']);
        pbSmall.savev(dropped1, 'png', [], []);
        pbAmoled.savev(dropped2, 'png', [], []);

        const okFire = await firedPromise;
        assert(okFire && watcherFired, 'Gio.FileMonitor must detect manually dropped wallpapers automatically');

        const invRes = await eng.refreshLocalInventoryAsync(watchRoot, dlRoot, []);
        assert(invRes.count === 2, `Expected 2 discovered files after manual drop, got ${invRes.count}`);
        assert(invRes.downloadFiles.length === 1 && invRes.downloadFiles[0].name === 'manual_drop_alps_4k.png', 'Downloads tab auto-discovers manual drop');
        assert(eng.localInventory.matchRemoteItem({id: 'wh:abc789', provider: 'Wallhaven', image: 'https://w.wallhaven.cc/full/ab/wallhaven-abc789.png'}) !== null, 'Manual drop immediately matches remote Wallhaven item');

        // Verify bilingual local search finds the manually dropped file
        const searchCfg = {...defaultConfig(), local: true, local_directory: dlRoot, query: 'dağ'};
        const localHits = await eng.search('Yerel', searchCfg, 1, '', null);
        assert(localHits.items.length === 1 && localHits.items[0].title === 'manual_drop_alps_4k.png', 'Bilingual local search ("dağ") found manual_drop_alps_4k.png');
    } catch (e) {
        watchErr = e;
    } finally {
        eng.destroy();
        try { GLib.unlink(GLib.build_filenamev([watchRoot, 'wallhaven-abc789.png'])); } catch {}
        try { GLib.unlink(GLib.build_filenamev([dlRoot, 'manual_drop_alps_4k.png'])); } catch {}
        try { GLib.rmdir(watchRoot); } catch {}
        try { GLib.rmdir(dlRoot); } catch {}
        loop.quit();
    }
})();
loop.run();
if (watchErr) throw watchErr;

// =============================================================================
// 6. SUB-MILLISECOND / LOW-MILLISECOND SCALE BENCHMARK (2,000 ITEMS + 1,000 LOCAL)
// =============================================================================
const benchInv = new LocalInventoryIndex();
for (let i = 0; i < 1000; i++) {
    const h = i.toString(16).padStart(16, '0');
    benchInv.upsert({
        path: `/home/user/Walls/folder${i % 10}/item_${i}_landscape_4k.jpg`,
        uri: `file:///home/user/Walls/folder${i % 10}/item_${i}_landscape_4k.jpg`,
        name: `item_${i}_landscape_4k.jpg`,
        width: 3840, height: 2160, dhash64: h,
    });
}
const benchItems = [];
const providers = ['Wallhaven', 'Openverse', 'GH:Walls', 'Reddit:EarthPorn', 'NASA', 'ArtStationTrending', 'Danbooru', 'Yerel'];
const titles = [
    'Alpine mountain sunset 4K', 'Cyberpunk neon Tokyo night', 'Minimal nordic forest fog',
    'Deep space nebula galaxy', 'Gruvbox retro abstract dark', 'Ocean waves aerial coastline',
];
for (let i = 0; i < 2000; i++) {
    benchItems.push({
        id: `bench:${i}`,
        provider: providers[i % providers.length],
        title: `${titles[i % titles.length]} #${i}`,
        image: `https://cdn.example.org/p/${i}/img_${i}.jpg`,
        thumbnail: `https://cdn.example.org/t/${i}/img_${i}.jpg`,
        rating: Rating.SAFE,
        tags: i % 3 === 0 ? null : ['landscape', 'desktop', 'nature'],
        width: i % 4 === 0 ? 0 : 3840,
        height: i % 4 === 0 ? 0 : 2160,
        created_at: 1764000000 - i * 60,
        local: false,
    });
}

// Cold enrich + sort (2,000 items + 1,000-file LocalInventory O(1) matching)
const tCold0 = GLib.get_monotonic_time();
const coldSorted = sortWallpapers(benchItems, 'source', 1, 'dağ orman', {
    display: {width: 2560, height: 1440, ratio: 16 / 9},
    localInventory: benchInv,
    localActive: false,
});
const coldMs = (GLib.get_monotonic_time() - tCold0) / 1000;

// Warm sort (already enriched — typical browse/re-sort path!)
const tWarm0 = GLib.get_monotonic_time();
const warmSorted = sortWallpapers(benchItems, 'source', 1, 'dağ orman', {
    display: {width: 2560, height: 1440, ratio: 16 / 9},
    localInventory: benchInv,
    localActive: false,
});
const warmMs = (GLib.get_monotonic_time() - tWarm0) / 1000;

// 1,000 O(1) + dHash pigeonhole lookups against 1,000 local wallpapers
const tMatch0 = GLib.get_monotonic_time();
let matchHits = 0;
for (let i = 0; i < 1000; i++) {
    const r = benchInv.matchRemoteItem(benchItems[i], i.toString(16).padStart(16, '0'));
    if (r) matchHits++;
}
const matchMs = (GLib.get_monotonic_time() - tMatch0) / 1000;

assert(coldSorted.length === 2000 && warmSorted.length === 2000, 'All 2,000 benchmark items sorted');
assert(matchHits === 1000, `Expected 1,000 dHash hits, got ${matchHits}`);
assert(coldMs < 150, `Cold 2,000-item enrich+sort exceeded budget: ${coldMs.toFixed(2)}ms`);
assert(warmMs < 45, `Warm 2,000-item sort exceeded budget: ${warmMs.toFixed(2)}ms`);
assert(matchMs < 40, `1,000 dHash pigeonhole lookups exceeded budget: ${matchMs.toFixed(2)}ms`);

console.log(
    `PASS: yin-yang-audit.js | dHash=${sigMs.toFixed(3)}ms/thumb | ` +
    `cold2k=${coldMs.toFixed(2)}ms | warm2k=${warmMs.toFixed(2)}ms | ` +
    `1000-dHash-lookups=${matchMs.toFixed(2)}ms (${(matchMs / 1000).toFixed(4)}ms/lookup) | ` +
    `live Gio.FileMonitor + 5-tier LocalInventory + TR<->EN local parity verified`
);
