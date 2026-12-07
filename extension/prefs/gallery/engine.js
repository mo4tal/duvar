import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {selectedTopicQueryTerms} from './catalog.js';
import {
    searchBing, searchBooru, searchCivitai, searchCleveland, searchCommons,
    searchInaturalist, searchKonachan, searchMet, searchNasa, searchNekos,
    searchOpenverse, searchPicsum, searchSafebooru, searchVam, searchWallhaven,
} from './coreAdapters.js';
import {
    isDeletedPlaceholderDims, readImageHeaderDims,
} from './coreParsers.js';
import {searchExtraSource} from './extraAdapters.js';
import {HttpClient} from './httpClient.js';
import {LocalIndexer} from './localIndexer.js';
import {enrichWallpaper, extractVisualSignature} from './matcher.js';
import {findSourceById, Rating} from './model.js';
import {refreshRedditAccessToken} from './redditAuth.js';
import {
    defaultDownloadDir, ensureDir, logDiag, markCacheEntry, originalsCacheDir,
    readFileBytesAsync, readJsonFileAsync, recordCacheWrite,
    scheduleSaveLocalIndex, searchCacheDir, sha256Hex, trimCacheAsync,
    writeFileAsync, writeFileAtomic,
} from './store.js';
import {
    decodePixbufFromStreamAsync, openFileStreamAsync, ThumbPipeline,
} from './thumbPipeline.js';

export {
    buildBooruTags, isDeletedPlaceholderDims, isPermanentDeadError, parseBooru,
    parseCivitai, parseDate, parseInaturalist, parseInaturalistItems,
    parseKonachan, parseOpenverse, parsePicsum, parseSafebooru, parseWallhaven,
    readImageHeaderDims, validateHttpsUrl,
} from './coreParsers.js';

const SEARCH_CACHE_TTL_MS = 300_000;
const DISK_SEARCH_CACHE_TTL_MS = 2 * 3600 * 1000;
const MAX_SEARCH_CACHE = 256;
const DISK_CACHEABLE_ADAPTERS = new Set([
    'reddit', 'deviantart_rss', 'wikimedia_cat', 'space_rss', 'polyhaven',
    'peapix', 'win_spotlight', 'flickr_public', 'gbif', 'artstation',
    'lemmy', 'mastodon', 'misskey', 'eshuushuu', 'bluesky_feed', 'smk',
    'nekos_best',
]);
const DISK_CACHEABLE_CORE = new Set([
    'NASA', 'Bing', 'BingJP', 'BingDE', 'Commons', 'V&A', 'Cleveland',
    'The Met', 'Openverse', 'iNaturalist',
]);

export class GalleryEngine {
    constructor(cacheMib = 256) {
        this._cacheMib = Math.max(32, cacheMib || 256);
        this._cancellable = new Gio.Cancellable();
        this._http = new HttpClient(id => this._thumbs.markDeadThumb(id));
        this._local = new LocalIndexer();
        this._thumbs = new ThumbPipeline(
            this._http,
            this._cacheMib,
            (item, pixbuf) => this._recordDecodedVisual(item, pixbuf)
        );
        this._searchCache = new Map();
        this._visualCache = new Map();
        this._civitaiCursors = new Map();
        this._redditCursors = new Map();
        this._bskyCursors = new Map();
        this._redditAuth = null;
        this._redditAccessToken = '';
        this._redditTokenExpiresAt = 0;
        this._redditTokenRefreshPromise = null;
    }

    get _session() {
        return this._http.session;
    }

    get localInventory() {
        return this._local.localInventory;
    }

    isCancelled(cancellable) {
        return this._cancellable.is_cancelled() || Boolean(cancellable?.is_cancelled());
    }

    setCacheLimit(mib) {
        this._cacheMib = Math.max(32, mib || 256);
        this._thumbs.setCacheLimit(this._cacheMib);
    }

    setScrolling(active) {
        this._thumbs.setScrolling(active);
    }

    setRedditAuth(auth, accessToken = '', expiresAt = 0) {
        this._redditAuth = auth || null;
        this._redditAccessToken = accessToken || '';
        this._redditTokenExpiresAt = expiresAt || 0;
        this._redditTokenRefreshPromise = null;
    }

