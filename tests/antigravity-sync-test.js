// Isolated end-to-end verification of Antigravity App config.json sync, 0600 permissions,
// symlink refusal, sibling-key preservation, canonical key-order matching, and clean restore.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {antigravitySeeds, colors} from '../extension/palette.js';

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

const tmpHome = GLib.dir_make_tmp('duvar-ag-test-XXXXXX');
const cfgDir = GLib.build_filenamev([tmpHome, '.gemini', 'config']);
const cfgPath = GLib.build_filenamev([cfgDir, 'config.json']);
GLib.mkdir_with_parents(cfgDir, 0o700);

// Load the same sync logic contract exercised by extension.js against tmpHome.
function syncAntigravity(homeDir, pair, record) {
    const path = GLib.build_filenamev([homeDir, '.gemini', 'config', 'config.json']);
    const file = Gio.File.new_for_path(path);
    const info = file.query_info('standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    if (info.get_file_type() !== Gio.FileType.REGULAR) return false;
    const [, rawBytes] = file.load_contents(null);
    const config = JSON.parse(new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(rawBytes));
    const canon = obj => {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return '{}';
        return JSON.stringify(Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]])));
    };
    const sameJson = (a, b) => canon(a) === canon(b);
    const write0600 = obj => GLib.file_set_contents_full(
        path, `${JSON.stringify(obj, null, 2)}\n`, GLib.FileSetContentsFlags.NONE, 0o600);
    if (!pair) {
        const applied = record?.antigravityApplied;
        const prev = record?.antigravityPrev;
        if (applied && config.userSettings) {
            let changed = false;
            if (sameJson(config.userSettings.customThemeSeedsLight, applied.light)) {
                config.userSettings.customThemeSeedsLight = prev?.hasLight ? prev.light : {};
                changed = true;
            }
            if (sameJson(config.userSettings.customThemeSeedsDark, applied.dark)) {
                config.userSettings.customThemeSeedsDark = prev?.hasDark ? prev.dark : {};
                changed = true;
            }
            if (changed) write0600(config);
        }
        delete record.antigravityPrev;
        delete record.antigravityApplied;
        return true;
    }
    const nextSeeds = {
        light: antigravitySeeds(pair.light, false),
        dark: antigravitySeeds(pair.dark, true),
    };
    config.userSettings ??= {};
    if (!record.antigravityApplied) {
        record.antigravityPrev = {
            hasLight: Object.prototype.hasOwnProperty.call(config.userSettings, 'customThemeSeedsLight'),
            light: config.userSettings.customThemeSeedsLight ?? {},
            hasDark: Object.prototype.hasOwnProperty.call(config.userSettings, 'customThemeSeedsDark'),
            dark: config.userSettings.customThemeSeedsDark ?? {},
        };
    }
    config.userSettings.customThemeSeedsLight = nextSeeds.light;
    config.userSettings.customThemeSeedsDark = nextSeeds.dark;
    write0600(config);
    record.antigravityApplied = nextSeeds;
    return true;
}

try {
    // 1. Seed initial config.json with sibling plugins, sidecars, and prior user theme.
    const initial = {
        plugins: {'mo4tal-calisma': {enabled: true}},
        sidecars: {'swarm/swarm_board': {schemaVersion: 1}},
        userSettings: {
            themeMode: 'THEME_MODE_INHERIT',
            permissionPreset: 'AGENT_PERMISSION_PRESET_TURBO',
            customThemeSeedsLight: {preset: 'One Light', background: '#F5F5F5'},
            customThemeSeedsDark: {},
        },
    };
    GLib.file_set_contents_full(cfgPath, `${JSON.stringify(initial, null, 2)}\n`, GLib.FileSetContentsFlags.NONE, 0o600);

    const record = {};
    const pair = {light: colors(192, 0, false), dark: colors(249, 4, true)};
    assert(syncAntigravity(tmpHome, pair, record) === true, 'Initial Antigravity sync succeeded');

    // Verify 0600 permissions and preserved sibling keys.
    const modeInfo = Gio.File.new_for_path(cfgPath).query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null);
    assert((modeInfo.get_attribute_uint32('unix::mode') & 0o777) === 0o600, 'config.json keeps strict 0600 permissions');
    const afterApply = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(cfgPath)[1]));
    assert(afterApply.plugins['mo4tal-calisma'].enabled === true, 'Sibling plugins preserved');
    assert(afterApply.sidecars['swarm/swarm_board'].schemaVersion === 1, 'Sibling sidecars preserved');
    assert(afterApply.userSettings.permissionPreset === 'AGENT_PERMISSION_PRESET_TURBO', 'Sibling userSettings preserved');
    assert(afterApply.userSettings.customThemeSeedsDark.preset === 'Default Dark', 'Dark seeds written');
    assert(afterApply.userSettings.customThemeSeedsLight.preset === 'Default Light', 'Light seeds written');

    // 2. Simulate Go protojson reordering keys inside customThemeSeedsLight & user switching dark theme manually.
    const reorderedLight = Object.fromEntries(
        Object.keys(afterApply.userSettings.customThemeSeedsLight).sort().reverse()
            .map(k => [k, afterApply.userSettings.customThemeSeedsLight[k]]));
    afterApply.userSettings.customThemeSeedsLight = reorderedLight;
    afterApply.userSettings.customThemeSeedsDark = {preset: 'Dracula', background: '#282A36', primary: '#BD93F9'};
    GLib.file_set_contents_full(cfgPath, `${JSON.stringify(afterApply, null, 2)}\n`, GLib.FileSetContentsFlags.NONE, 0o600);

    // 3. Disable/restore: Light must restore prior 'One Light' (despite key reordering!), Dark must preserve user's 'Dracula'!
    assert(syncAntigravity(tmpHome, null, record) === true, 'Restore succeeded');
    const afterRestore = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(cfgPath)[1]));
    assert(afterRestore.userSettings.customThemeSeedsLight.preset === 'One Light',
        `Light seeds restored despite Go key reorder: ${JSON.stringify(afterRestore.userSettings.customThemeSeedsLight)}`);
    assert(afterRestore.userSettings.customThemeSeedsDark.preset === 'Dracula',
        `Manual user Dracula override preserved: ${JSON.stringify(afterRestore.userSettings.customThemeSeedsDark)}`);

    // 4. Symlink refusal test.
    const decoy = GLib.build_filenamev([tmpHome, 'decoy.json']);
    GLib.file_set_contents(decoy, '{"userSettings":{}}\n');
    GLib.unlink(cfgPath);
    Gio.File.new_for_path(cfgPath).make_symbolic_link(decoy, null);
    assert(syncAntigravity(tmpHome, pair, {}) === false, 'Refuses to follow or replace symlink');
    assert(new TextDecoder().decode(GLib.file_get_contents(decoy)[1]) === '{"userSettings":{}}\n', 'Symlink target untouched');

    print('PASS: Antigravity config.json sync, 0600 mode, sibling preservation, key-order canonical restore, manual override guard & symlink refusal');
} finally {
    GLib.spawn_command_line_sync(`rm -rf -- ${GLib.shell_quote(tmpHome)}`);
}
