import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {
    insertCssImport, isRealDir, isRegularFile, listChildNames,
    readIniKey, readRegularUtf8, removeManagedBlock, rmdirIfEmpty,
    stripCssImport, unlinkIfRegular, updateIniKey, upsertManagedBlock,
    writeIfChanged,
} from './browserFileUtils.js';
import {
    falkonThemeFiles, geckoChromeCss, geckoContentCss,
    luakitThemeLua, nyxtThemeLisp, otterThemeCss,
    qutebrowserThemePy, viebThemeCss,
} from './browserPalettes.js';
import {gtkCss} from './gtkCss.js';

const CSS_MANAGED_IMPORT = '/* Duvar Browser Sync — managed import */\n@import url("duvar-palette.css");';
const CSS_CONTENT_IMPORT = '/* Duvar Browser Sync — managed content import */\n@import url("duvar-content.css");';

export function discoverGeckoProfiles(baseDir) {
    if (!isRealDir(baseDir))
        return [];
    const found = new Set();
    const iniPath = GLib.build_filenamev([baseDir, 'profiles.ini']);
    const ini = readRegularUtf8(iniPath);
    if (ini.ok) {
        let curPath = null;
        let isRel = true;
        const commit = () => {
            if (!curPath)
                return;
            const resolved = isRel ? GLib.build_filenamev([baseDir, curPath]) : curPath;
            if (isRealDir(resolved))
                found.add(resolved);
            curPath = null;
            isRel = true;
        };
        for (const rawLine of ini.text.split('\n')) {
            const line = rawLine.trim();
            if (line.startsWith('[')) {
                commit();
                continue;
            }
            if (line.startsWith('Path='))
                curPath = line.slice(5).trim();
            else if (line.startsWith('IsRelative='))
                isRel = line.slice(11).trim() !== '0';
        }
        commit();
    }
    for (const child of listChildNames(baseDir)) {
        if (child.type !== Gio.FileType.DIRECTORY)
            continue;
        const p = GLib.build_filenamev([baseDir, child.name]);
        if (child.name.includes('.default') ||
            isRegularFile(GLib.build_filenamev([p, 'prefs.js'])) ||
            isRegularFile(GLib.build_filenamev([p, 'compatibility.ini'])))
            found.add(p);
    }
    return [...found].sort();
}

export function applyGeckoInstall(inst, browser, pair, ctx) {
    const {record, writeFile, pairChanged = true} = ctx;
    const profiles = discoverGeckoProfiles(inst.path);
    if (profiles.length === 0)
        return {state: 'no_profiles'};

    let chromeCss = null;
    let contentCss = null;
    for (const profileDir of profiles) {
        const chromeDir = GLib.build_filenamev([profileDir, 'chrome']);
        if (GLib.file_test(chromeDir, GLib.FileTest.IS_SYMLINK))
            continue;
        const palPath = GLib.build_filenamev([chromeDir, 'duvar-palette.css']);
        if (!pairChanged && record.browsersPrev.gecko[profileDir] && isRegularFile(palPath))
            continue;
        const chromeDirExisted = isRealDir(chromeDir);
        if (GLib.mkdir_with_parents(chromeDir, 0o755) !== 0)
            continue;

        chromeCss ??= geckoChromeCss(pair, browser.flavor);
        writeIfChanged(palPath, chromeCss, writeFile, 0o644);

        const ucPath = GLib.build_filenamev([chromeDir, 'userChrome.css']);
        const ucRes = readRegularUtf8(ucPath);
        const ucExisted = ucRes.ok;
        if (!GLib.file_test(ucPath, GLib.FileTest.IS_SYMLINK) && (ucRes.ok || ucRes.notFound)) {
            const nextUc = insertCssImport(ucRes.ok ? ucRes.text : '', CSS_MANAGED_IMPORT);
            if (!ucRes.ok || ucRes.text !== nextUc)
                writeFile(ucPath, nextUc, 0o644);
        }

        let uconExisted = false;
        let userJsExisted = false;
        if (browser.flavor !== 'privacy') {
            contentCss ??= geckoContentCss(pair);
            const uconPal = GLib.build_filenamev([chromeDir, 'duvar-content.css']);
            writeIfChanged(uconPal, contentCss, writeFile, 0o644);
            const uconPath = GLib.build_filenamev([chromeDir, 'userContent.css']);
            const uconRes = readRegularUtf8(uconPath);
            uconExisted = uconRes.ok;
            if (!GLib.file_test(uconPath, GLib.FileTest.IS_SYMLINK) && (uconRes.ok || uconRes.notFound)) {
                const nextUcon = insertCssImport(uconRes.ok ? uconRes.text : '', CSS_CONTENT_IMPORT);
                if (!uconRes.ok || uconRes.text !== nextUcon)
                    writeFile(uconPath, nextUcon, 0o644);
            }
            const userJsPath = GLib.build_filenamev([profileDir, 'user.js']);
            const ujsRes = upsertManagedBlock(
                userJsPath,
                '// >>> Duvar Browser Sync',
                '// <<< Duvar Browser Sync',
                'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);',
                writeFile,
                0o644
            );
            userJsExisted = ujsRes.existed;
        }

        record.browsersPrev.gecko[profileDir] ??= {
            browserId: browser.id,
            chromeDirExisted,
            ucExisted,
            uconExisted,
            userJsExisted,
            privacy: browser.flavor === 'privacy',
        };
    }
    return {state: 'applied'};
}

