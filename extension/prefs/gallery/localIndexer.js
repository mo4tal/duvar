import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {enrichWallpaper, expandQueryContext, LocalInventoryIndex} from './matcher.js';
import {policyAccepts, Rating} from './model.js';
import {
    cancelPendingLocalIndexSave, defaultDownloadDir, loadLocalIndexAsync, scheduleSaveLocalIndex, sha256Hex,
} from './store.js';

function deterministicHash(str, seed = 1) {
    let h = (seed ^ 0x811c9dc5) >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}

const LOCAL_SCAN_TTL_MS = 30_000;
const LOCAL_MAX_DEPTH = 4;
const LOCAL_MAX_FILES = 10_000;
const LOCAL_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'jxl', 'bmp', 'gif']);

export class LocalIndexer {
    constructor() {
        this._cancellable = new Gio.Cancellable();
        this.localInventory = new LocalInventoryIndex();
        this._localDimIndex = null;
        this._localDimLoadPromise = null;
        this._localScanCache = null;
        this._dirScanCache = new Map();
        this._dirMonitors = [];
        this._watchDebounceTimer = 0;
        this._downloadFiles = [];
        this._yieldIdleIds = new Set();
    }

    get downloadFiles() {
        return this._downloadFiles;
    }

    get localDimIndex() {
        return this._localDimIndex;
    }

    invalidate() {
        this._localScanCache = null;
        this._dirScanCache.clear();
    }

    stopWatchers() {
        if (this._watchDebounceTimer) {
            GLib.Source.remove(this._watchDebounceTimer);
            this._watchDebounceTimer = 0;
        }
        for (const mon of this._dirMonitors)
            mon.cancel();
        this._dirMonitors = [];
    }

    watchDirectories(dirs, onChanged) {
        this.stopWatchers();
        if (this._cancellable.is_cancelled() || !Array.isArray(dirs) || !onChanged)
            return;
        const unique = [...new Set(dirs.filter(
            d => typeof d === 'string' && d.startsWith('/') && GLib.file_test(d, GLib.FileTest.IS_DIR)
        ))];
        const watchTargets = [...unique];
        for (const root of unique) {
            if (watchTargets.length >= 16)
                break;
            try {
                const en = Gio.File.new_for_path(root).enumerate_children(
                    'standard::name,standard::type',
                    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
                    null
                );
                let info;
                while ((info = en.next_file(null)) !== null && watchTargets.length < 16) {
                    const name = info.get_name();
                    if (!name || name.startsWith('.') || info.get_file_type() !== Gio.FileType.DIRECTORY)
                        continue;
                    const sub = GLib.build_filenamev([root, name]);
                    if (!watchTargets.includes(sub))
                        watchTargets.push(sub);
                }
                en.close(null);
            } catch (error) {
                console.error('Duvar localIndexer subdir enum:', error);
            }
        }
        const scheduleTrigger = () => {
            if (this._cancellable.is_cancelled())
                return;
            if (this._watchDebounceTimer) {
                GLib.Source.remove(this._watchDebounceTimer);
                this._watchDebounceTimer = 0;
            }
            this._watchDebounceTimer = GLib.timeout_add(GLib.PRIORITY_LOW, 450, () => {
                this._watchDebounceTimer = 0;
                if (this._cancellable.is_cancelled())
                    return GLib.SOURCE_REMOVE;
                this.invalidate();
                onChanged();
                return GLib.SOURCE_REMOVE;
            });
        };
        for (const dir of watchTargets) {
            try {
                const mon = Gio.File.new_for_path(dir).monitor_directory(Gio.FileMonitorFlags.NONE, null);
                mon.connect('changed', (_m, file, _other, evType) => {
                    if (evType === Gio.FileMonitorEvent.CREATED ||
                        evType === Gio.FileMonitorEvent.DELETED ||
                        evType === Gio.FileMonitorEvent.MOVED_IN ||
                        evType === Gio.FileMonitorEvent.MOVED_OUT ||
                        evType === Gio.FileMonitorEvent.CHANGES_DONE_HINT) {
                        const base = file?.get_basename() || '';
                        if (base.startsWith('.'))
                            return;
                        scheduleTrigger();
                    }
                });
                this._dirMonitors.push(mon);
            } catch (error) {
                console.error('Duvar localIndexer monitor:', error);
            }
        }
    }