    async getRedditAccessToken(cancellable) {
        if (!this._redditAuth)
            return null;
        if (this._redditAccessToken && Date.now() < this._redditTokenExpiresAt)
            return this._redditAccessToken;
        if (!this._redditTokenRefreshPromise) {
            this._redditTokenRefreshPromise = refreshRedditAccessToken(
                this._http.session,
                this._redditAuth,
                cancellable
            ).then(res => {
                if (res?.accessToken) {
                    this._redditAccessToken = res.accessToken;
                    this._redditTokenExpiresAt = res.expiresAt;
                    return res.accessToken;
                }
                return null;
            }).catch(() => null).finally(() => {
                this._redditTokenRefreshPromise = null;
            });
        }
        return this._redditTokenRefreshPromise;
    }

    clearSearchCache() {
        this._searchCache.clear();
        this._civitaiCursors.clear();
        this._redditCursors.clear();
        this._bskyCursors.clear();
    }

    bumpHostBackoff(host, extraMs = 1500) {
        this._http.bumpHostBackoff(host, extraMs);
    }

    sourceHostBucket(src) {
        if (!src)
            return {host: 'default', throttled: false, maxActive: 4};
        let host = src.adapter || src.id || 'default';
        if (src.adapter === 'wallhaven')
            host = 'wallhaven.cc';
        else if (src.adapter === 'reddit')
            host = this._redditAuth ? 'oauth.reddit.com' : 'arctic-shift.photon-reddit.com';
        else if (src.adapter === 'bluesky_feed')
            host = 'public.api.bsky.app';
        else if (src.adapter === 'github_repo')
            host = 'api.github.com';
        else if (src.adapter === 'deviantart_rss')
            host = 'backend.deviantart.com';
        else if (src.adapter === 'wikimedia_cat')
            host = 'commons.wikimedia.org';
        else if (src.adapter === 'lemmy' || src.adapter === 'mastodon' ||
            src.adapter === 'misskey' || src.adapter === 'philomena')
            host = src.params?.host || src.adapter;
        const throttled = host === 'arctic-shift.photon-reddit.com' ||
            host === 'backend.deviantart.com' ||
            host === 'danbooru.donmai.us' ||
            host === 'e621.net';
        return {host, throttled, maxActive: throttled ? 1 : 4};
    }

    isDeadThumb(id) {
        return this._thumbs.isDeadThumb(id);
    }

    invalidateLocalIndex() {
        this._local.invalidate();
    }

    stopWatchers() {
        this._local.stopWatchers();
    }

    watchDirectories(dirs, onChanged) {
        this._local.watchDirectories(dirs, onChanged);
    }

    getDownloadFolderFiles() {
        return this._local.downloadFiles;
    }

    async refreshLocalInventoryAsync(localDir, downloadDir, downloads = [], cancellable = null) {
        return this._local.refreshLocalInventoryAsync(localDir, downloadDir, downloads, cancellable);
    }

    clearLru() {
        this._thumbs.clearLru();
    }

    getCachedTexture(id) {
        return this._thumbs.getCachedTexture(id);
    }

    loadThumbnail(item, cancellable) {
        return this._thumbs.loadThumbnail(item, cancellable);
    }

    fetchBytes(url, maxBytes, cancellable, headers = null, imageOnly = false) {
        return this._http.fetchBytes(url, maxBytes, cancellable, headers, imageOnly);
    }

    fetchBytesWithFallback(urls, maxBytes, cancellable, headers = null) {
        return this._http.fetchBytesWithFallback(urls, maxBytes, cancellable, headers);
    }

    fetchText(url, maxBytes, cancellable, headers = null) {
        return this._http.fetchText(url, maxBytes, cancellable, headers);
    }

    fetchJson(url, cancellable, headers = null) {
        return this._http.fetchJson(url, cancellable, headers);
    }

    fetchPostJson(url, payload, cancellable) {
        return this._http.fetchPostJson(url, payload, cancellable);
    }

    filterAliveItems(items, cancellable, concurrency = 10, budgetMs = 1800) {
        return this._http.filterAliveItems(
            items,
            cancellable,
            concurrency,
            budgetMs,
            (url, c, cap) => this.probeImageAlive(url, c, cap)
        );
    }