export function restoreGeckoMap(record, writeFile, filterId = null) {
    for (const [profileDir, prev] of Object.entries(record.browsersPrev?.gecko ?? {})) {
        if (filterId && prev.browserId !== filterId)
            continue;
        const chromeDir = GLib.build_filenamev([profileDir, 'chrome']);
        unlinkIfRegular(GLib.build_filenamev([chromeDir, 'duvar-palette.css']));
        const ucPath = GLib.build_filenamev([chromeDir, 'userChrome.css']);
        if (isRegularFile(ucPath)) {
            const res = readRegularUtf8(ucPath);
            if (res.ok) {
                const stripped = stripCssImport(res.text, CSS_MANAGED_IMPORT);
                if (!stripped.trim() && !prev.ucExisted)
                    GLib.unlink(ucPath);
                else if (stripped !== res.text)
                    writeFile(ucPath, stripped, 0o644);
            }
        }
        if (!prev.privacy) {
            unlinkIfRegular(GLib.build_filenamev([chromeDir, 'duvar-content.css']));
            const uconPath = GLib.build_filenamev([chromeDir, 'userContent.css']);
            if (isRegularFile(uconPath)) {
                const res = readRegularUtf8(uconPath);
                if (res.ok) {
                    const stripped = stripCssImport(res.text, CSS_CONTENT_IMPORT);
                    if (!stripped.trim() && !prev.uconExisted)
                        GLib.unlink(uconPath);
                    else if (stripped !== res.text)
                        writeFile(uconPath, stripped, 0o644);
                }
            }
            removeManagedBlock(
                GLib.build_filenamev([profileDir, 'user.js']),
                '// >>> Duvar Browser Sync',
                '// <<< Duvar Browser Sync',
                prev.userJsExisted,
                writeFile
            );
        }
        if (!prev.chromeDirExisted)
            rmdirIfEmpty(chromeDir);
        delete record.browsersPrev.gecko[profileDir];
    }
}

export function applyAdwaitaWebInstall(inst, pair, ctx) {
    if (inst.kind !== 'flatpak')
        return {state: 'live'};
    const {record, writeFile, browserId, pairChanged = true} = ctx;
    const gtk4Dir = inst.path;
    if (GLib.file_test(gtk4Dir, GLib.FileTest.IS_SYMLINK))
        return {state: 'skipped'};
    const palPath = GLib.build_filenamev([gtk4Dir, 'duvar-palette.css']);
    if (!pairChanged && record.browsersPrev.adwaitaWeb[gtk4Dir] && isRegularFile(palPath))
        return {state: 'applied'};
    const existedDir = isRealDir(gtk4Dir);
    if (GLib.mkdir_with_parents(gtk4Dir, 0o700) !== 0)
        return {state: 'error'};
    const gtkPath = GLib.build_filenamev([gtk4Dir, 'gtk.css']);
    if (GLib.file_test(gtkPath, GLib.FileTest.IS_SYMLINK) || GLib.file_test(palPath, GLib.FileTest.IS_SYMLINK))
        return {state: 'skipped'};
    const gtkRes = readRegularUtf8(gtkPath);
    if (!gtkRes.ok && !gtkRes.notFound)
        return {state: 'skipped'};
    const orig = gtkRes.ok ? gtkRes.text : '';
    if (/rewaita/i.test(orig) || orig.startsWith('\uFEFF') || /^\s*@charset/i.test(orig))
        return {state: 'preserved'};
    const rules = gtkCss(pair.light, false, true, false, false) +
        `@media (prefers-color-scheme: dark) {\n${gtkCss(pair.dark, true, true, false, false)}}\n`;
    writeIfChanged(palPath, rules, writeFile, 0o644);
    const nextGtk = insertCssImport(orig, CSS_MANAGED_IMPORT);
    if (!gtkRes.ok || orig !== nextGtk)
        writeFile(gtkPath, nextGtk, 0o644);
    record.browsersPrev.adwaitaWeb[gtk4Dir] ??= {browserId, existedDir, gtkExisted: gtkRes.ok};
    return {state: 'applied'};
}

