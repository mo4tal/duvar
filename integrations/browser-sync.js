#!/usr/bin/env -S gjs -m
// Optional CLI bridge to inspect, apply once, or restore Duvar's OKLab palettes across 42 web browsers.
// Normally Duvar's GNOME Shell extension syncs detected browsers automatically when
// "Theme Web Browsers" (palette-browsers) is enabled under Colors -> Application Layers.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {BROWSER_CATALOG} from '../extension/lib/browserCatalog.js';
import {
    chromiumPrefsSeed, geckoChromeCss, qutebrowserThemePy, vivaldiThemeJson,
} from '../extension/lib/browserPalettes.js';
import {BrowserSync, defaultBrowserEnv, detectBrowsers} from '../extension/lib/browserSync.js';
import {validColors} from '../extension/lib/paletteMath.js';

const SCHEMA = 'org.gnome.shell.extensions.duvar';

function loadSettings() {
    const extSchemaDir = GLib.build_filenamev([
        GLib.get_user_data_dir(), 'gnome-shell', 'extensions', 'duvar@mo4tal.github.io', 'schemas',
    ]);
    const localSchemaDir = GLib.build_filenamev([GLib.get_current_dir(), 'extension', 'schemas']);
    const dir = GLib.file_test(`${extSchemaDir}/gschemas.compiled`, GLib.FileTest.IS_REGULAR)
        ? extSchemaDir : localSchemaDir;
    const source = Gio.SettingsSchemaSource.new_from_directory(dir, null, false);
    const schema = source.lookup(SCHEMA, false);
    if (!schema)
        throw new Error(`GSettings schema not found in ${dir}`);
    return Gio.Settings.new_full(schema, null, null);
}

function writeFile(path, content, mode = 0o644) {
    if (typeof GLib.file_set_contents_full === 'function')
        GLib.file_set_contents_full(path, content, GLib.FileSetContentsFlags.NONE, mode);
    else
        GLib.file_set_contents(path, content);
}

function readJsonOrNull(raw) {
    if (!raw)
        return null;
    try {
        return JSON.parse(raw);
    } catch (error) {
        console.error('Duvar JSON parse:', error);
        return null;
    }
}

const args = new Set(ARGV);
if (args.has('--help') || args.has('-h')) {
    print('Usage: gjs -m integrations/browser-sync.js [--list | --status | --print | --once | --restore]');
    imports.system.exit(0);
}

if (args.has('--list')) {
    const detected = detectBrowsers(defaultBrowserEnv(), null);
    for (const b of detected) {
        const state = !b.detected
            ? 'not installed'
            : b.liveGtk
                ? 'detected (live GTK)'
                : b.locked
                    ? 'detected (running/locked)'
                    : 'detected';
        print(`${b.id.padEnd(20)} ${b.engine.padEnd(12)} ${b.name.padEnd(24)} ${state}`);
    }
    print(`\nTotal supported browsers: ${BROWSER_CATALOG.length}`);
    imports.system.exit(0);
}

const settings = loadSettings();
const ownership = readJsonOrNull(settings.get_string('palette-ownership'));

if (args.has('--status')) {
    const detected = detectBrowsers(defaultBrowserEnv(), ownership);
    const installed = detected.filter(b => b.detected);
    print(JSON.stringify({
        totalSupported: BROWSER_CATALOG.length,
        enabled: settings.get_boolean('palette-browsers'),
        disabledIds: readJsonOrNull(settings.get_string('palette-browsers-disabled')) ?? [],
        detectedCount: installed.length,
        installed: installed.map(b => ({
            id: b.id,
            name: b.name,
            engine: b.engine,
            locked: b.locked,
            liveGtk: b.liveGtk,
            pendingLock: b.pendingLock,
            paths: b.installations.map(i => i.path),
        })),
    }, null, 2));
    imports.system.exit(0);
}

if (args.has('--restore')) {
    if (!ownership || (!ownership.browsersPrev && !ownership.browsersApplied)) {
        print('No managed browser theme changes recorded in palette-ownership.');
        imports.system.exit(0);
    }
    const sync = new BrowserSync(null);
    const res = sync.restore(ownership, writeFile);
    sync.destroy();
    if (res.pendingLocks) {
        settings.set_string('palette-ownership', JSON.stringify(ownership));
        print('Restored unlocked browsers; locked running browsers remain queued until closed.');
    } else if (!ownership.appliedTheme && !ownership.appliedAccent && !ownership.appliedGtk) {
        settings.set_string('palette-ownership', '');
        print('Restored all browser themes and cleared browser ownership state.');
    } else {
        settings.set_string('palette-ownership', JSON.stringify(ownership));
        print('Restored all browser themes.');
    }
    imports.system.exit(0);
}

const pair = readJsonOrNull(settings.get_string('palette-colors'));
if (!validColors(pair?.light) || !validColors(pair?.dark))
    throw new Error('No saved Duvar palette found in GSettings (prepare and save a palette in Duvar Colors first).');

const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
const activeDark = iface.get_string('color-scheme') === 'prefer-dark';
const useGtk = settings.get_boolean('palette-gtk');

if (args.has('--print') || !args.has('--once')) {
    print(JSON.stringify({
        chromiumSeed: chromiumPrefsSeed(pair, activeDark, useGtk),
        vivaldiLight: vivaldiThemeJson(pair.light, false),
        vivaldiDark: vivaldiThemeJson(pair.dark, true),
        geckoPreviewHeader: geckoChromeCss(pair, 'standard').split('\n').slice(0, 12).join('\n'),
        qutebrowserHeader: qutebrowserThemePy(pair, activeDark).split('\n').slice(0, 16).join('\n'),
    }, null, 2));
    imports.system.exit(0);
}

const record = ownership ?? {theme: '', accent: '', appliedTheme: '', appliedAccent: ''};
const disabledIds = readJsonOrNull(settings.get_string('palette-browsers-disabled')) ?? [];
const sync = new BrowserSync(null);
const summary = sync.sync(pair, {enabled: true, disabledIds, useGtk, activeDark}, record, writeFile);
sync.destroy();
settings.set_string('palette-ownership', JSON.stringify(record));
print(JSON.stringify(summary, null, 2));