    _yieldIdleAsync(cancellable = null) {
        return new Promise((resolve, reject) => {
            if (this._cancellable.is_cancelled() || cancellable?.is_cancelled()) {
                reject(new Error('İptal edildi'));
                return;
            }
            let id = 0;
            id = GLib.idle_add(GLib.PRIORITY_LOW, () => {
                this._yieldIdleIds.delete(id);
                if (this._cancellable.is_cancelled() || cancellable?.is_cancelled())
                    reject(new Error('İptal edildi'));
                else
                    resolve();
                return GLib.SOURCE_REMOVE;
            });
            this._yieldIdleIds.add(id);
        });
    }

    async ensureLocalDimIndex(cancellable) {
        if (this._localDimIndex)
            return this._localDimIndex;
        if (!this._localDimLoadPromise) {
            this._localDimLoadPromise = loadLocalIndexAsync(cancellable)
                .then(entries => {
                    this._localDimIndex = entries || {};
                    return this._localDimIndex;
                })
                .catch(() => {
                    this._localDimIndex = {};
                    return this._localDimIndex;
                });
        }
        return this._localDimLoadPromise;
    }

    async scanDirFilesAsync(root, cancellable) {
        const now = Date.now();
        const hit = this._dirScanCache.get(root);
        if (hit && now - hit.scannedAt < LOCAL_SCAN_TTL_MS)
            return hit.files;
        const files = [];
        const queue = [{dirPath: root, relPrefix: '', depth: 0}];

        while (queue.length > 0 && files.length < LOCAL_MAX_FILES) {
            if (this._cancellable.is_cancelled() || cancellable?.is_cancelled())
                throw new Error('İptal edildi');
            const {dirPath, relPrefix, depth} = queue.shift();
            const gdir = Gio.File.new_for_path(dirPath);
            let en;
            try {
                en = await new Promise((resolve, reject) => {
                    gdir.enumerate_children_async(
                        'standard::name,standard::type,standard::size,time::modified',
                        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
                        GLib.PRIORITY_LOW,
                        cancellable,
                        (_src, res) => {
                            try {
                                resolve(gdir.enumerate_children_finish(res));
                            } catch (e) {
                                reject(e);
                            }
                        }
                    );
                });
            } catch (e) {
                if (cancellable?.is_cancelled())
                    throw e;
                continue;
            }
            try {
                while (files.length < LOCAL_MAX_FILES) {
                    if (this._cancellable.is_cancelled() || cancellable?.is_cancelled())
                        throw new Error('İptal edildi');
                    const infos = await new Promise((resolve, reject) => {
                        en.next_files_async(64, GLib.PRIORITY_LOW, cancellable, (_src, res) => {
                            try {
                                resolve(en.next_files_finish(res));
                            } catch (e) {
                                reject(e);
                            }
                        });
                    });
                    if (!infos || infos.length === 0)
                        break;
                    for (const info of infos) {
                        const name = info.get_name();
                        if (!name || name.startsWith('.'))
                            continue;
                        const ftype = info.get_file_type();
                        const fullPath = GLib.build_filenamev([dirPath, name]);
                        const relPath = relPrefix ? `${relPrefix}/${name}` : name;
                        if (ftype === Gio.FileType.DIRECTORY) {
                            if (depth < LOCAL_MAX_DEPTH)
                                queue.push({dirPath: fullPath, relPrefix: relPath, depth: depth + 1});
                            continue;
                        }
                        if (ftype !== Gio.FileType.REGULAR)
                            continue;
                        const dot = name.lastIndexOf('.');
                        if (dot < 0)
                            continue;
                        const ext = name.slice(dot + 1).toLowerCase();
                        if (!LOCAL_IMAGE_EXTS.has(ext))
                            continue;
                        files.push({
                            name,
                            relPath,
                            folder: relPrefix,
                            path: fullPath,
                            ext: ext === 'jpeg' ? 'jpg' : ext,
                            mtime: info.get_modification_date_time()?.to_unix() ?? 0,
                            size: info.get_size(),
                        });
                        if (files.length >= LOCAL_MAX_FILES)
                            break;
                    }
                    await this._yieldIdleAsync(cancellable);
                }
            } finally {
                en.close_async(GLib.PRIORITY_LOW, null, () => {});
            }
        }

        this._dirScanCache.set(root, {scannedAt: Date.now(), files});
        this._localScanCache = {root, scannedAt: Date.now(), files};
        return files;
    }