export function restoreAdwaitaWebMap(record, writeFile, filterId = null) {
    for (const [gtk4Dir, prev] of Object.entries(record.browsersPrev?.adwaitaWeb ?? {})) {
        if (filterId && prev.browserId !== filterId)
            continue;
        unlinkIfRegular(GLib.build_filenamev([gtk4Dir, 'duvar-palette.css']));
        const gtkPath = GLib.build_filenamev([gtk4Dir, 'gtk.css']);
        if (isRegularFile(gtkPath)) {
            const res = readRegularUtf8(gtkPath);
            if (res.ok) {
                const stripped = stripCssImport(res.text, CSS_MANAGED_IMPORT);
                if (!stripped.trim() && !prev.gtkExisted)
                    GLib.unlink(gtkPath);
                else if (stripped !== res.text)
                    writeFile(gtkPath, stripped, 0o644);
            }
        }
        if (!prev.existedDir)
            rmdirIfEmpty(gtk4Dir);
        delete record.browsersPrev.adwaitaWeb[gtk4Dir];
    }
}

export function applySpecialEngineInstall(inst, browser, pair, ctx) {
    const {activeDark, env, record, writeFile, pairChanged = true} = ctx;
    const tokens = activeDark ? pair.dark : pair.light;
    const base = inst.path;

    if (browser.engine === 'qutebrowser') {
        const pyPath = GLib.build_filenamev([base, 'duvar_theme.py']);
        writeIfChanged(pyPath, qutebrowserThemePy(pair, activeDark), writeFile, 0o644);
        const cfgPath = GLib.build_filenamev([base, 'config.py']);
        const prevEntry = record.browsersPrev.special[`qutebrowser:${base}`];
        const hadConfig = prevEntry ? prevEntry.cfgExisted : isRegularFile(cfgPath);
        const quteBody = hadConfig
            ? 'config.source("duvar_theme.py")'
            : 'config.load_autoconfig()\nconfig.source("duvar_theme.py")';
        const res = upsertManagedBlock(
            cfgPath, '# >>> Duvar Browser Sync', '# <<< Duvar Browser Sync',
            quteBody, writeFile, 0o644
        );
        record.browsersPrev.special[`qutebrowser:${base}`] ??= {
            browserId: browser.id, engine: 'qutebrowser', base, cfgPath, cfgExisted: res.existed,
        };
        return {state: 'applied'};
    }
    if (browser.engine === 'vieb') {
        const colorsDir = GLib.build_filenamev([base, 'colors']);
        if (GLib.file_test(colorsDir, GLib.FileTest.IS_SYMLINK))
            return {state: 'skipped'};
        const cssPath = GLib.build_filenamev([colorsDir, 'duvar.css']);
        if (!pairChanged && record.browsersPrev.special[`vieb:${base}`] && isRegularFile(cssPath))
            return {state: 'applied'};
        const colorsExisted = isRealDir(colorsDir);
        GLib.mkdir_with_parents(colorsDir, 0o755);
        writeIfChanged(cssPath, viebThemeCss(pair), writeFile, 0o644);
        const rcCandidates = [GLib.build_filenamev([base, 'viebrc']), GLib.build_filenamev([env.homeDir, '.viebrc'])];
        const rcPath = rcCandidates.find(p => isRegularFile(p)) ?? rcCandidates[0];
        const res = upsertManagedBlock(
            rcPath, '" >>> Duvar Browser Sync', '" <<< Duvar Browser Sync',
            'set colorscheme=duvar', writeFile, 0o644
        );
        record.browsersPrev.special[`vieb:${base}`] ??= {
            browserId: browser.id, engine: 'vieb', base, colorsDir, colorsExisted, rcPath, rcExisted: res.existed,
        };
        return {state: 'applied'};
    }
    if (browser.engine === 'nyxt') {
        writeIfChanged(GLib.build_filenamev([base, 'duvar-theme.lisp']), nyxtThemeLisp(tokens, activeDark), writeFile, 0o644);
        const cfgPath = GLib.build_filenamev([base, 'config.lisp']);
        const res = upsertManagedBlock(
            cfgPath, ';; >>> Duvar Browser Sync', ';; <<< Duvar Browser Sync',
            '(load (nyxt-init-file "duvar-theme.lisp"))', writeFile, 0o644
        );
        record.browsersPrev.special[`nyxt:${base}`] ??= {
            browserId: browser.id, engine: 'nyxt', base, cfgPath, cfgExisted: res.existed,
        };
        return {state: 'applied'};
    }
    if (browser.engine === 'luakit') {
        const themeLua = luakitThemeLua(tokens, activeDark);
        writeIfChanged(GLib.build_filenamev([base, 'duvar_theme.lua']), themeLua, writeFile, 0o644);
        const themePath = GLib.build_filenamev([base, 'theme.lua']);
        if (GLib.file_test(themePath, GLib.FileTest.IS_SYMLINK))
            return {state: 'skipped'};
        const prevKey = `luakit:${base}`;
        if (!record.browsersPrev.special[prevKey]) {
            const themeRes = readRegularUtf8(themePath);
            if (!themeRes.ok && !themeRes.notFound)
                return {state: 'skipped'};
            record.browsersPrev.special[prevKey] = {
                browserId: browser.id,
                engine: 'luakit',
                base,
                themePath,
                themeExisted: themeRes.ok,
                origThemeText: themeRes.ok ? themeRes.text : null,
                mode: themeRes.mode || 0o644,
            };
        }
        const prev = record.browsersPrev.special[prevKey];
        if (!prev.themeExisted) {
            writeIfChanged(themePath, themeLua, writeFile, 0o644);
        } else {
            const retMatch = prev.origThemeText.match(
                /([\s\S]*?)(\n?[ \t]*return\s+([A-Za-z_][A-Za-z0-9_]*)\b[^\n]*\s*)$/
            );
            if (retMatch) {
                const ident = retMatch[3];
                const block = [
                    '-- >>> Duvar Browser Sync',
                    'local _duvar_dir = debug.getinfo(1, "S").source:match("@(.*/)") or ""',
                    'local _duvar_lua = dofile(_duvar_dir .. "duvar_theme.lua")',
                    `for _k, _v in pairs(_duvar_lua) do ${ident}[_k] = _v end`,
                    '-- <<< Duvar Browser Sync',
                ].join('\n');
                const next = `${retMatch[1].trimEnd()}\n\n${block}${retMatch[2]}`;
                writeIfChanged(themePath, next, writeFile, prev.mode || 0o644);
            } else {
                console.warn(`Duvar Luakit (${themePath}): custom theme.lua has no final return table`);
            }
        }
        return {state: 'applied'};
    }
    if (browser.engine === 'falkon') {
        const themeDir = GLib.build_filenamev([base, 'themes', 'Duvar']);
        if (GLib.file_test(themeDir, GLib.FileTest.IS_SYMLINK))
            return {state: 'skipped'};
        GLib.mkdir_with_parents(themeDir, 0o755);
        const files = falkonThemeFiles(tokens, activeDark);
        writeIfChanged(GLib.build_filenamev([themeDir, 'metadata.desktop']), files.metadataDesktop, writeFile, 0o644);
        writeIfChanged(GLib.build_filenamev([themeDir, 'main.css']), files.mainCss, writeFile, 0o644);
        const profilesRoot = GLib.build_filenamev([base, 'profiles']);
        const iniUpdates = {};
        for (const child of listChildNames(profilesRoot)) {
            if (child.type !== Gio.FileType.DIRECTORY)
                continue;
            const iniPath = GLib.build_filenamev([profilesRoot, child.name, 'settings.ini']);
            const res = readRegularUtf8(iniPath);
            if (!res.ok)
                continue;
            const prevKey = readIniKey(res.text, 'Themes', 'activeTheme');
            iniUpdates[iniPath] ??= prevKey;
            const nextIni = updateIniKey(res.text, 'Themes', 'activeTheme', 'Duvar');
            if (nextIni !== res.text)
                writeFile(iniPath, nextIni, 0o644);
        }
        record.browsersPrev.special[`falkon:${base}`] ??= {
            browserId: browser.id, engine: 'falkon', base, themeDir, iniUpdates,
        };
        return {state: 'applied'};
    }
    if (browser.engine === 'otter') {
        const cssPath = GLib.build_filenamev([base, 'duvar-style.css']);
        writeIfChanged(cssPath, otterThemeCss(tokens, activeDark), writeFile, 0o644);
        const confPath = GLib.build_filenamev([base, 'otter.conf']);
        let prevKey = null;
        if (isRegularFile(confPath)) {
            const res = readRegularUtf8(confPath);
            if (res.ok) {
                prevKey = readIniKey(res.text, 'Paths', 'StyleSheet');
                const next = updateIniKey(res.text, 'Paths', 'StyleSheet', cssPath);
                if (next !== res.text)
                    writeFile(confPath, next, 0o644);
            }
        }
        record.browsersPrev.special[`otter:${base}`] ??= {
            browserId: browser.id, engine: 'otter', base, cssPath, confPath, prevKey,
        };
        return {state: 'applied'};
    }
    return {state: 'skipped'};
}

