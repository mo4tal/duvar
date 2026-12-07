// Ultra-compact Discovery Memory (seen-history & local affinity profile) and
// cross-source deduplication engine.
//
// Each seen entry occupies ~30 bytes on disk as a compact TSV line:
//   <12-hex-idHash>\t<firstSeenSec>\t<lastSeenSec>\t<seenCount>\t<flags>\n
// At 32 bytes/entry, 100,000 seen wallpapers take ~3.2 MB, and a configurable
// 64 MiB – 5120 MiB (5 GiB) cap scales effortlessly while pruning oldest
// unengaged entries when needed.
//
// Privacy invariant: non-SFW (sketchy/adult) impressions remain RAM-only unless
// remember_sensitive is explicitly enabled, and are purged by clearSensitive().
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import {dataDir, ensureDir, sha256Hex, writeFileAsync, writeFileAtomic} from './store.js';

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

export const SeenFlag = Object.freeze({
    OPENED: 1 << 0,
    APPLIED: 1 << 1,
    FAVORITED: 1 << 2,
    DOWNLOADED: 1 << 3,
});

const MAX_AFFINITY_TAGS = 256;
const MAX_AFFINITY_PROVIDERS = 128;
const BYTES_PER_RECORD_EST = 34;

export function memoryFilePath() {
    return GLib.build_filenamev([dataDir(), 'discovery-memory.tsv']);
}

export function affinityFilePath() {
    return GLib.build_filenamev([dataDir(), 'discovery-affinity.json']);
}

export function hashItemKey(itemId) {
    return sha256Hex(String(itemId ?? '')).slice(0, 12);
}

export function aspectBucket(width, height) {
    const w = width || 0;
    const h = height || 0;
    if (w <= 0 || h <= 0) return 'unknown';
    const r = w / h;
    if (r >= 2.05) return 'ultrawide';
    if (r >= 1.2) return 'landscape';
    if (r <= 0.85) return 'portrait';
    return 'square';
}

function gcdInt(a, b) {
    let x = Math.abs(Math.round(a)) || 1;
    let y = Math.abs(Math.round(b)) || 1;
    while (y !== 0) {
        const t = x % y;
        x = y;
        y = t;
    }
    return x || 1;
}

export function formatAspectRatioLabel(width, height) {
    const w = Math.max(1, Math.round(width || 0));
    const h = Math.max(1, Math.round(height || 0));
    const r = w / h;
    const known = [
        [16 / 9, '16:9'],
        [16 / 10, '16:10'],
        [21 / 9, '21:9'],
        [32 / 9, '32:9'],
        [4 / 3, '4:3'],
        [3 / 2, '3:2'],
        [5 / 4, '5:4'],
        [9 / 16, '9:16'],
        [10 / 16, '10:16'],
        [1, '1:1'],
    ];
    for (const [kr, label] of known) {
        if (Math.abs(r - kr) <= 0.03)
            return label;
    }
    const g = gcdInt(w, h);
    const rw = Math.round(w / g);
    const rh = Math.round(h / g);
    if (rw <= 32 && rh <= 32)
        return `${rw}:${rh}`;
    return `${r.toFixed(2)}:1`;
}

export function detectAllMonitors() {
    const monitors = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    try {
        const display = Gdk.Display.get_default();
        const list = display?.get_monitors?.();
        if (list && list.get_n_items() > 0) {
            for (let i = 0; i < list.get_n_items(); i++) {
                const mon = list.get_item(i);
                const geo = mon?.get_geometry?.();
                const scale = mon?.get_scale() || mon?.get_scale_factor() || 1;
                if (geo && geo.width > 0 && geo.height > 0) {
                    const pw = Math.max(1, Math.round(geo.width * scale));
                    const ph = Math.max(1, Math.round(geo.height * scale));
                    const gx = Math.round((geo.x || 0) * scale);
                    const gy = Math.round((geo.y || 0) * scale);
                    minX = Math.min(minX, gx);
                    minY = Math.min(minY, gy);
                    maxX = Math.max(maxX, gx + pw);
                    maxY = Math.max(maxY, gy + ph);
                    monitors.push({
                        index: i,
                        width: pw,
                        height: ph,
                        ratio: pw / ph,
                        ratioLabel: formatAspectRatioLabel(pw, ph),
                        connector: String(mon?.get_connector?.() || ''),
                        model: String(mon?.get_model?.() || ''),
                        scale,
                    });
                }
            }
        }
    } catch (error) {
        console.error('Duvar discovery:', error);
    }
    if (monitors.length === 0) {
        monitors.push({
            index: 0,
            width: 1920,
            height: 1080,
            ratio: 16 / 9,
            ratioLabel: '16:9',
            connector: '',
            model: '',
            scale: 1,
        });
    }
    let primary = monitors[0];
    for (const m of monitors) {
        if (m.width * m.height > primary.width * primary.height)
            primary = m;
    }
    let spanned = null;
    if (monitors.length >= 2 && Number.isFinite(minX) && maxX > minX && maxY > minY) {
        const sw = Math.round(maxX - minX);
        const sh = Math.round(maxY - minY);
        spanned = {
            width: sw,
            height: sh,
            ratio: sw / sh,
            ratioLabel: formatAspectRatioLabel(sw, sh),
        };
    }
    return {
        primary,
        monitors,
        spanned,
    };
}