    _wallhavenJson(url, cancellable) {
        return this._http.wallhavenJson(url, cancellable);
    }

    _recordDecodedVisual(item, pixbuf) {
        if (!item?.id || !pixbuf)
            return null;
        const sig = extractVisualSignature(pixbuf);
        if (!sig)
            return null;
        if (this._visualCache.size >= 2000) {
            const oldest = this._visualCache.keys().next().value;
            this._visualCache.delete(oldest);
        }
        this._visualCache.set(item.id, sig);
        item._dhash64 = sig.dhash64;
        enrichWallpaper(item, sig);

        if (item.local && item.image?.startsWith('file://')) {
            const path = Gio.File.new_for_uri(item.image).get_path();
            if (path) {
                this._local.localInventory.updateVisual(path, sig);
                const dimIndex = this._local.localDimIndex;
                if (dimIndex && dimIndex[path] && dimIndex[path].dhash64 !== sig.dhash64) {
                    dimIndex[path].dhash64 = sig.dhash64;
                    dimIndex[path].mood = sig.mood;
                    dimIndex[path].colorTag = sig.colorTag;
                    scheduleSaveLocalIndex(dimIndex);
                }
            }
        } else if (!item.local && !item._ownedLocal && this._local.localInventory.size > 0) {
            const match = this._local.localInventory.matchRemoteItem(item, sig.dhash64);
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

    async fetchWallhavenTags(item, apiKey, cancellable) {
        if (!item?.id?.startsWith('wallhaven:'))
            return item?.tags || [];
        const wid = item.id.slice('wallhaven:'.length);
        const keyPart = apiKey ? `?apikey=${encodeURIComponent(apiKey.trim())}` : '';
        try {
            const data = await this._http.wallhavenJson(
                `https://wallhaven.cc/api/v1/w/${encodeURIComponent(wid)}${keyPart}`,
                cancellable
            );
            const rawTags = data?.data?.tags;
            if (Array.isArray(rawTags)) {
                const tags = rawTags.map(t => String(t?.name || '')).filter(Boolean);
                item.tags = tags;
                return tags;
            }
        } catch (error) {
            console.error('Duvar wallhaven tags:', error);
        }
        return item.tags || [];
    }

    async loadPreview(item, cancellable) {
        if (!item?.preview_url || item.preview_url === item.image ||
            item.local || item.preview_url.startsWith('file://'))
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
            const pixbuf = await this._thumbs.decodePixbufBounded(stream, decodeMax, cancellable);
            if (isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false))
                return null;
            return Gdk.Texture.new_for_pixbuf(pixbuf);
        } catch {
            return null;
        }
    }