export function restoreSpecialMap(record, writeFile, filterId = null) {
    for (const [key, prev] of Object.entries(record.browsersPrev?.special ?? {})) {
        if (filterId && prev.browserId !== filterId)
            continue;
        if (prev.engine === 'qutebrowser') {
            unlinkIfRegular(GLib.build_filenamev([prev.base, 'duvar_theme.py']));
            removeManagedBlock(prev.cfgPath, '# >>> Duvar Browser Sync', '# <<< Duvar Browser Sync', prev.cfgExisted, writeFile);
        } else if (prev.engine === 'vieb') {
            unlinkIfRegular(GLib.build_filenamev([prev.colorsDir, 'duvar.css']));
            if (!prev.colorsExisted)
                rmdirIfEmpty(prev.colorsDir);
            removeManagedBlock(prev.rcPath, '" >>> Duvar Browser Sync', '" <<< Duvar Browser Sync', prev.rcExisted, writeFile);
        } else if (prev.engine === 'nyxt') {
            unlinkIfRegular(GLib.build_filenamev([prev.base, 'duvar-theme.lisp']));
            removeManagedBlock(prev.cfgPath, ';; >>> Duvar Browser Sync', ';; <<< Duvar Browser Sync', prev.cfgExisted, writeFile);
        } else if (prev.engine === 'luakit') {
            unlinkIfRegular(GLib.build_filenamev([prev.base, 'duvar_theme.lua']));
            if (!prev.themeExisted)
                unlinkIfRegular(prev.themePath);
            else if (typeof prev.origThemeText === 'string')
                writeIfChanged(prev.themePath, prev.origThemeText, writeFile, prev.mode || 0o644);
        } else if (prev.engine === 'falkon') {
            unlinkIfRegular(GLib.build_filenamev([prev.themeDir, 'metadata.desktop']));
            unlinkIfRegular(GLib.build_filenamev([prev.themeDir, 'main.css']));
            rmdirIfEmpty(prev.themeDir);
            for (const [iniPath, prevKey] of Object.entries(prev.iniUpdates ?? {})) {
                const res = readRegularUtf8(iniPath);
                if (res.ok) {
                    const nextIni = updateIniKey(res.text, 'Themes', 'activeTheme', prevKey.found ? prevKey.value : null);
                    if (nextIni !== res.text)
                        writeFile(iniPath, nextIni, 0o644);
                }
            }
        } else if (prev.engine === 'otter') {
            unlinkIfRegular(prev.cssPath);
            if (prev.prevKey && isRegularFile(prev.confPath)) {
                const res = readRegularUtf8(prev.confPath);
                if (res.ok) {
                    const next = updateIniKey(res.text, 'Paths', 'StyleSheet', prev.prevKey.found ? prev.prevKey.value : null);
                    if (next !== res.text)
                        writeFile(prev.confPath, next, 0o644);
                }
            }
        }
        delete record.browsersPrev.special[key];
    }
}
