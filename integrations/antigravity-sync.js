#!/usr/bin/env -S gjs -m
// Optional CLI bridge to inspect, apply once, or reset Duvar's OKLab palettes for Antigravity App.
// Normally Duvar's GNOME Shell extension syncs ~/.gemini/config/config.json automatically when
// "Theme Antigravity App" (palette-antigravity) is enabled under Colors -> Application Layers.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {antigravitySeeds, validColors} from '../extension/lib/paletteMath.js';

const SCHEMA = 'org.gnome.shell.extensions.duvar';
const CONFIG_PATH = GLib.build_filenamev([GLib.get_home_dir(), '.gemini', 'config', 'config.json']);

function loadSettings() {
    const extSchemaDir = GLib.build_filenamev([
        GLib.get_user_data_dir(), 'gnome-shell', 'extensions', 'duvar@mo4tal.github.io', 'schemas',
    ]);
    const localSchemaDir = GLib.build_filenamev([GLib.get_current_dir(), 'extension', 'schemas']);
    const dir = GLib.file_test(`${extSchemaDir}/gschemas.compiled`, GLib.FileTest.IS_REGULAR)
        ? extSchemaDir : localSchemaDir;
    const source = Gio.SettingsSchemaSource.new_from_directory(dir, null, false);
    const schema = source.lookup(SCHEMA, false);
    if (!schema) throw new Error(`GSettings schema not found in ${dir}`);
    return Gio.Settings.new_full(schema, null, null);
}

function readConfig(path) {
    const file = Gio.File.new_for_path(path);
    const info = file.query_info('standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    if (info.get_file_type() !== Gio.FileType.REGULAR)
        throw new Error(`Refusing to modify non-regular file: ${path}`);
    const [, bytes] = file.load_contents(null);
    return JSON.parse(new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes));
}

function writeConfig(path, obj) {
    const content = `${JSON.stringify(obj, null, 2)}\n`;
    if (typeof GLib.file_set_contents_full === 'function')
        GLib.file_set_contents_full(path, content, GLib.FileSetContentsFlags.NONE, 0o600);
    else
        GLib.file_set_contents(path, content);
}

const args = new Set(ARGV);
if (args.has('--help') || args.has('-h')) {
    print('Usage: gjs -m integrations/antigravity-sync.js [--print | --once | --restore]');
    imports.system.exit(0);
}

if (args.has('--restore')) {
    const cfg = readConfig(CONFIG_PATH);
    cfg.userSettings ??= {};
    cfg.userSettings.customThemeSeedsLight = {};
    cfg.userSettings.customThemeSeedsDark = {};
    writeConfig(CONFIG_PATH, cfg);
    print(`Restored default Antigravity theme seeds in ${CONFIG_PATH}`);
    imports.system.exit(0);
}

const settings = loadSettings();
const raw = settings.get_string('palette-colors');
const pair = raw ? JSON.parse(raw) : null;
if (!validColors(pair?.light) || !validColors(pair?.dark))
    throw new Error('No saved Duvar palette found in GSettings (prepare and save a palette in Duvar Colors first).');

const seeds = {
    customThemeSeedsLight: antigravitySeeds(pair.light, false),
    customThemeSeedsDark: antigravitySeeds(pair.dark, true),
};

if (args.has('--print') || !args.has('--once')) {
    print(JSON.stringify(seeds, null, 2));
} else {
    const cfg = readConfig(CONFIG_PATH);
    cfg.userSettings ??= {};
    cfg.userSettings.customThemeSeedsLight = seeds.customThemeSeedsLight;
    cfg.userSettings.customThemeSeedsDark = seeds.customThemeSeedsDark;
    writeConfig(CONFIG_PATH, cfg);
    print(`Updated Antigravity custom theme seeds in ${CONFIG_PATH}`);
}
