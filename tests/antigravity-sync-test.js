// Isolated verification of Antigravity & Ghostty sync via extension/lib/appSync.js:
// 0600/0644 permissions, symlink refusal, sibling-key preservation, and clean restore.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {APP_TARGETS} from '../extension/lib/appSync.js';
import {colors} from '../extension/lib/paletteMath.js';

function assert(cond, msg) {
    if (!cond)
        throw new Error(`ASSERT FAILED: ${msg}`);
}

const writeFile = (path, content, mode = 0o644) =>
    GLib.file_set_contents_full(path, content, GLib.FileSetContentsFlags.NONE, mode);

const tmpHome = GLib.dir_make_tmp('duvar-appsync-test-XXXXXX');
const agDir = GLib.build_filenamev([tmpHome, '.gemini', 'config']);
const agPath = GLib.build_filenamev([agDir, 'config.json']);
GLib.mkdir_with_parents(agDir, 0o700);

const agTarget = APP_TARGETS.find(t => t.id === 'antigravity');
const ghosttyTarget = APP_TARGETS.find(t => t.id === 'ghostty');
assert(agTarget && ghosttyTarget, 'Both antigravity and ghostty targets registered');

try {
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
    writeFile(agPath, `${JSON.stringify(initial, null, 2)}\n`, 0o600);

    const record = {};
    const pair = {light: colors(192, 0, false), dark: colors(249, 4, true)};
    assert(agTarget.isDetected(tmpHome) === true, 'Antigravity detected');
    assert(agTarget.apply(pair, record, writeFile, tmpHome) === true, 'Initial Antigravity sync succeeded');

    const modeInfo = Gio.File.new_for_path(agPath).query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null);
    assert((modeInfo.get_attribute_uint32('unix::mode') & 0o777) === 0o600, 'config.json keeps 0600 permissions');
    const afterApply = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(agPath)[1]));
    assert(afterApply.plugins['mo4tal-calisma'].enabled === true, 'Sibling plugins preserved');
    assert(afterApply.userSettings.customThemeSeedsDark.preset === 'Default Dark', 'Dark seeds written');
    assert(afterApply.userSettings.customThemeSeedsLight.preset === 'Default Light', 'Light seeds written');

    // Simulate Go protojson key reorder + manual dark override
    const reorderedLight = Object.fromEntries(
        Object.keys(afterApply.userSettings.customThemeSeedsLight).sort().reverse()
            .map(k => [k, afterApply.userSettings.customThemeSeedsLight[k]])
    );
    afterApply.userSettings.customThemeSeedsLight = reorderedLight;
    afterApply.userSettings.customThemeSeedsDark = {preset: 'Dracula', background: '#282A36', primary: '#BD93F9'};
    writeFile(agPath, `${JSON.stringify(afterApply, null, 2)}\n`, 0o600);

    assert(agTarget.restore(record, writeFile, tmpHome) === true, 'Antigravity restore succeeded');
    const afterRestore = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(agPath)[1]));
    assert(afterRestore.userSettings.customThemeSeedsLight.preset === 'One Light', 'Light seeds restored');
    assert(afterRestore.userSettings.customThemeSeedsDark.preset === 'Dracula', 'Manual Dracula preserved');

    // Antigravity symlink refusal
    const decoy = GLib.build_filenamev([tmpHome, 'decoy.json']);
    GLib.file_set_contents(decoy, '{"userSettings":{}}\n');
    GLib.unlink(agPath);
    Gio.File.new_for_path(agPath).make_symbolic_link(decoy, null);
    assert(agTarget.isDetected(tmpHome) === false, 'Symlink not detected');
    assert(agTarget.apply(pair, {}, writeFile, tmpHome) === false, 'Refuses symlink');

    // Ghostty target tests
    const cfgRoot = GLib.build_filenamev([tmpHome, '.config']);
    const ghosttyDir = GLib.build_filenamev([cfgRoot, 'ghostty']);
    assert(ghosttyTarget.isDetected(cfgRoot) === false, 'Ghostty not detected before dir exists');
    GLib.mkdir_with_parents(ghosttyDir, 0o755);
    assert(ghosttyTarget.isDetected(cfgRoot) === true, 'Ghostty detected when dir exists');

    const gRecord = {};
    assert(ghosttyTarget.apply(pair, gRecord, writeFile, cfgRoot, false) === true, 'Ghostty apply succeeded');
    const lightThemePath = GLib.build_filenamev([ghosttyDir, 'themes', 'Duvar-light']);
    const darkThemePath = GLib.build_filenamev([ghosttyDir, 'themes', 'Duvar-dark']);
    assert(GLib.file_test(lightThemePath, GLib.FileTest.IS_REGULAR), 'Duvar-light written');
    assert(GLib.file_test(darkThemePath, GLib.FileTest.IS_REGULAR), 'Duvar-dark written');
    const darkText = new TextDecoder().decode(GLib.file_get_contents(darkThemePath)[1]);
    assert(darkText.includes(`background = ${pair.dark.surface}`), 'Ghostty background matches dark surface');

    assert(ghosttyTarget.restore(gRecord, writeFile, cfgRoot, false) === true, 'Ghostty restore succeeded');
    assert(!GLib.file_test(lightThemePath, GLib.FileTest.EXISTS), 'Duvar-light removed on restore');
    assert(!GLib.file_test(darkThemePath, GLib.FileTest.EXISTS), 'Duvar-dark removed on restore');

    print('APP_SYNC TEST PASSED (Antigravity + Ghostty)');
} finally {
    Gio.File.new_for_path(tmpHome).query_info('standard::type', Gio.FileQueryInfoFlags.NONE, null);
    GLib.spawn_command_line_sync(`rm -rf "${tmpHome}"`);
}
