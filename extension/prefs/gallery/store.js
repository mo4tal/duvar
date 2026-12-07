// Persistent storage, XDG paths, async non-blocking cache & local index,
// trash/restore, wallpaper undo, diagnostics ring buffer, and GNOME Keyring (libsecret).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {APP_VERSION, CURRENT_SCHEMA_VERSION, defaultConfig, persistentConfig, Rating, validateConfig} from './model.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

export function configDir() {
    return GLib.build_filenamev([GLib.get_user_config_dir(), 'duvar']);
}

export function dataDir() {
    return GLib.build_filenamev([GLib.get_user_data_dir(), 'duvar']);
}

export function cacheDir() {
    return GLib.build_filenamev([GLib.get_user_cache_dir(), 'duvar']);
}

export function thumbsCacheDir() {
    return GLib.build_filenamev([cacheDir(), 'thumbs']);
}

export function originalsCacheDir() {
    return GLib.build_filenamev([cacheDir(), 'originals']);
}

export function searchCacheDir() {
    return GLib.build_filenamev([cacheDir(), 'search-cache']);
}

export function localIndexPath() {
    return GLib.build_filenamev([cacheDir(), 'local-index.json']);
}

export function trashDir() {
    return GLib.build_filenamev([dataDir(), 'trash']);
}

export function framedDir() {
    return GLib.build_filenamev([dataDir(), 'framed']);
}

export function pruneFramedWallpapers(maxKeep = 24) {
    const dir = framedDir();
    if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return 0;
    const activePaths = new Set();
    try {
        const bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        for (const key of ['picture-uri', 'picture-uri-dark']) {
            const uri = bg.get_string(key);
            if (uri && uri.startsWith('file://')) {
                const p = Gio.File.new_for_uri(uri).get_path();
                if (p) activePaths.add(p);
            }
        }
    } catch (error) {
        console.error('Duvar store:', error);
    }
    const entries = [];
    let d;
    try {
        d = Gio.File.new_for_path(dir).enumerate_children(
            'standard::name,standard::type,time::modified',
            Gio.FileQueryInfoFlags.NONE,
            null
        );
        let info;
        while ((info = d.next_file(null)) !== null) {
            if (info.get_file_type() !== Gio.FileType.REGULAR) continue;
            const path = GLib.build_filenamev([dir, info.get_name()]);
            if (activePaths.has(path)) continue;
            entries.push({path, mtime: info.get_modification_date_time()?.to_unix?.() || 0});
        }
    } catch (error) {
        console.error('Duvar store:', error);
    } finally {
        if (d)
            d.close(null);
    }
    if (entries.length <= maxKeep) return 0;
    entries.sort((a, b) => b.mtime - a.mtime);
    let removed = 0;
    for (const entry of entries.slice(maxKeep)) {
        try {
            if (GLib.unlink(entry.path) === 0) removed++;
        } catch (error) {
            console.error('Duvar store:', error);
        }
    }
    return removed;
}

export function defaultDownloadDir() {
    const pics = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) || GLib.get_home_dir();
    return GLib.build_filenamev([pics, 'Duvar']);
}

export function ensureDir(path, mode = 0o700) {
    GLib.mkdir_with_parents(path, mode);
    return path;
}

export function sha256Hex(text) {
    return GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, String(text), -1);
}

export function md5Hex(text) {
    return GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, String(text), -1);
}

export function writeFileAtomic(path, content, mode = 0o600) {
    ensureDir(GLib.path_get_dirname(path), 0o700);
    const bytes = typeof content === 'string' ? encoder.encode(content) : content;
    return GLib.file_set_contents_full(path, bytes, GLib.FileSetContentsFlags.NONE, mode);
}

/**
 * Non-blocking async write for cache files and background persistence (never blocks GTK main thread).
 */
