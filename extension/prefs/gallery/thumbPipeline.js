import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {
    isDeletedPlaceholderDims, isPermanentDeadError, readImageHeaderDims,
} from './coreParsers.js';
import {
    markCacheEntry, md5Hex, recordCacheWrite, sha256Hex, thumbsCacheDir,
    trimCacheAsync, writeFileAsync,
} from './store.js';

const MAX_LRU_TEXTURES = 400;
const MAX_CONCURRENT_NET = 8;
const MAX_CONCURRENT_DECODE = 3;
const THUMB_MAX_DIM = 480;
const RAW_THUMB_SAVE_LIMIT = 768 * 1024;
const MAX_DEAD_THUMB_IDS = 2000;

export function decodePixbufFromStreamAsync(stream, maxDim, cancellable) {
    return new Promise((resolve, reject) => {
        if (maxDim > 0) {
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
                stream, maxDim, maxDim, true, cancellable,
                (_s, res) => {
                    try {
                        resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(res));
                    } catch (e) {
                        reject(e);
                    }
                }
            );
        } else {
            GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable, (_s, res) => {
                try {
                    resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
        }
    });
}

export function openFileStreamAsync(uriOrPath, cancellable) {
    return new Promise((resolve, reject) => {
        const file = uriOrPath.includes('://')
            ? Gio.File.new_for_uri(uriOrPath)
            : Gio.File.new_for_path(uriOrPath);
        file.read_async(GLib.PRIORITY_DEFAULT, cancellable, (_f, res) => {
            try {
                resolve(file.read_finish(res));
            } catch (e) {
                reject(e);
            }
        });
    });
}

function freedesktopThumbPath(uri, mtime) {
    if (!uri || !uri.startsWith('file://'))
        return null;
    const hash = md5Hex(uri);
    const cacheHome = GLib.get_user_cache_dir();
    for (const sizeDir of ['large', 'x-large', 'normal']) {
        const p = GLib.build_filenamev([cacheHome, 'thumbnails', sizeDir, `${hash}.png`]);
        if (GLib.file_test(p, GLib.FileTest.IS_REGULAR)) {
            if (mtime > 0) {
                const st = Gio.File.new_for_path(p).query_info(
                    'time::modified',
                    Gio.FileQueryInfoFlags.NONE,
                    null
                );
                const tMtime = st.get_modification_date_time()?.to_unix() ?? 0;
                if (tMtime > 0 && tMtime < mtime)
                    continue;
            }
            return p;
        }
    }
    return null;
}

function encodeScaledThumbBuffer(pixbuf) {
    try {
        const hasAlpha = pixbuf.get_has_alpha();
        const [ok, buf] = pixbuf.save_to_bufferv(
            hasAlpha ? 'png' : 'jpeg',
            hasAlpha ? [] : ['quality'],
            hasAlpha ? [] : ['82']
        );
        return ok ? {ext: hasAlpha ? 'png' : 'jpg', buf} : null;
    } catch {
        return null;
    }
}

export class ThumbPipeline {
    constructor(http, cacheMib, onDecodedVisual) {
        this._http = http;
        this._cacheMib = cacheMib;
        this._onDecodedVisual = onDecodedVisual;
        this._cancellable = new Gio.Cancellable();

        this._lru = new Map();
        this._thumbQueue = [];
        this._thumbPending = new Map();
        this._thumbNetInFlight = 0;
        this._decodeInFlight = 0;
        this._decodeWaiters = [];
        this._encodeQueue = [];
        this._encodeIdleId = 0;
        this._scrolling = false;
        this._deadThumbIds = new Set();
    }

    setCacheLimit(mib) {
        this._cacheMib = Math.max(32, mib || 256);
    }

    setScrolling(active) {
        const was = this._scrolling;
        this._scrolling = Boolean(active);
        if (was && !this._scrolling && this._encodeQueue.length > 0)
            this._pumpEncodeQueue();
    }

    isDeadThumb(id) {
        return this._deadThumbIds.has(id);
    }

    markDeadThumb(id) {
        if (!id)
            return;
        if (this._deadThumbIds.size >= MAX_DEAD_THUMB_IDS) {
            const first = this._deadThumbIds.values().next().value;
            this._deadThumbIds.delete(first);
        }
        this._deadThumbIds.add(id);
    }

