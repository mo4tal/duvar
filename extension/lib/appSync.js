import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {antigravitySeeds, ghosttyThemes} from './paletteMath.js';

const GHOSTTY_UNIT = 'app-com.mitchellh.ghostty.service';

function canonicalJson(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj))
        return '{}';
    const keys = Object.keys(obj).sort();
    return JSON.stringify(Object.fromEntries(keys.map(k => [k, obj[k]])));
}

function sameJson(a, b) {
    return canonicalJson(a) === canonicalJson(b);
}

function readRegularUtf8(path) {
    const file = Gio.File.new_for_path(path);
    try {
        const info = file.query_info('standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        if (info.get_file_type() !== Gio.FileType.REGULAR)
            return {ok: false, notFound: false, text: null};
        const [, bytes] = file.load_contents(null);
        return {
            ok: true,
            notFound: false,
            text: new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes),
        };
    } catch (error) {
        if (error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            return {ok: false, notFound: true, text: null};
        console.error(`Duvar readRegularUtf8 (${path}):`, error);
        return {ok: false, notFound: false, text: null};
    }
}

function reloadGhosttyViaDbus() {
    Gio.DBus.session.call(
        'org.freedesktop.systemd1',
        '/org/freedesktop/systemd1',
        'org.freedesktop.systemd1.Manager',
        'ReloadUnit',
        new GLib.Variant('(ss)', [GHOSTTY_UNIT, 'replace']),
        new GLib.VariantType('(o)'),
        Gio.DBusCallFlags.NONE,
        2000,
        null,
        (conn, res) => {
            try {
                conn.call_finish(res);
            } catch {
                // Unit is absent or inactive when Ghostty is not currently running.
            }
        }
    );
}

export const APP_TARGETS = [
    {
        id: 'antigravity',
        schemaKey: 'palette-antigravity',
        isDetected(homeDir = GLib.get_home_dir()) {
            const path = GLib.build_filenamev([homeDir, '.gemini', 'config', 'config.json']);
            return GLib.file_test(path, GLib.FileTest.IS_REGULAR) &&
                !GLib.file_test(path, GLib.FileTest.IS_SYMLINK);
        },
        apply(pair, record, writeFile, homeDir = GLib.get_home_dir()) {
            const path = GLib.build_filenamev([homeDir, '.gemini', 'config', 'config.json']);
            const res = readRegularUtf8(path);
            if (!res.ok)
                return false;

            let config;
            try {
                config = JSON.parse(res.text);
                if (!config || typeof config !== 'object' || Array.isArray(config))
                    return false;
            } catch (error) {
                console.error('Duvar Antigravity config parse:', error);
                return false;
            }

            const nextSeeds = {
                light: antigravitySeeds(pair.light, false),
                dark: antigravitySeeds(pair.dark, true),
            };
            if (!config.userSettings || typeof config.userSettings !== 'object' ||
                Array.isArray(config.userSettings))
                config.userSettings = {};
            const us = config.userSettings;

            if (record.antigravityApplied &&
                sameJson(us.customThemeSeedsLight, nextSeeds.light) &&
                sameJson(us.customThemeSeedsDark, nextSeeds.dark))
                return true;

            if (!record.antigravityApplied) {
                record.antigravityPrev = {
                    hasLight: Object.prototype.hasOwnProperty.call(us, 'customThemeSeedsLight'),
                    light: us.customThemeSeedsLight ?? {},
                    hasDark: Object.prototype.hasOwnProperty.call(us, 'customThemeSeedsDark'),
                    dark: us.customThemeSeedsDark ?? {},
                };
            }
            us.customThemeSeedsLight = nextSeeds.light;
            us.customThemeSeedsDark = nextSeeds.dark;
            writeFile(path, `${JSON.stringify(config, null, 2)}\n`, 0o600);
            record.antigravityApplied = nextSeeds;
            return true;
        },
        restore(record, writeFile, homeDir = GLib.get_home_dir()) {
            if (!record.antigravityApplied && !record.antigravityPrev)
                return true;
            const path = GLib.build_filenamev([homeDir, '.gemini', 'config', 'config.json']);
            const res = readRegularUtf8(path);
            if (res.ok) {
                try {
                    const config = JSON.parse(res.text);
                    const us = config?.userSettings;
                    const applied = record.antigravityApplied;
                    const prev = record.antigravityPrev;
                    if (applied && us && typeof us === 'object' && !Array.isArray(us)) {
                        let changed = false;
                        if (sameJson(us.customThemeSeedsLight, applied.light)) {
                            us.customThemeSeedsLight = prev?.hasLight ? prev.light : {};
                            changed = true;
                        }
                        if (sameJson(us.customThemeSeedsDark, applied.dark)) {
                            us.customThemeSeedsDark = prev?.hasDark ? prev.dark : {};
                            changed = true;
                        }
                        if (changed)
                            writeFile(path, `${JSON.stringify(config, null, 2)}\n`, 0o600);
                    }
                } catch (error) {
                    console.error('Duvar Antigravity config restore:', error);
                }
            }
            delete record.antigravityPrev;
            delete record.antigravityApplied;
            return true;
        },
    },
    {
        id: 'ghostty',
        schemaKey: 'palette-ghostty',
        isDetected(configDir = GLib.get_user_config_dir()) {
            const dir = GLib.build_filenamev([configDir, 'ghostty']);
            return GLib.file_test(dir, GLib.FileTest.IS_DIR) &&
                !GLib.file_test(dir, GLib.FileTest.IS_SYMLINK);
        },
        apply(pair, record, writeFile, configDir = GLib.get_user_config_dir(), notify = true) {
            const baseDir = GLib.build_filenamev([configDir, 'ghostty']);
            if (!GLib.file_test(baseDir, GLib.FileTest.IS_DIR) ||
                GLib.file_test(baseDir, GLib.FileTest.IS_SYMLINK))
                return false;

            const themesDir = GLib.build_filenamev([baseDir, 'themes']);
            if (GLib.mkdir_with_parents(themesDir, 0o755) !== 0)
                return false;

            const wanted = ghosttyThemes(pair);
            if (!record.ghosttyPrev)
                record.ghosttyPrev = {};

            let changed = false;
            for (const mode of ['light', 'dark']) {
                const filePath = GLib.build_filenamev([themesDir, `Duvar-${mode}`]);
                if (GLib.file_test(filePath, GLib.FileTest.IS_SYMLINK))
                    return false;
                const existing = readRegularUtf8(filePath);
                if (!record.ghosttyApplied) {
                    record.ghosttyPrev[mode] = existing.ok ? existing.text : null;
                }
                if (!existing.ok || existing.text !== wanted[mode]) {
                    writeFile(filePath, wanted[mode], 0o644);
                    changed = true;
                }
            }
            record.ghosttyApplied = wanted;
            if (changed && notify)
                reloadGhosttyViaDbus();
            return true;
        },
        restore(record, writeFile, configDir = GLib.get_user_config_dir(), notify = true) {
            if (!record.ghosttyApplied && !record.ghosttyPrev)
                return true;
            const themesDir = GLib.build_filenamev([configDir, 'ghostty', 'themes']);
            let changed = false;
            for (const mode of ['light', 'dark']) {
                const filePath = GLib.build_filenamev([themesDir, `Duvar-${mode}`]);
                if (GLib.file_test(filePath, GLib.FileTest.IS_SYMLINK))
                    continue;
                const current = readRegularUtf8(filePath);
                const applied = record.ghosttyApplied?.[mode];
                if (current.ok && applied && current.text === applied) {
                    const prev = record.ghosttyPrev?.[mode];
                    if (typeof prev === 'string') {
                        writeFile(filePath, prev, 0o644);
                    } else {
                        GLib.unlink(filePath);
                    }
                    changed = true;
                }
            }
            delete record.ghosttyPrev;
            delete record.ghosttyApplied;
            if (changed && notify)
                reloadGhosttyViaDbus();
            return true;
        },
    },
];

export function detectInstalledApps() {
    const out = {};
    for (const target of APP_TARGETS)
        out[target.id] = target.isDetected();
    return out;
}

export function syncAppTargets(settings, pair, record, writeFile) {
    for (const target of APP_TARGETS) {
        if (pair && settings.get_boolean(target.schemaKey))
            target.apply(pair, record, writeFile);
        else
            target.restore(record, writeFile);
    }
}

export function restoreAppTargets(record, writeFile) {
    for (const target of APP_TARGETS)
        target.restore(record, writeFile);
}
