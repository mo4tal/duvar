// Persistent storage, XDG paths, cache trimming, trash/restore, wallpaper undo,
// diagnostics ring buffer, and optional GNOME Keyring (libsecret) integration.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {defaultConfig, persistentConfig, Rating, validateConfig} from './model.js';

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

export function trashDir() {
    return GLib.build_filenamev([dataDir(), 'trash']);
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

export function writeFileAtomic(path, content, mode = 0o600) {
    ensureDir(GLib.path_get_dirname(path), 0o700);
    const bytes = typeof content === 'string' ? encoder.encode(content) : content;
    if (typeof GLib.file_set_contents_full === 'function')
        return GLib.file_set_contents_full(path, bytes, GLib.FileSetContentsFlags.NONE, mode);
    return GLib.file_set_contents(path, bytes);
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
    if (raw && typeof raw.schema_version === 'number' && raw.schema_version > 2) {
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

// Downloaded library records
export function loadDownloads() {
    const path = GLib.build_filenamev([dataDir(), 'downloads.json']);
    const raw = readJsonFile(path, []);
    if (!Array.isArray(raw)) return [];
    return raw.filter(r => r && r.item && typeof r.path === 'string');
}

export function saveDownloads(records) {
    const path = GLib.build_filenamev([dataDir(), 'downloads.json']);
    try {
        writeFileAtomic(path, JSON.stringify(records, null, 2) + '\n', 0o600);
    } catch (e) {
        console.error('Duvar saveDownloads:', e);
    }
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
    try {
        writeFileAtomic(path, JSON.stringify({schema_version: 2, jobs}, null, 2) + '\n', 0o600);
    } catch (e) {
        console.error('Duvar saveQueue:', e);
    }
}

// Sensitive cache tagging & cache stats/trimming
function sensitiveSetPath() {
    return GLib.build_filenamev([cacheDir(), 'sensitive.json']);
}

let sensitiveCache = null;

function loadSensitiveSet() {
    if (sensitiveCache) return sensitiveCache;
    const raw = readJsonFile(sensitiveSetPath(), []);
    sensitiveCache = new Set(Array.isArray(raw) ? raw.filter(s => typeof s === 'string') : []);
    return sensitiveCache;
}

function saveSensitiveSet() {
    if (!sensitiveCache) return;
    try {
        writeFileAtomic(sensitiveSetPath(), JSON.stringify([...sensitiveCache]), 0o600);
    } catch {}
}

export function markCacheEntry(filePath, rating) {
    if (rating === Rating.SKETCHY || rating === Rating.ADULT) {
        const set = loadSensitiveSet();
        if (!set.has(filePath)) {
            set.add(filePath);
            saveSensitiveSet();
        }
    }
}

function walkFiles(dir) {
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
    } catch {}
    return out;
}

export function cacheStats() {
    const thumbs = walkFiles(thumbsCacheDir());
    const originals = walkFiles(originalsCacheDir());
    let bytes = 0;
    for (const f of thumbs) bytes += f.size;
    for (const f of originals) bytes += f.size;
    return {
        bytes,
        thumbnails: thumbs.length,
        originals: originals.length,
    };
}

let lastTrimMs = 0;

export function trimCache(maxMib = 256, force = false) {
    const now = Date.now();
    if (!force && now - lastTrimMs < 15000) return;
    lastTrimMs = now;
    const maxBytes = Math.max(32, maxMib) * 1024 * 1024;
    const files = [...walkFiles(thumbsCacheDir()), ...walkFiles(originalsCacheDir())];
    let total = files.reduce((acc, f) => acc + f.size, 0);
    if (total <= maxBytes) return;
    files.sort((a, b) => a.mtime - b.mtime);
    const sens = loadSensitiveSet();
    let sensChanged = false;
    for (const f of files) {
        if (total <= maxBytes * 0.85) break;
        try {
            Gio.File.new_for_path(f.path).delete(null);
            total -= f.size;
            if (sens.delete(f.path)) sensChanged = true;
        } catch {}
    }
    if (sensChanged) saveSensitiveSet();
}

export function clearThumbnailCache() {
    let removed = 0;
    const sens = loadSensitiveSet();
    let sensChanged = false;
    for (const f of [...walkFiles(thumbsCacheDir()), ...walkFiles(originalsCacheDir())]) {
        try {
            Gio.File.new_for_path(f.path).delete(null);
            removed++;
            if (sens.delete(f.path)) sensChanged = true;
        } catch {}
    }
    if (sensChanged) saveSensitiveSet();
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
        } catch {}
        sens.delete(p);
    }
    saveSensitiveSet();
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

export function exportDiagnostics(destPath) {
    const payload = {
        app: 'Duvar',
        version: '0.7.1',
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

export async function loadWallhavenKey() {
    const Secret = await getSecret();
    if (!Secret) return '';
    return new Promise(resolve => {
        try {
            Secret.password_lookup(secretSchema(Secret), {service: 'wallhaven'}, null, (_src, res) => {
                try {
                    const key = Secret.password_lookup_finish(res);
                    resolve(key || '');
                } catch {
                    resolve('');
                }
            });
        } catch {
            resolve('');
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