    async loadOriginalWithPixbuf(item, cancellable) {
        if (item.local || item.image.startsWith('file://')) {
            const stream = await openFileStreamAsync(item.image, cancellable);
            const pixbuf = await this._thumbs.decodePixbufBounded(stream, 0, cancellable);
            return {
                texture: Gdk.Texture.new_for_pixbuf(pixbuf),
                pixbuf,
                width: pixbuf.get_width(),
                height: pixbuf.get_height(),
            };
        }

        const diskPath = GLib.build_filenamev([originalsCacheDir(), `${sha256Hex(item.id)}.img`]);
        if (GLib.file_test(diskPath, GLib.FileTest.IS_REGULAR)) {
            try {
                const stream = await openFileStreamAsync(diskPath, cancellable);
                const pixbuf = await this._thumbs.decodePixbufBounded(stream, 0, cancellable);
                if (isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false)) {
                    GLib.unlink(diskPath);
                    this._thumbs.markDeadThumb(item.id);
                    throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
                }
                return {
                    texture: Gdk.Texture.new_for_pixbuf(pixbuf),
                    pixbuf,
                    width: pixbuf.get_width(),
                    height: pixbuf.get_height(),
                };
            } catch (err) {
                if (this._thumbs.isDeadThumb(item.id))
                    throw err;
                if (GLib.file_test(diskPath, GLib.FileTest.IS_REGULAR))
                    GLib.unlink(diskPath);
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
            const msg = String(err?.message || err || '');
            if (/HTTP (?:400|401|403|404|410|451)\b/.test(msg))
                this._thumbs.markDeadThumb(item.id);
            throw err;
        }
        const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
        let pixbuf;
        try {
            pixbuf = await this._thumbs.decodePixbufBounded(stream, 0, cancellable);
        } catch (err) {
            if (!cancellable?.is_cancelled())
                this._thumbs.markDeadThumb(item.id);
            throw err;
        }
        if (isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false)) {
            this._thumbs.markDeadThumb(item.id);
            throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
        }
        writeFileAsync(diskPath, bytes).then(sz => {
            recordCacheWrite(sz);
            markCacheEntry(diskPath, item.rating);
            trimCacheAsync(this._cacheMib, false).catch(() => {});
        }).catch(() => {});
        return {
            texture: Gdk.Texture.new_for_pixbuf(pixbuf),
            pixbuf,
            width: pixbuf.get_width(),
            height: pixbuf.get_height(),
        };
    }

    async loadOriginal(item, cancellable) {
        const res = await this.loadOriginalWithPixbuf(item, cancellable);
        return res.texture;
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

        const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
        const pixbuf = await decodePixbufFromStreamAsync(stream, 0, cancellable);
        const width = pixbuf.get_width();
        const height = pixbuf.get_height();
        if (width <= 0 || height <= 0)
            throw new Error('Görsel piksel doğrulamasından geçemedi');
        if (!item.local && isDeletedPlaceholderDims(width, height, false)) {
            this._thumbs.markDeadThumb(item.id);
            throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
        }

        const rawExt = (item.image.split('?')[0].split('.').pop() || 'jpg').toLowerCase();
        const ext = ['jpg', 'jpeg', 'png', 'webp'].includes(rawExt)
            ? (rawExt === 'jpeg' ? 'jpg' : rawExt)
            : 'jpg';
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
            'v5-wselector', provider, page, config.query, config.gallery_order, config.sort,
            config.wallhaven_top_range, Boolean(config.wallhaven_auto_res), config.categories,
            config.local_directory, hasKey, Boolean(this._redditAuth), config.policy,
        ]);
    }

    _canDiskCacheSearch(provider, src, config, page) {
        if (page > 2 || config.gallery_order === 'random' || provider === 'Yerel')
            return false;
        const eligible = DISK_CACHEABLE_CORE.has(provider) ||
            Boolean(src && DISK_CACHEABLE_ADAPTERS.has(src.adapter));
        if (!eligible)
            return false;
        const isSensitive = Boolean(src?.nsfwCapable || config.policy?.adult || config.policy?.sketchy);
        return !(isSensitive && !config.remember_sensitive);
    }

    _diskSearchCachePath(cacheKey) {
        return GLib.build_filenamev([searchCacheDir(), `${sha256Hex(cacheKey).slice(0, 20)}.json`]);
    }

    hasWarmSearchCache(provider, config, page, hasKey = false) {
        if (config.gallery_order === 'random' || provider === 'Yerel')
            return false;
        const cacheKey = this._searchCacheKey(provider, config, page, Boolean(hasKey));
        const ram = this._searchCache.get(cacheKey);
        if (ram && (Date.now() - ram.ts) < SEARCH_CACHE_TTL_MS)
            return true;
        const srcMeta = findSourceById(provider, config);
        if (this._canDiskCacheSearch(provider, srcMeta, config, page))
            return GLib.file_test(this._diskSearchCachePath(cacheKey), GLib.FileTest.IS_REGULAR);
        return false;
    }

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
            if (cached?.batch && Array.isArray(cached.batch.items) &&
                (Date.now() - (cached.ts || 0)) < DISK_SEARCH_CACHE_TTL_MS) {
                if (cached.redditCursor)
                    this._redditCursors.set(cached.redditCursorKey, cached.redditCursor);
                if (cached.bskyCursor)
                    this._bskyCursors.set(cached.bskyCursorKey, cached.bskyCursor);
                this._searchCache.set(cacheKey, {ts: Date.now(), batch: cached.batch});
                return cached.batch;
            }
        }

        let batch;
        if (srcMeta?.adapter === 'wallhaven') {
            batch = await searchWallhaven(this, config, page, apiKey, cancellable, srcMeta);
        } else {
            switch (provider) {
                case 'Wallhaven':
                    batch = await searchWallhaven(this, config, page, apiKey, cancellable, srcMeta);
                    break;
                case 'Openverse':
                    batch = await searchOpenverse(this, config, page, cancellable);
                    break;
                case 'Picsum':
                    batch = await searchPicsum(this, config, page, cancellable);
                    break;
                case 'iNaturalist':
                    batch = await searchInaturalist(this, config, page, cancellable);
                    break;
                case 'NASA':
                    batch = await searchNasa(this, config, page, cancellable);
                    break;
                case 'Bing':
                    batch = await searchBing(this, config, page, cancellable, 'en-US', 'Bing');
                    break;
                case 'BingJP':
                    batch = await searchBing(this, config, page, cancellable, 'ja-JP', 'BingJP');
                    break;
                case 'BingDE':
                    batch = await searchBing(this, config, page, cancellable, 'de-DE', 'BingDE');
                    break;
                case 'Commons':
                    batch = await searchCommons(this, config, page, cancellable);
                    break;
                case 'Civitai':
                    batch = await searchCivitai(this, config, page, cancellable);
                    break;
                case 'Konachan':
                    batch = await searchKonachan(this, config, page, cancellable);
                    break;
                case 'Safebooru':
                    batch = await searchSafebooru(this, config, page, cancellable);
                    break;
                case 'Yande.re':
                    batch = await searchBooru(this, 'Yande.re', config, page, cancellable);
                    break;
                case 'AIBooru':
                    batch = await searchBooru(this, 'AIBooru', config, page, cancellable);
                    break;
                case 'NekosAPI':
                    batch = await searchNekos(this, config, page, cancellable);
                    break;
                case 'V&A':
                    batch = await searchVam(this, config, page, cancellable);
                    break;
                case 'Cleveland':
                    batch = await searchCleveland(this, config, page, cancellable);
                    break;
                case 'The Met':
                    batch = await searchMet(this, config, page, cancellable);
                    break;
                case 'Yerel':
                    batch = await this._local.searchLocal(config, page, cancellable);
                    break;
                default: {
                    if (!srcMeta)
                        throw new Error(`Bilinmeyen kaynak: ${provider}`);
                    batch = await searchExtraSource(this, srcMeta, config, page, cancellable);
                    break;
                }
            }
        }

        if (this.isCancelled(cancellable))
            throw new Error('İptal edildi');

        if (cacheKey && batch) {
            this._searchCache.set(cacheKey, {ts: Date.now(), batch});
            while (this._searchCache.size > MAX_SEARCH_CACHE) {
                const oldest = this._searchCache.keys().next().value;
                this._searchCache.delete(oldest);
            }
            if (diskPath && Array.isArray(batch.items) && batch.items.length > 0) {
                const payload = {ts: Date.now(), batch};
                if (srcMeta?.adapter === 'reddit') {
                    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
                    const effQ = config.query.trim() || topicTerms.join(' ');
                    const rk = `${srcMeta.id}:${config.gallery_order}:${effQ}`;
                    const rc = this._redditCursors.get(rk);
                    if (rc) {
                        payload.redditCursorKey = rk;
                        payload.redditCursor = rc;
                    }
                } else if (srcMeta?.adapter === 'bluesky_feed') {
                    const bk = `${srcMeta.id}:${config.gallery_order}`;
                    const bc = this._bskyCursors.get(bk);
                    if (bc) {
                        payload.bskyCursorKey = bk;
                        payload.bskyCursor = bc;
                    }
                }
                const hasSens = batch.items.some(
                    it => it.rating === Rating.ADULT || it.rating === Rating.SKETCHY
                );
                writeFileAsync(diskPath, JSON.stringify(payload)).then(() => {
                    if (hasSens)
                        markCacheEntry(diskPath, Rating.ADULT);
                }).catch(() => {});
            }
        }
        return batch;
    }

    destroy() {
        this._cancellable.cancel();
        this._local.destroy();
        this._thumbs.destroy();
        this._http.destroy();
        this._searchCache.clear();
        this._visualCache.clear();
    }
}