export function writeFileAsync(path, content, cancellable = null) {
    ensureDir(GLib.path_get_dirname(path), 0o700);
    const gbytes = content instanceof GLib.Bytes
        ? content
        : new GLib.Bytes(typeof content === 'string' ? encoder.encode(content) : content);
    const file = Gio.File.new_for_path(path);
    return new Promise((resolve, reject) => {
        file.replace_contents_bytes_async(
            gbytes,
            null,
            false,
            Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION,
            cancellable,
            (_src, res) => {
                try {
                    file.replace_contents_finish(res);
                    resolve(gbytes.get_size());
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

export function readFileBytesAsync(uriOrPath, cancellable = null) {
    const file = uriOrPath.startsWith('file://')
        ? Gio.File.new_for_uri(uriOrPath)
        : Gio.File.new_for_path(uriOrPath);
    return new Promise((resolve, reject) => {
        file.load_bytes_async(cancellable, (_src, res) => {
            try {
                const [bytes] = file.load_bytes_finish(res);
                resolve(bytes);
            } catch (e) {
                reject(e);
            }
        });
    });
}

export function readJsonFile(path, fallback) {
    try {
        if (!GLib.file_test(path, GLib.FileTest.IS_REGULAR))
            return fallback;
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok) return fallback;
        return JSON.parse(decoder.decode(bytes));
    } catch {
        return fallback;
    }
}

export async function readJsonFileAsync(path, fallback, cancellable = null) {
    try {
        const bytes = await readFileBytesAsync(path, cancellable);
        const raw = bytes.get_data();
        if (!raw || raw.length === 0) return fallback;
        return JSON.parse(decoder.decode(raw));
    } catch {
        return fallback;
    }
}

let configWritable = true;

export function isConfigWritable() {
    return configWritable;
}

export function loadConfig() {
    const testEnv = GLib.getenv('DUVAR_TEST_CONFIGURATION');
    if (testEnv) {
        try {
            const parsed = JSON.parse(testEnv);
            configWritable = true;
            return validateConfig(parsed);
        } catch {
            return defaultConfig();
        }
    }
    const path = GLib.build_filenamev([configDir(), 'preferences.json']);
    const raw = readJsonFile(path, null);
    if (raw && typeof raw.schema_version === 'number' && raw.schema_version > CURRENT_SCHEMA_VERSION) {
        configWritable = false;
        return validateConfig(raw);
    }
    configWritable = true;
    return validateConfig(raw);
}

export function saveConfig(cfg) {
    if (!configWritable) return false;
    const path = GLib.build_filenamev([configDir(), 'preferences.json']);
    try {
        const clean = persistentConfig(validateConfig(cfg));
        writeFileAtomic(path, JSON.stringify(clean, null, 2) + '\n', 0o600);
        return true;
    } catch (e) {
        console.error('Duvar saveConfig:', e);
        return false;
    }
}

export async function saveConfigAsync(cfg) {
    if (!configWritable) return false;
    const path = GLib.build_filenamev([configDir(), 'preferences.json']);
    try {
        const clean = persistentConfig(validateConfig(cfg));
        await writeFileAsync(path, JSON.stringify(clean, null, 2) + '\n');
        return true;
    } catch (e) {
        console.error('Duvar saveConfigAsync:', e);
        return false;
    }
}

// Downloaded library records
export function loadDownloads() {
    const path = GLib.build_filenamev([dataDir(), 'downloads.json']);
    const raw = readJsonFile(path, []);
    if (!Array.isArray(raw)) return [];
    return raw.filter(r => r && r.item && typeof r.path === 'string');
}

export function saveDownloads(records) {
    const path = GLib.build_filenamev([dataDir(), 'downloads.json']);
    writeFileAsync(path, JSON.stringify(records, null, 2) + '\n').catch(e => {
        console.error('Duvar saveDownloads:', e);
    });
}

// Persistent download queue
export function loadQueue() {
    const path = GLib.build_filenamev([dataDir(), 'queue.json']);
    const raw = readJsonFile(path, null);
    if (raw && Array.isArray(raw.jobs)) return raw.jobs;
    if (Array.isArray(raw)) return raw;
    return [];
}

export function saveQueue(jobs) {
    const path = GLib.build_filenamev([dataDir(), 'queue.json']);
    writeFileAsync(path, JSON.stringify({schema_version: 2, jobs}, null, 2) + '\n').catch(e => {
        console.error('Duvar saveQueue:', e);
    });
}

// Local folder persistent metadata index (avoids re-reading image headers across sessions)
let localIndexSaveTimer = 0;

export async function loadLocalIndexAsync(cancellable = null) {
    const data = await readJsonFileAsync(localIndexPath(), null, cancellable);
    if (data && typeof data === 'object' && data.entries && typeof data.entries === 'object')
        return data.entries;
    return {};
}

export function scheduleSaveLocalIndex(entries) {
    if (localIndexSaveTimer) GLib.Source.remove(localIndexSaveTimer);
    localIndexSaveTimer = GLib.timeout_add(GLib.PRIORITY_LOW, 1500, () => {
        localIndexSaveTimer = 0;
        writeFileAsync(localIndexPath(), JSON.stringify({schema_version: 1, entries})).catch(() => {});
        return GLib.SOURCE_REMOVE;
    });
}

export function cancelPendingLocalIndexSave() {
    if (localIndexSaveTimer) {
        GLib.Source.remove(localIndexSaveTimer);
        localIndexSaveTimer = 0;
    }
}

// Sensitive cache tagging (debounced & async — zero fsync spam on UI thread!)
function sensitiveSetPath() {
    return GLib.build_filenamev([cacheDir(), 'sensitive.json']);
}

let sensitiveCache = null;
let sensitiveDirty = false;
let sensitiveTimer = 0;

function loadSensitiveSet() {
    if (sensitiveCache) return sensitiveCache;
    const raw = readJsonFile(sensitiveSetPath(), []);
    sensitiveCache = new Set(Array.isArray(raw) ? raw.filter(s => typeof s === 'string') : []);
    return sensitiveCache;
}

function scheduleSaveSensitiveSet() {
    sensitiveDirty = true;
    if (sensitiveTimer) return;
    sensitiveTimer = GLib.timeout_add(GLib.PRIORITY_LOW, 2000, () => {
        sensitiveTimer = 0;
        if (!sensitiveDirty || !sensitiveCache) return GLib.SOURCE_REMOVE;
        sensitiveDirty = false;
        writeFileAsync(sensitiveSetPath(), JSON.stringify([...sensitiveCache])).catch(() => {});
        return GLib.SOURCE_REMOVE;
    });
}

export function flushSensitiveCache() {
    if (sensitiveTimer) {
        GLib.Source.remove(sensitiveTimer);
        sensitiveTimer = 0;
    }
    if (sensitiveDirty && sensitiveCache) {
        sensitiveDirty = false;
        try {
            writeFileAtomic(sensitiveSetPath(), JSON.stringify([...sensitiveCache]), 0o600);
        } catch (error) {
            console.error('Duvar store:', error);
        }
    }
}

export function markCacheEntry(filePath, rating) {
    if (rating === Rating.SKETCHY || rating === Rating.ADULT) {
        const set = loadSensitiveSet();
        if (!set.has(filePath)) {
            set.add(filePath);
            scheduleSaveSensitiveSet();
        }
    }
}

// Async directory walker for cache directories (never blocks GTK main thread)
async function walkFilesAsync(dir, cancellable = null) {
    const out = [];
    const gdir = Gio.File.new_for_path(dir);
    let en;
    try {
        en = await new Promise((resolve, reject) => {
            gdir.enumerate_children_async(
                'standard::name,standard::size,time::modified',
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
                GLib.PRIORITY_LOW,
                cancellable,
                (_src, res) => {
                    try { resolve(gdir.enumerate_children_finish(res)); } catch (e) { reject(e); }
                }
            );
        });
    } catch {
        return out;
    }
    try {
        while (!cancellable?.is_cancelled()) {
            const infos = await new Promise((resolve, reject) => {
                en.next_files_async(64, GLib.PRIORITY_LOW, cancellable, (_src, res) => {
                    try { resolve(en.next_files_finish(res)); } catch (e) { reject(e); }
                });
            });
            if (!infos || infos.length === 0) break;
            for (const info of infos) {
                const p = GLib.build_filenamev([dir, info.get_name()]);
                out.push({
                    path: p,
                    size: info.get_size(),
                    mtime: info.get_modification_date_time()?.to_unix() ?? 0,
                });
            }
        }
    } catch (error) {
        console.error('Duvar store:', error);
    } finally {
        en.close_async(GLib.PRIORITY_LOW, null, () => {});
    }
    return out;
}

function walkFilesSync(dir) {
    const out = [];
    if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return out;
    try {
        const gdir = Gio.File.new_for_path(dir);
        const en = gdir.enumerate_children('standard::name,standard::size,time::modified', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        let info;
        while ((info = en.next_file(null)) !== null) {
            const p = GLib.build_filenamev([dir, info.get_name()]);
            out.push({
                path: p,
                size: info.get_size(),
                mtime: info.get_modification_date_time()?.to_unix() ?? 0,
            });
        }
        en.close(null);
    } catch (error) {
        console.error('Duvar store:', error);
    }
    return out;
}

function deleteFileAsync(path) {
    return new Promise(resolve => {
        const f = Gio.File.new_for_path(path);
        f.delete_async(GLib.PRIORITY_LOW, null, (_src, res) => {
            try { f.delete_finish(res); resolve(true); } catch { resolve(false); }
        });
    });
}

export function cacheStats() {
    const thumbs = walkFilesSync(thumbsCacheDir());
    const originals = walkFilesSync(originalsCacheDir());
    let bytes = 0;
    for (const f of thumbs) bytes += f.size;
    for (const f of originals) bytes += f.size;
    return {
        bytes,
        thumbnails: thumbs.length,
        originals: originals.length,
    };
}

export async function cacheStatsAsync(cancellable = null) {
    const [thumbs, originals] = await Promise.all([
        walkFilesAsync(thumbsCacheDir(), cancellable),
        walkFilesAsync(originalsCacheDir(), cancellable),
    ]);
    let bytes = 0;
    for (const f of thumbs) bytes += f.size;
    for (const f of originals) bytes += f.size;
    estimatedCacheBytes = bytes;
    return {
        bytes,
        thumbnails: thumbs.length,
        originals: originals.length,
    };
}

let lastTrimMs = 0;
let trimInFlight = false;
let estimatedCacheBytes = -1;

export function recordCacheWrite(bytes) {
    if (estimatedCacheBytes >= 0 && bytes > 0)
        estimatedCacheBytes += bytes;
}

export function trimCacheAsync(maxMib = 256, force = false) {
    const now = Date.now();
    const maxBytes = Math.max(32, Number(maxMib) || 256) * 1024 * 1024;
    if (trimInFlight) return Promise.resolve();
    if (!force) {
        if (estimatedCacheBytes >= 0 && estimatedCacheBytes <= maxBytes) return Promise.resolve();
        if (now - lastTrimMs < 45000) return Promise.resolve();
    }
    lastTrimMs = now;
    trimInFlight = true;
    return (async () => {
        try {
            const [thumbs, originals] = await Promise.all([
                walkFilesAsync(thumbsCacheDir()),
                walkFilesAsync(originalsCacheDir()),
            ]);
            const files = [...thumbs, ...originals];
            let total = files.reduce((acc, f) => acc + f.size, 0);
            estimatedCacheBytes = total;
            if (total <= maxBytes) return;
            files.sort((a, b) => a.mtime - b.mtime);
            const sens = loadSensitiveSet();
            let sensChanged = false;
            for (const f of files) {
                if (total <= maxBytes * 0.85) break;
                if (await deleteFileAsync(f.path)) {
                    total -= f.size;
                    if (sens.delete(f.path)) sensChanged = true;
                }
            }
            estimatedCacheBytes = total;
            if (sensChanged) scheduleSaveSensitiveSet();
        } finally {
            trimInFlight = false;
        }
    })();
}

// Keep legacy sync export name delegating to async trim so no caller blocks UI
export function trimCache(maxMib = 256, force = false) {
    trimCacheAsync(maxMib, force).catch(() => {});
}

export async function clearThumbnailCacheAsync() {
    let removed = 0;
    const sens = loadSensitiveSet();
    let sensChanged = false;
    const [thumbs, originals, searches] = await Promise.all([
        walkFilesAsync(thumbsCacheDir()),
        walkFilesAsync(originalsCacheDir()),
        walkFilesAsync(searchCacheDir()),
    ]);
    for (const f of [...thumbs, ...originals, ...searches]) {
        if (await deleteFileAsync(f.path)) {
            removed++;
            if (sens.delete(f.path)) sensChanged = true;
        }
    }
    estimatedCacheBytes = 0;
    if (sensChanged) scheduleSaveSensitiveSet();
    return removed;
}

export function clearThumbnailCache() {
    let removed = 0;
    const sens = loadSensitiveSet();
    let sensChanged = false;
    for (const f of [...walkFilesSync(thumbsCacheDir()), ...walkFilesSync(originalsCacheDir())]) {
        try {
            Gio.File.new_for_path(f.path).delete(null);
            removed++;
            if (sens.delete(f.path)) sensChanged = true;
        } catch (error) {
            console.error('Duvar store:', error);
        }
    }
    estimatedCacheBytes = 0;
    if (sensChanged) scheduleSaveSensitiveSet();
    return removed;
}

export async function clearSensitiveCacheAsync() {
    const sens = loadSensitiveSet();
    let removed = 0;
    for (const p of [...sens]) {
        if (await deleteFileAsync(p)) removed++;
        sens.delete(p);
    }
    estimatedCacheBytes = -1;
    scheduleSaveSensitiveSet();
    return removed;
}

export function clearSensitiveCache() {
    const sens = loadSensitiveSet();
    let removed = 0;
    for (const p of [...sens]) {
        try {
            if (GLib.file_test(p, GLib.FileTest.IS_REGULAR)) {
                Gio.File.new_for_path(p).delete(null);
                removed++;
            }
        } catch (error) {
            console.error('Duvar store:', error);
        }
        sens.delete(p);
    }
    estimatedCacheBytes = -1;
    scheduleSaveSensitiveSet();
    return removed;
}

// Trash & restore for downloaded wallpapers
export function trashFile(path) {
    if (!path || !GLib.file_test(path, GLib.FileTest.IS_REGULAR))
        throw new Error('Dosya bulunamadı');
    ensureDir(trashDir(), 0o700);
    const id = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const dest = GLib.build_filenamev([trashDir(), `${id}-${GLib.path_get_basename(path)}`]);
    Gio.File.new_for_path(path).move(Gio.File.new_for_path(dest), Gio.FileCopyFlags.NONE, null, null);
    return {originalPath: path, trashPath: dest};
}

export function restoreTrashedFile(token) {
    if (!token || !GLib.file_test(token.trashPath, GLib.FileTest.IS_REGULAR))
        throw new Error('Çöp kutusunda dosya bulunamadı');
    if (GLib.file_test(token.originalPath, GLib.FileTest.EXISTS))
        throw new Error('Hedef konumda zaten bir dosya var');
    ensureDir(GLib.path_get_dirname(token.originalPath), 0o755);
    Gio.File.new_for_path(token.trashPath).move(Gio.File.new_for_path(token.originalPath), Gio.FileCopyFlags.NONE, null, null);
    return token.originalPath;
}

// Wallpaper apply & undo via org.gnome.desktop.background
const undoStack = [];

export function applyWallpaper(uri, target = 'both') {
    const bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    const prevLight = bg.get_string('picture-uri');
    const prevDark = bg.get_string('picture-uri-dark');
    undoStack.push({light: prevLight, dark: prevDark});
    if (undoStack.length > 20) undoStack.shift();
    if (target === 'light' || target === 'both')
        bg.set_string('picture-uri', uri);
    if (target === 'dark' || target === 'both')
        bg.set_string('picture-uri-dark', uri);
    if (bg.settings_schema?.has_key('picture-options') && bg.get_string('picture-options') === 'none')
        bg.set_string('picture-options', 'zoom');
    Gio.Settings.sync();
    return {prevLight, prevDark};
}

export function canUndoWallpaper() {
    return undoStack.length > 0;
}

export function undoWallpaper() {
    const prev = undoStack.pop();
    if (!prev) return false;
    const bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    bg.set_string('picture-uri', prev.light);
    bg.set_string('picture-uri-dark', prev.dark);
    Gio.Settings.sync();
    return true;
}

// Diagnostics ring buffer (last 256 events; never stores secrets or images)
const diagEvents = [];

export function logDiag(scope, event, detail = '') {
    diagEvents.push({
        ts: new Date().toISOString(),
        scope,
        event,
        detail: String(detail).slice(0, 240),
    });
    if (diagEvents.length > 256)
        diagEvents.shift();
}

export async function exportDiagnosticsAsync(destPath) {
    const payload = {
        app: 'Duvar',
        version: APP_VERSION,
        exported_at: new Date().toISOString(),
        cache: await cacheStatsAsync(),
        events: diagEvents.slice(),
    };
    await writeFileAsync(destPath, JSON.stringify(payload, null, 2) + '\n');
    return destPath;
}

export function exportDiagnostics(destPath) {
    const payload = {
        app: 'Duvar',
        version: APP_VERSION,
        exported_at: new Date().toISOString(),
        cache: cacheStats(),
        events: diagEvents.slice(),
    };
    writeFileAtomic(destPath, JSON.stringify(payload, null, 2) + '\n', 0o600);
    return destPath;
}

// Optional GNOME Keyring (libsecret) for Wallhaven API key
let secretMod = undefined;

async function getSecret() {
    if (secretMod !== undefined) return secretMod;
    try {
        const mod = await import('gi://Secret?version=1');
        secretMod = mod.default;
    } catch {
        secretMod = null;
    }
    return secretMod;
}

function secretSchema(Secret) {
    return Secret.Schema.new(
        'io.github.mo4tal.Duvar.WallhavenKey',
        Secret.SchemaFlags.NONE,
        {service: Secret.SchemaAttributeType.STRING}
    );
}

export async function loadWallhavenKey(timeoutMs = 1500) {
    const Secret = await getSecret();
    if (!Secret) return '';
    return new Promise(resolve => {
        let settled = false;
        const cancel = new Gio.Cancellable();
        const tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
            if (!settled) {
                settled = true;
                cancel.cancel();
                resolve('');
            }
            return GLib.SOURCE_REMOVE;
        });
        const finish = val => {
            if (settled) return;
            settled = true;
            GLib.Source.remove(tid);
            resolve(val || '');
        };
        try {
            Secret.password_lookup(secretSchema(Secret), {service: 'wallhaven'}, cancel, (_src, res) => {
                try {
                    finish(Secret.password_lookup_finish(res));
                } catch {
                    finish('');
                }
            });
        } catch {
            finish('');
        }
    });
}

export async function saveWallhavenKey(value) {
    const Secret = await getSecret();
    if (!Secret) return false;
    const clean = String(value ?? '').trim();
    return new Promise(resolve => {
        try {
            if (!clean) {
                Secret.password_clear(secretSchema(Secret), {service: 'wallhaven'}, null, (_src, res) => {
                    try { Secret.password_clear_finish(res); resolve(true); } catch { resolve(false); }
                });
            } else {
                Secret.password_store(
                    secretSchema(Secret),
                    {service: 'wallhaven'},
                    Secret.COLLECTION_DEFAULT,
                    'Duvar Wallhaven API Key',
                    clean,
                    null,
                    (_src, res) => {
                        try { Secret.password_store_finish(res); resolve(true); } catch { resolve(false); }
                    }
                );
            }
        } catch {
            resolve(false);
        }
    });
}

export function cleanupStoreTimers() {
    if (localIndexSaveTimer) {
        GLib.Source.remove(localIndexSaveTimer);
        localIndexSaveTimer = 0;
    }
    if (sensitiveTimer) {
        GLib.Source.remove(sensitiveTimer);
        sensitiveTimer = 0;
    }
}