    async refreshLocalInventoryAsync(localDir, downloadDir, downloads = [], cancellable = null) {
        const dimIndex = await this.ensureLocalDimIndex(cancellable);
        const entries = [];
        const dlByPath = new Map();
        for (const d of (Array.isArray(downloads) ? downloads : [])) {
            if (d?.path)
                dlByPath.set(d.path, d);
        }
        const scanOne = async (dir, sourceKind) => {
            if (!dir || !dir.startsWith('/') || !GLib.file_test(dir, GLib.FileTest.IS_DIR))
                return [];
            const files = await this.scanDirFilesAsync(dir, cancellable);
            const list = [];
            for (const f of files) {
                const cached = dimIndex[f.path];
                const validCache = cached && cached.mtime === f.mtime && cached.size === f.size ? cached : null;
                const dl = dlByPath.get(f.path) || null;
                const uri = Gio.File.new_for_path(f.path).get_uri();
                const entry = {
                    path: f.path,
                    uri,
                    name: f.name,
                    relPath: f.relPath,
                    folder: f.folder,
                    ext: f.ext,
                    mtime: f.mtime,
                    size: f.size,
                    width: validCache?.w || dl?.width || 0,
                    height: validCache?.h || dl?.height || 0,
                    dhash64: validCache?.dhash64 || '',
                    mood: validCache?.mood || '',
                    colorTag: validCache?.colorTag || '',
                    remoteId: dl?.item?.id || '',
                    sourceKind,
                };
                entries.push(entry);
                list.push(entry);
            }
            return list;
        };

        const dlFiles = await scanOne(downloadDir || defaultDownloadDir(), 'download');
        if (localDir && localDir !== (downloadDir || defaultDownloadDir()))
            await scanOne(localDir, 'local');

        for (const d of (Array.isArray(downloads) ? downloads : [])) {
            if (!d?.path || !GLib.file_test(d.path, GLib.FileTest.IS_REGULAR))
                continue;
            entries.push({
                path: d.path,
                uri: Gio.File.new_for_path(d.path).get_uri(),
                name: GLib.path_get_basename(d.path),
                relPath: GLib.path_get_basename(d.path),
                folder: '',
                ext: (d.path.split('.').pop() || 'jpg').toLowerCase(),
                mtime: d.downloaded_at || 0,
                size: d.bytes || 0,
                width: d.width || 0,
                height: d.height || 0,
                dhash64: dimIndex[d.path]?.dhash64 || '',
                remoteId: d.item?.id || '',
                sourceKind: 'download',
            });
        }

        this._downloadFiles = dlFiles;
        this.localInventory.replaceAll(entries);
        return {count: this.localInventory.size, downloadFiles: dlFiles};
    }