    getCachedTexture(id) {
        if (!this._lru.has(id))
            return null;
        const tex = this._lru.get(id);
        this._lru.delete(id);
        this._lru.set(id, tex);
        return tex;
    }

    putLru(id, texture) {
        if (this._lru.has(id))
            this._lru.delete(id);
        this._lru.set(id, texture);
        while (this._lru.size > MAX_LRU_TEXTURES) {
            const oldest = this._lru.keys().next().value;
            this._lru.delete(oldest);
        }
    }

    clearLru() {
        this._lru.clear();
    }

    _acquireDecodeSlot(cancellable) {
        if (this._cancellable.is_cancelled() || cancellable?.is_cancelled())
            return Promise.reject(new Error('İptal edildi'));
        if (this._decodeInFlight < MAX_CONCURRENT_DECODE) {
            this._decodeInFlight++;
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const waiter = {resolve, reject, cancellable};
            if (cancellable) {
                waiter.cid = cancellable.connect(() => {
                    const idx = this._decodeWaiters.indexOf(waiter);
                    if (idx >= 0)
                        this._decodeWaiters.splice(idx, 1);
                    reject(new Error('İptal edildi'));
                });
            }
            this._decodeWaiters.push(waiter);
        });
    }

    _releaseDecodeSlot() {
        this._decodeInFlight = Math.max(0, this._decodeInFlight - 1);
        while (!this._cancellable.is_cancelled() &&
            this._decodeInFlight < MAX_CONCURRENT_DECODE &&
            this._decodeWaiters.length > 0) {
            const w = this._decodeWaiters.pop();
            if (w.cid && w.cancellable && !w.cancellable.is_cancelled())
                w.cancellable.disconnect(w.cid);
            if (w.cancellable?.is_cancelled())
                continue;
            this._decodeInFlight++;
            w.resolve();
        }
    }

    async decodePixbufBounded(stream, maxDim, cancellable) {
        await this._acquireDecodeSlot(cancellable);
        try {
            return await decodePixbufFromStreamAsync(stream, maxDim, cancellable);
        } finally {
            stream.close_async(GLib.PRIORITY_LOW, null, () => {});
            this._releaseDecodeSlot();
        }
    }

    _thumbCacheKey(item) {
        return item.local
            ? `${item.id}:${item.created_at || 0}:${item.bytes || 0}`
            : item.id;
    }

    loadThumbnail(item, cancellable) {
        const hit = this.getCachedTexture(item.id);
        if (hit)
            return Promise.resolve(hit);
        if (this._deadThumbIds.has(item.id))
            return Promise.reject(new Error('HTTP 404 (önbellekte ölü adres)'));
        if (this._cancellable.is_cancelled() || cancellable?.is_cancelled())
            return Promise.reject(new Error('İptal edildi'));

        let entry = this._thumbPending.get(item.id);
        if (!entry) {
            const innerCancel = new Gio.Cancellable();
            entry = {callers: 0, innerCancel, promise: null};
            entry.promise = new Promise((resolve, reject) => {
                const task = {item, innerCancel, resolve, reject};
                this._thumbQueue.push(task);
                this._pumpThumbs();
            }).finally(() => {
                if (this._thumbPending.get(item.id) === entry)
                    this._thumbPending.delete(item.id);
            });
            this._thumbPending.set(item.id, entry);
        }

        entry.callers++;
        return new Promise((resolve, reject) => {
            let settled = false;
            let cid = 0;
            const cleanupCaller = () => {
                if (cid && cancellable) {
                    const idToDisconnect = cid;
                    cid = 0;
                    if (!cancellable.is_cancelled())
                        cancellable.disconnect(idToDisconnect);
                }
            };
            if (cancellable) {
                cid = cancellable.connect(() => {
                    if (settled)
                        return;
                    settled = true;
                    cid = 0;
                    entry.callers--;
                    if (entry.callers <= 0) {
                        if (this._thumbPending.get(item.id) === entry)
                            this._thumbPending.delete(item.id);
                        entry.innerCancel.cancel();
                        const idx = this._thumbQueue.findIndex(t => t.innerCancel === entry.innerCancel);
                        if (idx >= 0) {
                            const [removed] = this._thumbQueue.splice(idx, 1);
                            removed.reject(new Error('İptal edildi'));
                        }
                    }
                    reject(new Error('İptal edildi'));
                });
            }
            entry.promise.then(tex => {
                if (settled)
                    return;
                settled = true;
                cleanupCaller();
                resolve(tex);
            }).catch(err => {
                if (settled)
                    return;
                settled = true;
                cleanupCaller();
                reject(err);
            });
        });
    }

    _pumpThumbs() {
        while (!this._cancellable.is_cancelled() &&
            this._thumbNetInFlight < MAX_CONCURRENT_NET &&
            this._thumbQueue.length > 0) {
            const task = this._thumbQueue.pop();
            if (task.innerCancel.is_cancelled()) {
                task.reject(new Error('İptal edildi'));
                continue;
            }
            this._thumbNetInFlight++;
            this._runThumbTask(task)
                .then(tex => task.resolve(tex))
                .catch(err => task.reject(err))
                .finally(() => {
                    this._thumbNetInFlight--;
                    this._pumpThumbs();
                });
        }
    }

    async _runThumbTask(task) {
        const {item, innerCancel} = task;
        const cached = this.getCachedTexture(item.id);
        if (cached)
            return cached;

        const keyHash = sha256Hex(this._thumbCacheKey(item));
        const jpgPath = GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.jpg`]);
        const pngPath = GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.png`]);
        const imgPath = GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.img`]);
        const legacyPath = GLib.build_filenamev([thumbsCacheDir(), `${sha256Hex(item.id)}.img`]);

        const existingDisk = GLib.file_test(jpgPath, GLib.FileTest.IS_REGULAR)
            ? jpgPath
            : GLib.file_test(pngPath, GLib.FileTest.IS_REGULAR)
                ? pngPath
                : GLib.file_test(imgPath, GLib.FileTest.IS_REGULAR)
                    ? imgPath
                    : GLib.file_test(legacyPath, GLib.FileTest.IS_REGULAR) ? legacyPath : null;

        if (existingDisk) {
            try {
                let targetMax = THUMB_MAX_DIM;
                if (!item.local) {
                    const [fmt, origW, origH] = GdkPixbuf.Pixbuf.get_file_info(existingDisk);
                    if (fmt && isDeletedPlaceholderDims(origW, origH, false)) {
                        GLib.unlink(existingDisk);
                        this.markDeadThumb(item.id);
                        throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
                    }
                    if (fmt && origW > 0 && origH > 0 && origW <= THUMB_MAX_DIM && origH <= THUMB_MAX_DIM)
                        targetMax = 0;
                }
                const stream = await openFileStreamAsync(existingDisk, innerCancel);
                const pixbuf = await this.decodePixbufBounded(stream, targetMax, innerCancel);
                if (!item.local && isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false)) {
                    GLib.unlink(existingDisk);
                    this.markDeadThumb(item.id);
                    throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
                }
                this._onDecodedVisual(item, pixbuf);
                const tex = Gdk.Texture.new_for_pixbuf(pixbuf);
                this.putLru(item.id, tex);
                return tex;
            } catch (err) {
                if (this._deadThumbIds.has(item.id))
                    throw err;
                if (GLib.file_test(existingDisk, GLib.FileTest.IS_REGULAR))
                    GLib.unlink(existingDisk);
            }
        }

        if (item.local || item.thumbnail.startsWith('file://')) {
            const fdThumb = freedesktopThumbPath(item.thumbnail, item.created_at);
            if (fdThumb) {
                try {
                    const stream = await openFileStreamAsync(fdThumb, innerCancel);
                    const pixbuf = await this.decodePixbufBounded(stream, THUMB_MAX_DIM, innerCancel);
                    this._onDecodedVisual(item, pixbuf);
                    const tex = Gdk.Texture.new_for_pixbuf(pixbuf);
                    this.putLru(item.id, tex);
                    return tex;
                } catch (err) {
                    console.error('Duvar freedesktop thumb fallback:', err);
                }
            }
            const stream = await openFileStreamAsync(item.thumbnail, innerCancel);
            const pixbuf = await this.decodePixbufBounded(stream, THUMB_MAX_DIM, innerCancel);
            this._onDecodedVisual(item, pixbuf);
            const tex = Gdk.Texture.new_for_pixbuf(pixbuf);
            this.putLru(item.id, tex);
            this._persistScaledThumbAsync(keyHash, pixbuf, item.rating);
            return tex;
        }

        let bytes;
        try {
            bytes = await this._http.fetchBytesWithFallback(
                [item.thumbnail, item.preview_url, item.image],
                12 * 1024 * 1024,
                innerCancel
            );
        } catch (err) {
            if (isPermanentDeadError(err))
                this.markDeadThumb(item.id);
            throw err;
        }

        const hdrDims = readImageHeaderDims(bytes);
        if (hdrDims && isDeletedPlaceholderDims(hdrDims.width, hdrDims.height, false)) {
            this.markDeadThumb(item.id);
            throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
        }
        const decodeMax = (hdrDims && hdrDims.width <= THUMB_MAX_DIM && hdrDims.height <= THUMB_MAX_DIM)
            ? 0
            : THUMB_MAX_DIM;
        const stream = Gio.MemoryInputStream.new_from_bytes(bytes);
        let pixbuf;
        try {
            pixbuf = await this.decodePixbufBounded(stream, decodeMax, innerCancel);
        } catch (err) {
            if (!innerCancel.is_cancelled())
                this.markDeadThumb(item.id);
            throw err;
        }
        if (isDeletedPlaceholderDims(pixbuf.get_width(), pixbuf.get_height(), false)) {
            this.markDeadThumb(item.id);
            throw new Error('HTTP 404 (silinmiş görsel yer tutucusu)');
        }
        this._onDecodedVisual(item, pixbuf);
        const tex = Gdk.Texture.new_for_pixbuf(pixbuf);
        this.putLru(item.id, tex);
        if (bytes.get_size() <= RAW_THUMB_SAVE_LIMIT) {
            const dest = GLib.build_filenamev([thumbsCacheDir(), `${keyHash}.img`]);
            writeFileAsync(dest, bytes).then(sz => {
                recordCacheWrite(sz);
                markCacheEntry(dest, item.rating);
                trimCacheAsync(this._cacheMib, false).catch(() => {});
            }).catch(() => {});
        } else {
            this._persistScaledThumbAsync(keyHash, pixbuf, item.rating);
        }
        return tex;
    }

    _persistScaledThumbAsync(keyHash, pixbuf, rating) {
        if (this._cancellable.is_cancelled())
            return;
        if (this._encodeQueue.length >= 24)
            this._encodeQueue.shift();
        this._encodeQueue.push({keyHash, pixbuf, rating});
        if (!this._scrolling)
            this._pumpEncodeQueue();
    }

    _pumpEncodeQueue() {
        if (this._cancellable.is_cancelled() || this._scrolling ||
            this._encodeIdleId || this._encodeQueue.length === 0)
            return;
        if (this._encodeIdleId) {
            GLib.Source.remove(this._encodeIdleId);
            this._encodeIdleId = 0;
        }
        this._encodeIdleId = GLib.timeout_add(GLib.PRIORITY_LOW, 80, () => {
            this._encodeIdleId = 0;
            if (this._cancellable.is_cancelled() || this._scrolling || this._encodeQueue.length === 0)
                return GLib.SOURCE_REMOVE;
            const job = this._encodeQueue.shift();
            const encoded = encodeScaledThumbBuffer(job.pixbuf);
            if (encoded) {
                const dest = GLib.build_filenamev([thumbsCacheDir(), `${job.keyHash}.${encoded.ext}`]);
                writeFileAsync(dest, encoded.buf).then(sz => {
                    recordCacheWrite(sz);
                    markCacheEntry(dest, job.rating);
                    trimCacheAsync(this._cacheMib, false).catch(() => {});
                }).catch(() => {});
            }
            if (this._encodeQueue.length > 0 && !this._scrolling)
                this._pumpEncodeQueue();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        this._cancellable.cancel();
        if (this._encodeIdleId) {
            GLib.Source.remove(this._encodeIdleId);
            this._encodeIdleId = 0;
        }
        this._encodeQueue = [];
        for (const task of this._thumbQueue) {
            task.innerCancel.cancel();
            task.reject(new Error('Kapatıldı'));
        }
        this._thumbQueue = [];
        for (const pending of this._thumbPending.values())
            pending.innerCancel.cancel();
        this._thumbPending.clear();
        for (const w of this._decodeWaiters) {
            if (w.cid && w.cancellable && !w.cancellable.is_cancelled())
                w.cancellable.disconnect(w.cid);
            w.reject(new Error('Kapatıldı'));
        }
        this._decodeWaiters = [];
        this._lru.clear();
    }
}