export function detectDisplayMetrics() {
    const info = detectAllMonitors();
    return {
        width: info.primary.width,
        height: info.primary.height,
        ratio: info.primary.ratio,
        ratioLabel: info.primary.ratioLabel,
        monitors: info.monitors,
        spanned: info.spanned,
    };
}

export function canonicalImageFingerprint(item) {
    const raw = String(item?.image || item?.thumbnail || '').trim();
    if (!raw) return String(item?.id || '');
    const clean = raw
        .replace(/^https?:\/\//i, '')
        .split('?')[0]
        .split('#')[0]
        .toLowerCase();
    return clean;
}

export function contentHashFingerprint(item) {
    const raw = String(item?.image || item?.thumbnail || '').trim();
    if (!raw) return '';
    const clean = raw.split('?')[0].split('#')[0].toLowerCase();
    // 32-char MD5 or 40-char SHA1 hex in booru / CDN paths (e.g., TBIB / XBooru / Danbooru / e621)
    const hexMatch = clean.match(/(?:^|[^a-f0-9])([a-f0-9]{32,40})(?:\.[a-z0-9]{2,5})?$/);
    if (hexMatch) return `md5:${hexMatch[1]}`;
    const lastSlash = clean.lastIndexOf('/');
    const base = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
    const stem = base.replace(/\.[a-z0-9]{2,5}$/, '');
    if (stem.length >= 10 && !/^(full|large|medium|small|thumb|image|photo|wallpaper|default|original)$/.test(stem) &&
        (item?.width || 0) > 0 && (item?.height || 0) > 0) {
        return `file:${stem}:${item.width}x${item.height}`;
    }
    return '';
}

export function dedupeWallpapers(items) {
    const out = [];
    const seenIds = new Set();
    const seenRemoteUrls = new Map(); // canonicalUrl -> first provider base
    const seenContentHashes = new Map(); // contentHash -> first provider base
    for (const item of items) {
        if (!item || !item.id) continue;
        if (seenIds.has(item.id)) continue;
        if (!item.local) {
            const fp = canonicalImageFingerprint(item);
            const ch = contentHashFingerprint(item);
            const prov = String(item.provider || '').split('/')[0].trim();
            if (fp) {
                const prevProv = seenRemoteUrls.get(fp);
                if (prevProv && prevProv !== prov) continue;
                if (!prevProv) seenRemoteUrls.set(fp, prov);
            }
            if (ch) {
                const prevHashProv = seenContentHashes.get(ch);
                if (prevHashProv && prevHashProv !== prov) continue;
                if (!prevHashProv) seenContentHashes.set(ch, prov);
            }
        }
        seenIds.add(item.id);
        out.push(item);
    }
    return out;
}

export class DiscoveryMemory {
    constructor(limitMib = 1024, rememberSensitive = false) {
        this._limitMib = Math.max(64, Math.min(5120, Number(limitMib) || 1024));
        this._rememberSensitive = Boolean(rememberSensitive);
        // Persisted SFW (+ optional sensitive) map: 12-hex -> {first, last, count, flags}
        this._records = new Map();
        // Session-only sensitive impressions when rememberSensitive is false
        this._ephemeral = new Map();
        // Lightweight local interest profile
        this._affinity = {
            providers: {},
            tags: {},
            aspects: {ultrawide: 0, landscape: 0, square: 0, portrait: 0},
        };
        // Keys seen for the first time during the active browse session stay stable
        // until the next search/refresh so cards never shuffle under the user's cursor.
        this._sessionNewKeys = new Set();
        this._dirty = false;
        this._saveTimer = 0;
        this._diskBytes = 0;
        this.load();
    }

    beginBrowseSession() {
        this._sessionNewKeys.clear();
    }

    setOptions(limitMib, rememberSensitive) {
        const nextLimit = Math.max(64, Math.min(5120, Number(limitMib) || 1024));
        const nextSens = Boolean(rememberSensitive);
        const changed = nextLimit !== this._limitMib || nextSens !== this._rememberSensitive;
        this._limitMib = nextLimit;
        this._rememberSensitive = nextSens;
        if (changed) {
            this._pruneIfNeeded();
            this._scheduleSave();
        }
    }

    load() {
        this._records.clear();
        const p = memoryFilePath();
        if (GLib.file_test(p, GLib.FileTest.IS_REGULAR)) {
            try {
                const [, bytes] = GLib.file_get_contents(p);
                this._diskBytes = bytes.length;
                const text = decoder.decode(bytes);
                for (const line of text.split('\n')) {
                    if (!line || line[0] === '#') continue;
                    const parts = line.split('\t');
                    if (parts.length < 5) continue;
                    const hash = parts[0];
                    if (hash.length !== 12) continue;
                    const first = parseInt(parts[1], 10) || 0;
                    const last = parseInt(parts[2], 10) || first;
                    const count = Math.max(1, parseInt(parts[3], 10) || 1);
                    const flags = parseInt(parts[4], 10) || 0;
                    this._records.set(hash, {first, last, count, flags});
                }
            } catch (error) {
                console.error('Duvar discovery:', error);
            }
        }
        const ap = affinityFilePath();
        if (GLib.file_test(ap, GLib.FileTest.IS_REGULAR)) {
            try {
                const [, bytes] = GLib.file_get_contents(ap);
                const parsed = JSON.parse(decoder.decode(bytes));
                if (parsed && typeof parsed === 'object') {
                    this._affinity = {
                        providers: parsed.providers && typeof parsed.providers === 'object' ? parsed.providers : {},
                        tags: parsed.tags && typeof parsed.tags === 'object' ? parsed.tags : {},
                        aspects: {
                            ultrawide: 0, landscape: 0, square: 0, portrait: 0,
                            ...(parsed.aspects && typeof parsed.aspects === 'object' ? parsed.aspects : {}),
                        },
                    };
                }
            } catch (error) {
                console.error('Duvar discovery:', error);
            }
        }
    }

    getEntry(itemId) {
        const key = hashItemKey(itemId);
        return this._records.get(key) || this._ephemeral.get(key) || null;
    }

    hasSeen(itemId) {
        return this.getEntry(itemId) !== null;
    }

    hasSeenBeforeSession(itemId) {
        const key = hashItemKey(itemId);
        if (this._sessionNewKeys.has(key)) return false;
        return this.getEntry(itemId) !== null;
    }

    _isSensitiveItem(item) {
        if (!item) return false;
        // User's own local wallpaper folder items carry Rating.UNKNOWN by default and are not sensitive remote feeds
        if (item.local && item.provider === 'Yerel' && item.rating === 'unknown')
            return false;
        return Boolean(item.rating && item.rating !== 'safe');
    }

    recordSeen(item, nowSec = Math.floor(Date.now() / 1000)) {
        if (!item?.id) return;
        const key = hashItemKey(item.id);
        const target = (this._isSensitiveItem(item) && !this._rememberSensitive)
            ? this._ephemeral
            : this._records;
        const prev = target.get(key);
        if (prev) {
            // Avoid counting rapid re-renders within the same 5-minute window as multiple visits
            if (nowSec - prev.last >= 300) {
                prev.count = Math.min(65535, prev.count + 1);
                prev.last = nowSec;
            } else {
                prev.last = Math.max(prev.last, nowSec);
            }
        } else {
            this._sessionNewKeys.add(key);
            target.set(key, {first: nowSec, last: nowSec, count: 1, flags: 0});
        }
        if (target === this._records)
            this._scheduleSave();
    }

    recordSeenBatch(items, nowSec = Math.floor(Date.now() / 1000)) {
        if (!Array.isArray(items) || items.length === 0) return;
        let dirty = false;
        for (const item of items) {
            if (!item?.id) continue;
            const key = hashItemKey(item.id);
            const target = (this._isSensitiveItem(item) && !this._rememberSensitive)
                ? this._ephemeral
                : this._records;
            const prev = target.get(key);
            if (prev) {
                if (nowSec - prev.last >= 300) {
                    prev.count = Math.min(65535, prev.count + 1);
                    prev.last = nowSec;
                    if (target === this._records) dirty = true;
                }
            } else {
                target.set(key, {first: nowSec, last: nowSec, count: 1, flags: 0});
                if (target === this._records) dirty = true;
            }
        }
        if (dirty) this._scheduleSave();
    }

    recordEngagement(item, flag, weight = 2, nowSec = Math.floor(Date.now() / 1000)) {
        if (!item?.id) return;
        const key = hashItemKey(item.id);
        const sensitive = this._isSensitiveItem(item);
        const target = (sensitive && !this._rememberSensitive) ? this._ephemeral : this._records;
        let rec = target.get(key);
        if (!rec) {
            this._sessionNewKeys.add(key);
            rec = {first: nowSec, last: nowSec, count: 1, flags: 0};
            target.set(key, rec);
        }
        rec.flags |= flag;
        rec.last = nowSec;

        if (!sensitive || this._rememberSensitive) {
            const prov = String(item.provider || '').split('/')[0].trim();
            if (prov) {
                const cur = Number(this._affinity.providers[prov]) || 0;
                this._affinity.providers[prov] = Math.min(100, cur + weight);
            }
            const bucket = aspectBucket(item.width, item.height) !== 'unknown'
                ? aspectBucket(item.width, item.height)
                : (item._meta?.aspectBucket || 'unknown');
            if (bucket !== 'unknown') {
                const cur = Number(this._affinity.aspects[bucket]) || 0;
                this._affinity.aspects[bucket] = Math.min(100, cur + weight);
            }
            const tagSource = (Array.isArray(item.tags) && item.tags.length > 0)
                ? item.tags
                : (Array.isArray(item._meta?.tokenList) ? item._meta.tokenList : []);
            if (tagSource.length > 0) {
                for (const raw of tagSource.slice(0, 8)) {
                    const tg = String(raw || '').trim().toLowerCase().replace(/_/g, ' ');
                    if (tg.length < 2 || tg.length > 36) continue;
                    const cur = Number(this._affinity.tags[tg]) || 0;
                    this._affinity.tags[tg] = Math.min(100, cur + weight);
                }
            }
            this._trimAffinity();
            this._scheduleSave();
        }
    }

    _trimAffinity() {
        const trimObj = (obj, max) => {
            const entries = Object.entries(obj);
            if (entries.length <= max) return obj;
            entries.sort((a, b) => b[1] - a[1]);
            return Object.fromEntries(entries.slice(0, max));
        };
        this._affinity.tags = trimObj(this._affinity.tags, MAX_AFFINITY_TAGS);
        this._affinity.providers = trimObj(this._affinity.providers, MAX_AFFINITY_PROVIDERS);
    }

    // Returns a bounded affinity bonus [0, 26] for an item based on local user preferences
    affinityBonus(item) {
        if (!item) return 0;
        let score = 0;
        const prov = String(item.provider || '').split('/')[0].trim();
        if (prov && this._affinity.providers[prov])
            score += Math.min(8, Math.log2(1 + this._affinity.providers[prov]) * 2.2);
        const bucket = aspectBucket(item.width, item.height) !== 'unknown'
            ? aspectBucket(item.width, item.height)
            : (item._meta?.aspectBucket || 'unknown');
        if (bucket !== 'unknown' && this._affinity.aspects[bucket])
            score += Math.min(5, Math.log2(1 + this._affinity.aspects[bucket]) * 1.4);
        const tagSource = (Array.isArray(item.tags) && item.tags.length > 0)
            ? item.tags
            : (Array.isArray(item._meta?.tokenList) ? item._meta.tokenList : []);
        if (tagSource.length > 0) {
            let tagHits = 0;
            for (const raw of tagSource.slice(0, 16)) {
                const tg = String(raw || '').trim().toLowerCase().replace(/_/g, ' ');
                const w = this._affinity.tags[tg];
                if (w) tagHits += Math.min(4, Math.log2(1 + w));
            }
            score += Math.min(13, tagHits);
        }
        return score;
    }

    // Returns novelty/seen adjustment:
    //   unseen -> +28 boost
    //   seen recently without engagement -> strong penalty (-48 to -88)
    //   seen & engaged -> mild penalty (-12) so it doesn't crowd out fresh picks
    noveltyDelta(itemId, nowSec = Math.floor(Date.now() / 1000), respectSession = true) {
        const key = hashItemKey(itemId);
        if (respectSession && this._sessionNewKeys.has(key)) return 28;
        const rec = this._records.get(key) || this._ephemeral.get(key) || null;
        if (!rec) return 28;
        if (rec.flags > 0) return -12;
        const ageHours = Math.max(0, (nowSec - rec.last) / 3600);
        let penalty = ageHours < 24 ? -48
            : ageHours < 168 ? -36
                : ageHours < 720 ? -20
                    : -10;
        if (rec.count > 1)
            penalty -= Math.min(40, (rec.count - 1) * 10);
        return penalty;
    }

    _pruneIfNeeded() {
        const maxBytes = this._limitMib * 1024 * 1024;
        const maxEntries = Math.max(1000, Math.floor(maxBytes / BYTES_PER_RECORD_EST));
        if (this._records.size <= maxEntries) return;
        // Evict oldest unengaged entries first; preserve applied/favorited/downloaded items
        const arr = [...this._records.entries()];
        arr.sort((a, b) => {
            const engagedA = a[1].flags > 0 ? 1 : 0;
            const engagedB = b[1].flags > 0 ? 1 : 0;
            if (engagedA !== engagedB) return engagedA - engagedB;
            return a[1].last - b[1].last;
        });
        const dropCount = this._records.size - Math.floor(maxEntries * 0.9);
        for (let i = 0; i < dropCount && i < arr.length; i++)
            this._records.delete(arr[i][0]);
    }

    _scheduleSave() {
        this._dirty = true;
        if (this._saveTimer) return;
        this._saveTimer = GLib.timeout_add(GLib.PRIORITY_LOW, 4000, () => {
            this._saveTimer = 0;
            this.flush(false);
            return GLib.SOURCE_REMOVE;
        });
    }

    flush(sync = true) {
        if (this._saveTimer) {
            GLib.Source.remove(this._saveTimer);
            this._saveTimer = 0;
        }
        if (!this._dirty) return;
        this._dirty = false;
        this._pruneIfNeeded();
        try {
            ensureDir(dataDir(), 0o700);
            const lines = ['#duvar-memory-v1'];
            for (const [hash, r] of this._records.entries())
                lines.push(`${hash}\t${r.first}\t${r.last}\t${r.count}\t${r.flags}`);
            const body = `${lines.join('\n')}\n`;
            this._diskBytes = body.length;
            const memBytes = encoder.encode(body);
            const affBytes = encoder.encode(`${JSON.stringify(this._affinity)}\n`);
            if (sync) {
                writeFileAtomic(memoryFilePath(), memBytes, 0o600);
                writeFileAtomic(affinityFilePath(), affBytes, 0o600);
            } else {
                writeFileAsync(memoryFilePath(), memBytes).catch(() => {});
                writeFileAsync(affinityFilePath(), affBytes).catch(() => {});
            }
        } catch (error) {
            console.error('Duvar discovery:', error);
        }
    }

    clearSensitive() {
        this._ephemeral.clear();
    }

    clearAll() {
        this._records.clear();
        this._ephemeral.clear();
        this._sessionNewKeys.clear();
        this._affinity = {
            providers: {},
            tags: {},
            aspects: {ultrawide: 0, landscape: 0, square: 0, portrait: 0},
        };
        this._diskBytes = 0;
        this._dirty = false;
        if (this._saveTimer) {
            GLib.Source.remove(this._saveTimer);
            this._saveTimer = 0;
        }
        try { GLib.unlink(memoryFilePath()); } catch (error) {
            console.error('Duvar discovery:', error);
        }
        try { GLib.unlink(affinityFilePath()); } catch (error) {
            console.error('Duvar discovery:', error);
        }
    }

    stats() {
        return {
            count: this._records.size + this._ephemeral.size,
            persisted: this._records.size,
            bytes: this._diskBytes,
            limitMib: this._limitMib,
        };
    }

    destroy() {
        this.flush(true);
    }
}
