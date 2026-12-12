import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {
    isRealDir, isRegularFile, listChildNames, readRegularUtf8,
    rmdirIfEmpty, unlinkIfRegular, writeIfChanged,
} from './browserFileUtils.js';
import {
    chromiumManifestTheme, chromiumPrefsSeed, vivaldiThemeCss, vivaldiThemeJson,
} from './browserPalettes.js';

const SELF_UID = (() => {
    try {
        const info = Gio.File.new_for_path('/proc/self').query_info('unix::uid', Gio.FileQueryInfoFlags.NONE, null);
        return info.get_attribute_uint32('unix::uid');
    } catch (error) {
        console.error('Duvar self uid lookup:', error);
        return null;
    }
})();

function isHostProcessAlive(pidStr) {
    if (!/^\d+$/.test(pidStr) || pidStr === '1')
        return false;
    const procPath = `/proc/${pidStr}`;
    try {
        const info = Gio.File.new_for_path(procPath).query_info(
            'standard::type,unix::uid',
            Gio.FileQueryInfoFlags.NONE,
            null
        );
        if (info.get_file_type() !== Gio.FileType.DIRECTORY)
            return false;
        if (SELF_UID !== null && info.get_attribute_uint32('unix::uid') !== SELF_UID)
            return false;
    } catch (error) {
        if (error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            return false;
        console.error(`Duvar proc check (${procPath}):`, error);
        return false;
    }
    const stat = readRegularUtf8(`${procPath}/stat`);
    if (stat.ok) {
        const rparen = stat.text.lastIndexOf(')');
        if (rparen >= 0) {
            const stateChar = stat.text.slice(rparen + 1).trimStart().charAt(0);
            if (stateChar === 'Z' || stateChar === 'X')
                return false;
        }
    }
    return true;
}

function parseFlatpakInfoAppId(text) {
    let inApp = false;
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (line.startsWith('[')) {
            inApp = line === '[Application]';
            continue;
        }
        if (inApp && line.startsWith('name='))
            return line.slice(5).trim();
    }
    return null;
}

function isFlatpakAppRunning(appId, runtimeDir) {
    if (!runtimeDir)
        return false;
    const flatpakRoot = GLib.build_filenamev([runtimeDir, '.flatpak']);
    if (!isRealDir(flatpakRoot))
        return false;
    for (const child of listChildNames(flatpakRoot)) {
        if (child.type !== Gio.FileType.DIRECTORY)
            continue;
        const instDir = GLib.build_filenamev([flatpakRoot, child.name]);
        const infoRes = readRegularUtf8(GLib.build_filenamev([instDir, 'info']));
        if (!infoRes.ok || parseFlatpakInfoAppId(infoRes.text) !== appId)
            continue;
        const bwrapRes = readRegularUtf8(GLib.build_filenamev([instDir, 'bwrapinfo.json']));
        if (!bwrapRes.ok)
            return true;
        try {
            const parsed = JSON.parse(bwrapRes.text);
            const childPid = parsed?.['child-pid'];
            if (Number.isInteger(childPid) && isHostProcessAlive(String(childPid)))
                return true;
        } catch (error) {
            console.error(`Duvar Flatpak bwrapinfo (${instDir}):`, error);
            return true;
        }
    }
    return false;
}

export function isChromiumDirLocked(userDataDir, options = {}) {
    const {kind = 'native', appId = null, runtimeDir = GLib.get_user_runtime_dir()} = options ?? {};
    const lockPath = GLib.build_filenamev([userDataDir, 'SingletonLock']);
    if (!GLib.file_test(lockPath, GLib.FileTest.IS_SYMLINK))
        return false;
    if (kind === 'flatpak' && appId)
        return isFlatpakAppRunning(appId, runtimeDir);
    try {
        const target = GLib.file_read_link(lockPath);
        const dash = target.lastIndexOf('-');
        if (dash > 0) {
            const host = target.slice(0, dash);
            const pid = target.slice(dash + 1);
            const localHost = GLib.get_host_name();
            if ((host === localHost || host === 'localhost') && /^\d+$/.test(pid))
                return isHostProcessAlive(pid);
        }
    } catch (error) {
        console.error(`Duvar SingletonLock (${userDataDir}):`, error);
    }
    return true;
}

