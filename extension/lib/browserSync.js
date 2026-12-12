import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import {BROWSER_CATALOG} from './browserCatalog.js';
import {
    applyChromiumInstall, applyVivaldiInstall, discoverChromiumProfiles,
    isChromiumDirLocked, restoreChromiumMap, restoreVivaldiState,
    writeReferenceBrowserThemes,
} from './browserEngines.js';
import {isRealDir, isRegularFile, readRegularUtf8} from './browserFileUtils.js';
import {
    applyAdwaitaWebInstall, applyGeckoInstall, applySpecialEngineInstall,
    discoverGeckoProfiles, restoreAdwaitaWebMap, restoreGeckoMap, restoreSpecialMap,
} from './browserNonChromiumEngines.js';

export function defaultBrowserEnv() {
    return {
        homeDir: GLib.get_home_dir(),
        configDir: GLib.get_user_config_dir(),
        dataDir: GLib.get_user_data_dir(),
        runtimeDir: GLib.get_user_runtime_dir(),
    };
}

function resolveLocation(loc, env) {
    if (loc.base === 'config') {
        const path = GLib.build_filenamev([env.configDir, loc.sub]);
        return {kind: 'native', appId: null, path, detectPath: path};
    }
    if (loc.base === 'home') {
        const path = GLib.build_filenamev([env.homeDir, loc.sub]);
        return {kind: 'native', appId: null, path, detectPath: path};
    }
    if (loc.base === 'data') {
        const path = GLib.build_filenamev([env.dataDir, loc.sub]);
        return {kind: 'native', appId: null, path, detectPath: path};
    }
    if (loc.base === 'flatpak') {
        const appRoot = GLib.build_filenamev([env.homeDir, '.var', 'app', loc.appId]);
        const path = GLib.build_filenamev([appRoot, ...loc.sub]);
        const detectPath = loc.rootSub !== undefined ? appRoot : path;
        return {kind: 'flatpak', appId: loc.appId, path, detectPath};
    }
    if (loc.base === 'snap') {
        const path = GLib.build_filenamev([env.homeDir, 'snap', loc.snapId, ...loc.sub]);
        return {kind: 'snap', appId: null, path, detectPath: path};
    }
    return null;
}

function resolveBrowserInstallations(browser, env) {
    const out = [];
    const seen = new Set();
    const runtimeDir = env.runtimeDir ?? GLib.get_user_runtime_dir();
    for (const loc of browser.locations) {
        const resolved = resolveLocation(loc, env);
        if (!resolved || seen.has(resolved.path))
            continue;
        seen.add(resolved.path);
        if (!isRealDir(resolved.detectPath))
            continue;

        if (browser.engine === 'chromium' || browser.engine === 'vivaldi') {
            const profiles = discoverChromiumProfiles(resolved.path);
            const hasLocalState = isRegularFile(GLib.build_filenamev([resolved.path, 'Local State']));
            if (profiles.length === 0 && !hasLocalState)
                continue;
            const locked = isChromiumDirLocked(resolved.path, {
                kind: resolved.kind,
                appId: resolved.appId,
                runtimeDir,
            });
            out.push({...resolved, locked, profiles});
        } else if (browser.engine === 'gecko') {
            const profiles = discoverGeckoProfiles(resolved.path);
            const hasIni = isRegularFile(GLib.build_filenamev([resolved.path, 'profiles.ini']));
            if (profiles.length === 0 && !hasIni)
                continue;
            out.push({...resolved, locked: false, profiles});
        } else {
            out.push({...resolved, locked: false, profiles: []});
        }
    }
    return out;
}

function chromiumHasSystemTheme(installations) {
    for (const inst of installations) {
        for (const prof of inst.profiles) {
            const res = readRegularUtf8(prof.prefPath);
            if (!res.ok)
                continue;
            try {
                const prefs = JSON.parse(res.text);
                if (prefs?.extensions?.theme?.system_theme === 1)
                    return true;
            } catch (error) {
                console.error(`Duvar detect prefs (${prof.prefPath}):`, error);
            }
        }
    }
    return false;
}