    async searchLocal(config, page, cancellable) {
        const root = config.local_directory;
        if (!root || !GLib.file_test(root, GLib.FileTest.IS_DIR))
            throw new Error('Önce yerel resim klasörünü seç');

        const [allFiles, dimIndex] = await Promise.all([
            this.scanDirFilesAsync(root, cancellable),
            this.ensureLocalDimIndex(cancellable),
        ]);

        const queryCtx = expandQueryContext(config.query);
        const fmtList = Array.isArray(config.policy.formats) ? config.policy.formats : [];
        let filtered = allFiles.filter(f => {
            if (fmtList.length > 0 && !fmtList.includes(f.ext))
                return false;
            if (queryCtx && queryCtx.tokens.length > 0) {
                const cached = dimIndex[f.path];
                const meta = enrichWallpaper({
                    id: `local_probe:${f.path}`,
                    provider: 'Yerel',
                    title: f.relPath,
                    author: f.folder || '',
                    image: f.path,
                    local: true,
                    width: cached?.w || 0,
                    height: cached?.h || 0,
                }, cached?.dhash64 ? {dhash64: cached.dhash64, mood: cached.mood, colorTag: cached.colorTag} : null);
                const hitRaw = meta.titleFold.includes(queryCtx.raw) ||
                    queryCtx.tokens.some(t => meta.tokens.has(t) || meta.titleFold.includes(t));
                const hitExp = queryCtx.expandedTokens.some(t => meta.tokens.has(t));
                if (!hitRaw && !hitExp)
                    return false;
            }
            return true;
        });

        const order = config.gallery_order || 'source';
        const getDim = f => {
            const c = dimIndex[f.path];
            if (c && c.mtime === f.mtime && c.size === f.size)
                return c;
            return null;
        };
        if (order === 'newest') {
            filtered = filtered.slice().sort((a, b) => (b.mtime - a.mtime) || a.relPath.localeCompare(b.relPath));
        } else if (order === 'resolution') {
            filtered = filtered.slice().sort((a, b) => {
                const da = getDim(a);
                const db = getDim(b);
                const pa = da ? da.w * da.h : 0;
                const pb = db ? db.w * db.h : 0;
                if (pa === pb)
                    return a.relPath.localeCompare(b.relPath);
                if (pa === 0)
                    return 1;
                if (pb === 0)
                    return -1;
                return pb - pa;
            });
        } else if (order === 'wide') {
            filtered = filtered.slice().sort((a, b) => {
                const da = getDim(a);
                const db = getDim(b);
                const ra = da && da.h > 0 ? da.w / da.h : 0;
                const rb = db && db.h > 0 ? db.w / db.h : 0;
                if (ra === rb)
                    return a.relPath.localeCompare(b.relPath);
                if (ra === 0)
                    return 1;
                if (rb === 0)
                    return -1;
                return rb - ra;
            });
        } else if (order === 'random') {
            const rSeed = Number(config._randomSeed) || 73;
            filtered = filtered.slice().sort((a, b) => deterministicHash(a.path, rSeed) - deterministicHash(b.path, rSeed));
        } else {
            filtered = filtered.slice().sort((a, b) => a.relPath.localeCompare(b.relPath));
        }

        const pageSize = 24;
        const start = Math.max(0, page - 1) * pageSize;
        const slice = filtered.slice(start, start + pageSize);
        const items = [];
        let rejected = 0;
        let dimIndexDirty = false;
        let headerReads = 0;

        for (const f of slice) {
            if (this._cancellable.is_cancelled() || cancellable?.is_cancelled())
                break;
            let width = 0;
            let height = 0;
            let dhash64 = '';
            let mood = '';
            let colorTag = '';
            const cached = getDim(f);
            if (cached) {
                width = cached.w;
                height = cached.h;
                dhash64 = cached.dhash64 || '';
                mood = cached.mood || '';
                colorTag = cached.colorTag || '';
            } else {
                if (headerReads > 0 && headerReads % 4 === 0)
                    await this._yieldIdleAsync(cancellable);
                headerReads++;
                const [fmt, w, h] = GdkPixbuf.Pixbuf.get_file_info(f.path);
                if (fmt) {
                    width = w || 0;
                    height = h || 0;
                }
                dimIndex[f.path] = {mtime: f.mtime, size: f.size, w: width, h: height};
                dimIndexDirty = true;
            }

            const uri = Gio.File.new_for_path(f.path).get_uri();
            const item = {
                id: `local:${sha256Hex(uri)}`,
                provider: 'Yerel',
                title: f.folder ? `${f.folder}/${f.name}` : f.name,
                thumbnail: uri,
                preview_url: uri,
                image: uri,
                landing: uri,
                rating: Rating.UNKNOWN,
                tags: null,
                width,
                height,
                bytes: f.size,
                author: f.folder || '',
                license: 'Kişisel dosya',
                local: true,
                created_at: f.mtime,
                _dhash64: dhash64,
            };
            enrichWallpaper(item, dhash64 ? {dhash64, mood, colorTag, aspectRatio: width > 0 && height > 0 ? width / height : 0} : null);
            this.localInventory.upsert({
                path: f.path,
                uri,
                name: f.name,
                relPath: f.relPath,
                folder: f.folder,
                ext: f.ext,
                mtime: f.mtime,
                size: f.size,
                width,
                height,
                dhash64,
                mood,
                colorTag,
                sourceKind: 'local',
            });
            if (policyAccepts(config.policy, item))
                items.push(item);
            else
                rejected++;
        }

        if (dimIndexDirty) {
            const keys = Object.keys(dimIndex);
            if (keys.length > LOCAL_MAX_FILES) {
                for (const k of keys.slice(0, keys.length - LOCAL_MAX_FILES))
                    delete dimIndex[k];
            }
            scheduleSaveLocalIndex(dimIndex);
        }

        return {items, rejected, hasMore: filtered.length > start + pageSize};
    }

    destroy() {
        this._cancellable.cancel();
        this.stopWatchers();
        for (const id of this._yieldIdleIds)
            GLib.Source.remove(id);
        this._yieldIdleIds.clear();
        cancelPendingLocalIndexSave();
    }
}