export function hasFlatpakThemeAccess(appId, env) {
    if (!appId)
        return false;
    const roots = [
        GLib.build_filenamev([env.dataDir, 'flatpak', 'overrides']),
        GLib.build_filenamev([env.homeDir, '.local', 'share', 'flatpak', 'overrides']),
    ];
    let granted = false;
    for (const fileName of ['global', appId]) {
        for (const dir of roots) {
            const path = GLib.build_filenamev([dir, fileName]);
            const res = readRegularUtf8(path);
            if (!res.ok)
                continue;
            for (const line of res.text.split('\n')) {
                const trimmed = line.trim();
                if (!trimmed.startsWith('filesystems='))
                    continue;
                for (const token of trimmed.slice(12).split(';')) {
                    const entry = token.trim();
                    if (/^!.*(?:xdg-data\/themes|\.themes|\.local\/share\/themes)/.test(entry))
                        granted = false;
                    else if (/(?:^|:)(?:xdg-data\/themes|~\/\.themes|~\/\.local\/share\/themes)/.test(entry))
                        granted = true;
                }
            }
        }
    }
    return granted;
}

export function discoverChromiumProfiles(userDataDir) {
    if (!isRealDir(userDataDir))
        return [];
    const candidates = new Set();
    const localState = readRegularUtf8(GLib.build_filenamev([userDataDir, 'Local State']));
    if (localState.ok) {
        try {
            const parsed = JSON.parse(localState.text);
            const cache = parsed?.profile?.info_cache;
            if (cache && typeof cache === 'object') {
                for (const name of Object.keys(cache))
                    candidates.add(name);
            }
        } catch (error) {
            console.error(`Duvar Local State (${userDataDir}):`, error);
        }
    }
    for (const child of listChildNames(userDataDir)) {
        if (child.type === Gio.FileType.DIRECTORY &&
            (child.name === 'Default' || /^Profile \d+$/.test(child.name)))
            candidates.add(child.name);
    }
    const out = [];
    for (const name of candidates) {
        if (name === 'System Profile' || name === 'Guest Profile')
            continue;
        const profDir = GLib.build_filenamev([userDataDir, name]);
        const prefPath = GLib.build_filenamev([profDir, 'Preferences']);
        if (isRealDir(profDir) && isRegularFile(prefPath))
            out.push({name, dir: profDir, prefPath});
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

function cloneJson(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function chromiumPrefsMatch(prefs, seed, allowSystemTheme) {
    const ext = prefs?.extensions?.theme;
    const br = prefs?.browser?.theme;
    if (ext?.pack !== undefined)
        return false;
    if (allowSystemTheme) {
        return ext?.system_theme === 1 && (!ext?.id || ext.id === '') &&
            br?.follows_system_colors === true && br?.color_scheme2 === 0;
    }
    return ext?.system_theme === 0 && ext?.id === 'user_color_theme_id' &&
        br?.user_color2 === seed.userColor2 && br?.color_variant2 === seed.colorVariant2 &&
        br?.color_scheme2 === 0 && Boolean(br?.is_grayscale2) === seed.isGrayscale2 &&
        br?.follows_system_colors === false;
}

export function writeReferenceBrowserThemes(pair, writeFile, env) {
    const baseDir = GLib.build_filenamev([env.dataDir, 'duvar', 'browser-themes']);
    for (const [mode, dark] of [['light', false], ['dark', true]]) {
        const crDir = GLib.build_filenamev([baseDir, `chromium-${mode}`]);
        if (GLib.mkdir_with_parents(crDir, 0o755) === 0) {
            writeIfChanged(
                GLib.build_filenamev([crDir, 'manifest.json']),
                `${JSON.stringify(chromiumManifestTheme(pair[mode], dark), null, 2)}\n`,
                writeFile,
                0o644
            );
        }
    }
    const vivDir = GLib.build_filenamev([baseDir, 'vivaldi']);
    if (GLib.mkdir_with_parents(vivDir, 0o755) === 0) {
        writeIfChanged(
            GLib.build_filenamev([vivDir, 'Duvar-light.json']),
            `${JSON.stringify(vivaldiThemeJson(pair.light, false), null, 2)}\n`,
            writeFile,
            0o644
        );
        writeIfChanged(
            GLib.build_filenamev([vivDir, 'Duvar-dark.json']),
            `${JSON.stringify(vivaldiThemeJson(pair.dark, true), null, 2)}\n`,
            writeFile,
            0o644
        );
    }
}

export function applyChromiumInstall(inst, pair, ctx) {
    const {activeDark, useGtk, env, record, writeFile, watchLock, browserId} = ctx;
    const allowSystemTheme = useGtk && (inst.kind !== 'flatpak' || hasFlatpakThemeAccess(inst.appId, env));
    const seed = chromiumPrefsSeed(pair, activeDark, allowSystemTheme);
    const profiles = discoverChromiumProfiles(inst.path);
    if (profiles.length === 0)
        return {state: 'no_profiles'};

    const lockOpts = {kind: inst.kind, appId: inst.appId, runtimeDir: env.runtimeDir};
    const locked = isChromiumDirLocked(inst.path, lockOpts);
    const prevMap = record.browsersPrev.chromium;
    const appMap = record.browsersApplied.chromium;
    let anyLive = false;
    let anyPending = false;
    let anyWritten = false;

    for (const prof of profiles) {
        const res = readRegularUtf8(prof.prefPath);
        if (!res.ok)
            continue;
        let prefs;
        try {
            prefs = JSON.parse(res.text);
        } catch (error) {
            console.error(`Duvar Preferences parse (${prof.prefPath}):`, error);
            continue;
        }
        if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs))
            continue;

        if (chromiumPrefsMatch(prefs, seed, allowSystemTheme)) {
            if (allowSystemTheme)
                anyLive = true;
            else
                anyWritten = true;
            continue;
        }

        if (locked) {
            watchLock(inst.path);
            anyPending = true;
            continue;
        }

        if (!prevMap[prof.prefPath]) {
            prevMap[prof.prefPath] = {
                browserId,
                kind: inst.kind,
                appId: inst.appId ?? null,
                userDataDir: inst.path,
                hasExtTheme: Boolean(prefs.extensions && Object.prototype.hasOwnProperty.call(prefs.extensions, 'theme')),
                extTheme: cloneJson(prefs.extensions?.theme ?? null),
                hasBrowserTheme: Boolean(prefs.browser && Object.prototype.hasOwnProperty.call(prefs.browser, 'theme')),
                browserTheme: cloneJson(prefs.browser?.theme ?? null),
            };
        }

        prefs.extensions ??= {};
        const nextExtTheme = {
            ...(prefs.extensions.theme && typeof prefs.extensions.theme === 'object' ? prefs.extensions.theme : {}),
            system_theme: seed.systemTheme,
            id: seed.themeId,
            use_system: seed.followsSystemColors,
        };
        delete nextExtTheme.pack;
        prefs.extensions.theme = nextExtTheme;
        prefs.browser ??= {};
        prefs.browser.theme = {
            ...(prefs.browser.theme && typeof prefs.browser.theme === 'object' ? prefs.browser.theme : {}),
            color_scheme2: seed.colorScheme2,
            color_variant2: seed.colorVariant2,
            user_color2: seed.userColor2,
            is_grayscale2: seed.isGrayscale2,
            follows_system_colors: seed.followsSystemColors,
        };
        writeFile(prof.prefPath, JSON.stringify(prefs), res.mode || 0o600);
        appMap[prof.prefPath] = {
            system_theme: seed.systemTheme,
            id: seed.themeId,
            user_color2: seed.userColor2,
            color_variant2: seed.colorVariant2,
            follows_system_colors: seed.followsSystemColors,
        };
        if (allowSystemTheme)
            anyLive = true;
        else
            anyWritten = true;
    }

    if (anyPending)
        return {state: 'locked_pending'};
    if (anyLive)
        return {state: 'live'};
    return {state: anyWritten ? 'applied' : 'unchanged'};
}

export function restoreChromiumMap(record, writeFile, watchLock, filterId = null, runtimeDir = GLib.get_user_runtime_dir()) {
    const prevMap = record.browsersPrev?.chromium ?? {};
    const appMap = record.browsersApplied?.chromium ?? {};
    let pendingLocks = false;

    for (const [prefPath, prev] of Object.entries(prevMap)) {
        if (filterId && prev.browserId !== filterId)
            continue;
        const userDataDir = prev.userDataDir || GLib.path_get_dirname(GLib.path_get_dirname(prefPath));
        const lockOpts = {kind: prev.kind ?? 'native', appId: prev.appId ?? null, runtimeDir};
        if (isChromiumDirLocked(userDataDir, lockOpts)) {
            watchLock(userDataDir);
            pendingLocks = true;
            continue;
        }
        const res = readRegularUtf8(prefPath);
        if (res.ok) {
            try {
                const prefs = JSON.parse(res.text);
                const applied = appMap[prefPath];
                let changed = false;
                const sameExt = applied && prefs?.extensions?.theme?.system_theme === applied.system_theme &&
                    (prefs?.extensions?.theme?.id ?? '') === applied.id;
                const sameBr = applied && (
                    (applied.system_theme === 1 && sameExt) ||
                    (prefs?.browser?.theme?.user_color2 === applied.user_color2 &&
                     prefs?.browser?.theme?.follows_system_colors === applied.follows_system_colors)
                );
                if (sameExt) {
                    if (prev.hasExtTheme)
                        prefs.extensions.theme = cloneJson(prev.extTheme);
                    else if (prefs.extensions)
                        delete prefs.extensions.theme;
                    changed = true;
                }
                if (sameBr) {
                    if (prev.hasBrowserTheme)
                        prefs.browser.theme = cloneJson(prev.browserTheme);
                    else if (prefs.browser)
                        delete prefs.browser.theme;
                    changed = true;
                }
                if (changed)
                    writeFile(prefPath, JSON.stringify(prefs), res.mode || 0o600);
            } catch (error) {
                console.error(`Duvar Chromium restore (${prefPath}):`, error);
            }
        }
        delete prevMap[prefPath];
        delete appMap[prefPath];
    }
    return pendingLocks;
}

export function applyVivaldiInstall(inst, pair, ctx) {
    const {record, writeFile, browserId, env, pairChanged = true} = ctx;
    const modDir = GLib.build_filenamev([inst.path, 'duvar-css-mods']);
    let cssDir = modDir;

    const profiles = discoverChromiumProfiles(inst.path);
    for (const prof of profiles) {
        const res = readRegularUtf8(prof.prefPath);
        if (!res.ok)
            continue;
        try {
            const prefs = JSON.parse(res.text);
            const customDir = prefs?.vivaldi?.appearance?.custom_ui_css_dir;
            if (typeof customDir === 'string' && customDir.trim() && isRealDir(customDir))
                cssDir = customDir;
        } catch (error) {
            console.error(`Duvar Vivaldi CSS dir (${prof.prefPath}):`, error);
        }
    }

    const cssPath = GLib.build_filenamev([cssDir, 'duvar-palette.css']);
    const alreadyCss = Boolean(record.browsersPrev.vivaldiFiles?.[cssPath]) && isRegularFile(cssPath);
    if ((pairChanged || !alreadyCss) &&
        !GLib.file_test(cssDir, GLib.FileTest.IS_SYMLINK) && GLib.mkdir_with_parents(cssDir, 0o755) === 0) {
        writeIfChanged(cssPath, vivaldiThemeCss(pair), writeFile, 0o644);
        record.browsersPrev.vivaldiFiles ??= {};
        record.browsersPrev.vivaldiFiles[cssPath] = {browserId, modDir: cssDir === modDir ? modDir : null};
    }

    const baseRes = applyChromiumInstall(inst, pair, ctx);
    const lockOpts = {kind: inst.kind, appId: inst.appId, runtimeDir: env.runtimeDir};
    if (isChromiumDirLocked(inst.path, lockOpts))
        return baseRes;

    for (const prof of profiles) {
        const res = readRegularUtf8(prof.prefPath);
        if (!res.ok)
            continue;
        try {
            const prefs = JSON.parse(res.text);
            const curDir = prefs?.vivaldi?.appearance?.custom_ui_css_dir ?? '';
            const curEnabled = Boolean(prefs?.vivaldi?.appearance?.use_custom_ui_css);
            if (curEnabled && curDir)
                continue;
            const prevV = record.browsersPrev.vivaldiPrefs;
            if (!prevV[prof.prefPath]) {
                prevV[prof.prefPath] = {
                    browserId,
                    kind: inst.kind,
                    appId: inst.appId ?? null,
                    userDataDir: inst.path,
                    hasAppearance: Boolean(prefs.vivaldi?.appearance),
                    useCustomCss: curEnabled,
                    customCssDir: curDir,
                };
            }
            prefs.vivaldi ??= {};
            prefs.vivaldi.appearance ??= {};
            prefs.vivaldi.appearance.use_custom_ui_css = true;
            prefs.vivaldi.appearance.custom_ui_css_dir = cssDir;
            writeFile(prof.prefPath, JSON.stringify(prefs), res.mode || 0o600);
        } catch (error) {
            console.error(`Duvar Vivaldi prefs (${prof.prefPath}):`, error);
        }
    }
    return baseRes;
}

export function restoreVivaldiState(record, writeFile, watchLock, filterId = null, runtimeDir = GLib.get_user_runtime_dir()) {
    let pendingLocks = false;
    for (const [cssPath, info] of Object.entries(record.browsersPrev?.vivaldiFiles ?? {})) {
        const entryBrowserId = info && typeof info === 'object' ? info.browserId : 'vivaldi';
        const createdModDir = info && typeof info === 'object' ? info.modDir : info;
        if (filterId && entryBrowserId !== filterId)
            continue;
        unlinkIfRegular(cssPath);
        if (createdModDir)
            rmdirIfEmpty(createdModDir);
        delete record.browsersPrev.vivaldiFiles[cssPath];
    }
    for (const [prefPath, prev] of Object.entries(record.browsersPrev?.vivaldiPrefs ?? {})) {
        if (filterId && prev.browserId !== filterId)
            continue;
        const userDataDir = prev.userDataDir || GLib.path_get_dirname(GLib.path_get_dirname(prefPath));
        const lockOpts = {kind: prev.kind ?? 'native', appId: prev.appId ?? null, runtimeDir};
        if (isChromiumDirLocked(userDataDir, lockOpts)) {
            watchLock(userDataDir);
            pendingLocks = true;
            continue;
        }
        const res = readRegularUtf8(prefPath);
        if (res.ok) {
            try {
                const prefs = JSON.parse(res.text);
                if (prefs?.vivaldi?.appearance) {
                    prefs.vivaldi.appearance.use_custom_ui_css = prev.useCustomCss;
                    if (prev.customCssDir)
                        prefs.vivaldi.appearance.custom_ui_css_dir = prev.customCssDir;
                    else
                        delete prefs.vivaldi.appearance.custom_ui_css_dir;
                    writeFile(prefPath, JSON.stringify(prefs), res.mode || 0o600);
                }
            } catch (error) {
                console.error(`Duvar Vivaldi restore (${prefPath}):`, error);
            }
        }
        delete record.browsersPrev.vivaldiPrefs[prefPath];
    }
    return pendingLocks;
}