export function detectBrowsers(env = defaultBrowserEnv(), ownership = null) {
    const pendingList = Array.isArray(ownership?.browsersState?.pending) ? ownership.browsersState.pending : [];
    const liveList = Array.isArray(ownership?.browsersState?.live) ? ownership.browsersState.live : [];
    return BROWSER_CATALOG.map(browser => {
        const installations = resolveBrowserInstallations(browser, env);
        const detected = installations.length > 0;
        const locked = installations.some(inst => inst.locked);
        let liveGtk = liveList.includes(browser.id);
        if (!liveGtk && detected) {
            if (browser.engine === 'adwaita-web' && installations.some(i => i.kind !== 'flatpak'))
                liveGtk = true;
            else if (browser.engine === 'chromium' || browser.engine === 'vivaldi')
                liveGtk = chromiumHasSystemTheme(installations);
        }
        return {
            id: browser.id,
            name: browser.name,
            group: browser.group,
            engine: browser.engine,
            flavor: browser.flavor,
            detected,
            locked,
            liveGtk,
            pendingLock: pendingList.includes(browser.id),
            installations,
        };
    });
}

function ensurePrevContainers(record) {
    record.browsersPrev ??= {};
    record.browsersPrev.chromium ??= {};
    record.browsersPrev.vivaldiFiles ??= {};
    record.browsersPrev.vivaldiPrefs ??= {};
    record.browsersPrev.gecko ??= {};
    record.browsersPrev.adwaitaWeb ??= {};
    record.browsersPrev.special ??= {};
    record.browsersApplied ??= {};
    record.browsersApplied.chromium ??= {};
}

export class BrowserSync {
    constructor(onLockReleased = null, customEnv = null) {
        this._onLockReleased = onLockReleased;
        this._customEnv = customEnv;
        this._lockMonitors = new Map();
        this._lockTimer = 0;
        this._lastSyncKey = null;
        this._lastPairKey = null;
        this._lastResult = null;
        this._lockDirty = false;
    }

    _env() {
        return this._customEnv ?? defaultBrowserEnv();
    }

    watchLock(userDataDir) {
        if (!isRealDir(userDataDir) || this._lockMonitors.has(userDataDir))
            return;
        try {
            const monitor = Gio.File.new_for_path(userDataDir)
                .monitor_directory(Gio.FileMonitorFlags.NONE, null);
            const signalId = monitor.connect('changed', (_m, file, _other, eventType) => {
                if (eventType !== Gio.FileMonitorEvent.DELETED &&
                    eventType !== Gio.FileMonitorEvent.MOVED_OUT)
                    return;
                if (file?.get_basename() === 'SingletonLock') {
                    this.unwatchLock(userDataDir);
                    this._scheduleLockFlush();
                }
            });
            this._lockMonitors.set(userDataDir, {monitor, signalId});
        } catch (error) {
            console.error(`Duvar lock monitor (${userDataDir}):`, error);
        }
    }

    unwatchLock(userDataDir) {
        const entry = this._lockMonitors.get(userDataDir);
        if (!entry)
            return;
        this._lockMonitors.delete(userDataDir);
        entry.monitor.disconnect(entry.signalId);
        entry.monitor.cancel();
    }

    clearMonitors() {
        if (this._lockTimer) {
            GLib.Source.remove(this._lockTimer);
            this._lockTimer = 0;
        }
        for (const entry of this._lockMonitors.values()) {
            entry.monitor.disconnect(entry.signalId);
            entry.monitor.cancel();
        }
        this._lockMonitors.clear();
        this._lastSyncKey = null;
        this._lastPairKey = null;
        this._lastResult = null;
        this._lockDirty = false;
    }

    _scheduleLockFlush() {
        this._lockDirty = true;
        if (this._lockTimer) {
            GLib.Source.remove(this._lockTimer);
            this._lockTimer = 0;
        }
        this._lockTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._lockTimer = 0;
            this._onLockReleased?.();
            return GLib.SOURCE_REMOVE;
        });
    }

    sync(pair, options, record, writeFile) {
        const {enabled = false, disabledIds = [], useGtk = true, activeDark = false} = options ?? {};
        if (!enabled || !pair) {
            this._lastSyncKey = null;
            this._lastPairKey = null;
            this._lastResult = null;
            const res = this.restore(record, writeFile);
            return {live: [], pending: [], applied: [], pendingLocks: res.pendingLocks};
        }

        const sortedDisabled = [...new Set(Array.isArray(disabledIds) ? disabledIds : [])].sort();
        const pairKey = JSON.stringify([pair.light, pair.dark]);
        const syncKey = JSON.stringify([pairKey, true, sortedDisabled, Boolean(useGtk), Boolean(activeDark)]);
        if (this._lastSyncKey === syncKey && !this._lockDirty && record.browsersState &&
            (record.browsersState.pending?.length ?? 0) === 0)
            return this._lastResult;

        const env = this._env();
        const pairChanged = this._lastPairKey !== pairKey;
        this._lockDirty = false;

        ensurePrevContainers(record);
        const disabledSet = new Set(sortedDisabled);
        const live = [];
        const pending = [];
        const applied = [];

        for (const id of disabledSet) {
            const restRes = this.restore(record, writeFile, id);
            if (restRes.pendingLocks)
                pending.push(id);
        }

        const refMarker = GLib.build_filenamev([env.dataDir, 'duvar', 'browser-themes', 'chromium-light', 'manifest.json']);
        if (pairChanged || !isRegularFile(refMarker))
            writeReferenceBrowserThemes(pair, writeFile, env);

        for (const browser of BROWSER_CATALOG) {
            if (disabledSet.has(browser.id))
                continue;
            const installations = resolveBrowserInstallations(browser, env);
            if (installations.length === 0)
                continue;

            let anyLive = false;
            let anyPending = false;
            let anyApplied = false;
            const ctx = {
                activeDark,
                useGtk,
                pairChanged,
                env,
                record,
                writeFile,
                watchLock: dir => this.watchLock(dir),
                browserId: browser.id,
            };

            for (const inst of installations) {
                let res = {state: 'skipped'};
                if (browser.engine === 'chromium')
                    res = applyChromiumInstall(inst, pair, ctx);
                else if (browser.engine === 'vivaldi')
                    res = applyVivaldiInstall(inst, pair, ctx);
                else if (browser.engine === 'gecko')
                    res = applyGeckoInstall(inst, browser, pair, ctx);
                else if (browser.engine === 'adwaita-web')
                    res = applyAdwaitaWebInstall(inst, pair, ctx);
                else
                    res = applySpecialEngineInstall(inst, browser, pair, ctx);

                if (res.state === 'live')
                    anyLive = true;
                else if (res.state === 'locked_pending')
                    anyPending = true;
                else if (res.state === 'applied' || res.state === 'unchanged')
                    anyApplied = true;
            }

            if (anyLive)
                live.push(browser.id);
            if (anyPending)
                pending.push(browser.id);
            else if (anyApplied || anyLive)
                applied.push(browser.id);
        }

        const summary = {live, pending, applied, pendingLocks: pending.length > 0};
        record.browsersState = {live, pending, applied};
        this._lastPairKey = pairKey;
        this._lastSyncKey = pending.length === 0 ? syncKey : null;
        this._lastResult = summary;
        return summary;
    }

    restore(record, writeFile, onlyBrowserId = null) {
        if (!record?.browsersPrev && !record?.browsersApplied)
            return {pendingLocks: false};

        const runtimeDir = this._env().runtimeDir ?? GLib.get_user_runtime_dir();
        const watchLock = dir => this.watchLock(dir);
        let pendingLocks = false;
        pendingLocks |= restoreVivaldiState(record, writeFile, watchLock, onlyBrowserId, runtimeDir);
        pendingLocks |= restoreChromiumMap(record, writeFile, watchLock, onlyBrowserId, runtimeDir);
        restoreGeckoMap(record, writeFile, onlyBrowserId);
        restoreAdwaitaWebMap(record, writeFile, onlyBrowserId);
        restoreSpecialMap(record, writeFile, onlyBrowserId);

        if (!onlyBrowserId && !pendingLocks) {
            delete record.browsersPrev;
            delete record.browsersApplied;
            delete record.browsersState;
            this.clearMonitors();
        } else if (!onlyBrowserId && pendingLocks) {
            const pendingIds = [...new Set([
                ...Object.values(record.browsersPrev?.chromium ?? {}).map(p => p.browserId).filter(Boolean),
                ...Object.values(record.browsersPrev?.vivaldiPrefs ?? {}).map(p => p.browserId).filter(Boolean),
            ])];
            record.browsersState = {live: [], pending: pendingIds, applied: []};
            this._lastSyncKey = null;
            this._lastResult = null;
        } else if (onlyBrowserId) {
            this._lastSyncKey = null;
        }
        return {pendingLocks: Boolean(pendingLocks)};
    }

    destroy() {
        this.clearMonitors();
    }
}
