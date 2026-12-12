// Isolated verification of 42-browser detection, SingletonLock protection (native UID + Flatpak bwrap),
// deferred unlock flush via Gio.FileMonitor, O(1) zero-I/O fast path, Web Store pack cleanup,
// BOM/@charset/@namespace CSS safety, Qutebrowser autoconfig, Luakit theme.lua, and 100% lossless restore.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {BROWSER_CATALOG} from '../extension/lib/browserCatalog.js';
import {skColorInt32} from '../extension/lib/browserPalettes.js';
import {BrowserSync, detectBrowsers} from '../extension/lib/browserSync.js';
import {colors} from '../extension/lib/paletteMath.js';

function assert(cond, msg) {
    if (!cond)
        throw new Error(`ASSERT FAILED: ${msg}`);
}

let writeCounter = 0;
const writeFile = (path, content, mode = 0o644) => {
    writeCounter++;
    return GLib.file_set_contents_full(path, content, GLib.FileSetContentsFlags.NONE, mode);
};

const readUtf8 = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

const tmpRoot = GLib.dir_make_tmp('duvar-browsersync-test-XXXXXX');
const env = {
    homeDir: GLib.build_filenamev([tmpRoot, 'home']),
    configDir: GLib.build_filenamev([tmpRoot, 'home', '.config']),
    dataDir: GLib.build_filenamev([tmpRoot, 'home', '.local', 'share']),
    runtimeDir: GLib.build_filenamev([tmpRoot, 'runtime']),
};
GLib.mkdir_with_parents(env.configDir, 0o700);
GLib.mkdir_with_parents(env.dataDir, 0o700);
GLib.mkdir_with_parents(env.runtimeDir, 0o700);

try {
    // 1. Verify catalog completeness (42 unique browsers).
    assert(BROWSER_CATALOG.length === 42, `Expected 42 browsers, got ${BROWSER_CATALOG.length}`);
    assert(new Set(BROWSER_CATALOG.map(b => b.id)).size === 42, 'Browser IDs must be unique');

    // 2. Verify Helium headless dir is ignored, while real Helium + multi-profile + System Profile exclusion work.
    const headlessDir = GLib.build_filenamev([env.configDir, 'net.imput.helium-headless', 'Default']);
    GLib.mkdir_with_parents(headlessDir, 0o700);
    writeFile(`${headlessDir}/Preferences`, '{"browser":{}}', 0o600);

    assert(detectBrowsers(env).every(b => !b.detected), 'Headless helium must not trigger detection');

    const heliumRoot = GLib.build_filenamev([env.configDir, 'net.imput.helium']);
    const heliumDef = GLib.build_filenamev([heliumRoot, 'Default']);
    const heliumP1 = GLib.build_filenamev([heliumRoot, 'Profile 1']);
    const heliumSys = GLib.build_filenamev([heliumRoot, 'System Profile']);
    for (const d of [heliumDef, heliumP1, heliumSys])
        GLib.mkdir_with_parents(d, 0o700);

    const origHeliumPrefs = JSON.stringify({
        extensions: {theme: {id: 'custom_ext_id', system_theme: 0, pack: '/tmp/Cached Theme.pak'}},
        browser: {theme: {color_scheme2: 2, color_variant2: 1, user_color2: -12345}},
        profile: {name: 'User'},
    });
    writeFile(`${heliumDef}/Preferences`, origHeliumPrefs, 0o600);
    writeFile(`${heliumP1}/Preferences`, JSON.stringify({browser: {}}), 0o600);
    writeFile(`${heliumSys}/Preferences`, JSON.stringify({browser: {}}), 0o600);

    // 3. Verify live PID SingletonLock vs stale/UID-mismatch/Flatpak-namespace locks.
    const selfPid = GLib.file_read_link('/proc/self');
    const host = GLib.get_host_name();
    Gio.File.new_for_path(`${heliumRoot}/SingletonLock`).make_symbolic_link(`${host}-${selfPid}`, null);

    // Brave with stale dead PID lock (must be treated as unlocked!).
    const braveRoot = GLib.build_filenamev([env.configDir, 'BraveSoftware', 'Brave-Browser']);
    GLib.mkdir_with_parents(`${braveRoot}/Default`, 0o700);
    const origBravePrefs = JSON.stringify({extensions: {theme: {system_theme: 0}}, browser: {}});
    writeFile(`${braveRoot}/Default/Preferences`, origBravePrefs, 0o600);
    Gio.File.new_for_path(`${braveRoot}/SingletonLock`).make_symbolic_link(`${host}-999999999`, null);

    // Thorium with PID 1 (init/container entrypoint and UID 0 on desktop -> stale lock bypassed!).
    const thoriumRoot = GLib.build_filenamev([env.configDir, 'thorium']);
    GLib.mkdir_with_parents(`${thoriumRoot}/Default`, 0o700);
    writeFile(`${thoriumRoot}/Default/Preferences`, JSON.stringify({extensions: {theme: {system_theme: 0}}}), 0o600);
    Gio.File.new_for_path(`${thoriumRoot}/SingletonLock`).make_symbolic_link(`${host}-1`, null);

    // Flatpak Chromium with container PID-2 SingletonLock & NO running .flatpak instance -> unlocked!
    const fpChromiumRoot = GLib.build_filenamev([env.homeDir, '.var', 'app', 'org.chromium.Chromium', 'config', 'chromium']);
    const fpChromiumDef = GLib.build_filenamev([fpChromiumRoot, 'Default']);
    GLib.mkdir_with_parents(fpChromiumDef, 0o700);
    const origFpPrefs = JSON.stringify({extensions: {theme: {system_theme: 0}}, browser: {}});
    writeFile(`${fpChromiumDef}/Preferences`, origFpPrefs, 0o600);
    Gio.File.new_for_path(`${fpChromiumRoot}/SingletonLock`).make_symbolic_link(`${host}-2`, null);

    // Flatpak Brave with container PID-2 SingletonLock AND live .flatpak instance matching selfPid -> locked!
    const fpBraveRoot = GLib.build_filenamev([env.homeDir, '.var', 'app', 'com.brave.Browser', 'config', 'BraveSoftware', 'Brave-Browser']);
    GLib.mkdir_with_parents(`${fpBraveRoot}/Default`, 0o700);
    writeFile(`${fpBraveRoot}/Default/Preferences`, JSON.stringify({extensions: {theme: {system_theme: 0}}}), 0o600);
    Gio.File.new_for_path(`${fpBraveRoot}/SingletonLock`).make_symbolic_link(`${host}-2`, null);
    const fpInstDir = GLib.build_filenamev([env.runtimeDir, '.flatpak', 'inst-brave-1']);
    GLib.mkdir_with_parents(fpInstDir, 0o700);
    writeFile(`${fpInstDir}/info`, '[Application]\nname=com.brave.Browser\n', 0o600);
    writeFile(`${fpInstDir}/bwrapinfo.json`, JSON.stringify({'child-pid': Number(selfPid)}), 0o600);

    // Vivaldi with existing custom_ui_css_dir preserved.
    const vivaldiRoot = GLib.build_filenamev([env.configDir, 'vivaldi']);
    const vivaldiCustomMods = GLib.build_filenamev([tmpRoot, 'my-vivaldi-mods']);
    GLib.mkdir_with_parents(`${vivaldiRoot}/Default`, 0o700);
    GLib.mkdir_with_parents(vivaldiCustomMods, 0o755);
    const origVivaldiPrefs = JSON.stringify({
        vivaldi: {appearance: {use_custom_ui_css: true, custom_ui_css_dir: vivaldiCustomMods}},
        extensions: {theme: {system_theme: 0}},
    });
    writeFile(`${vivaldiRoot}/Default/Preferences`, origVivaldiPrefs, 0o600);

    // Firefox with UTF-8 BOM + @charset + @namespace + Zen + Tor Browser (privacy isolation!).
    const ffRoot = GLib.build_filenamev([env.homeDir, '.mozilla', 'firefox']);
    const ffProf = GLib.build_filenamev([ffRoot, 'abc123.default-release']);
    GLib.mkdir_with_parents(`${ffProf}/chrome`, 0o755);
    writeFile(`${ffRoot}/profiles.ini`, '[Profile0]\nIsRelative=1\nPath=abc123.default-release\n', 0o644);
    const existingUserChrome = '\uFEFF@charset "UTF-8";\n@namespace url("http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul");\n#nav-bar { opacity: 0.99; }\n';
    writeFile(`${ffProf}/chrome/userChrome.css`, existingUserChrome, 0o644);

    const zenRoot = GLib.build_filenamev([env.homeDir, '.zen']);
    const zenProf = GLib.build_filenamev([zenRoot, 'xyz.Default (release)']);
    GLib.mkdir_with_parents(zenProf, 0o755);
    writeFile(`${zenRoot}/profiles.ini`, '[Profile0]\nIsRelative=1\nPath=xyz.Default (release)\n', 0o644);

    const torRoot = GLib.build_filenamev([env.dataDir, 'torbrowser', 'tbb', 'x86_64', 'tor-browser', 'Browser', 'TorBrowser', 'Data', 'Browser']);
    const torProf = GLib.build_filenamev([torRoot, 'profile.default']);
    GLib.mkdir_with_parents(torProf, 0o755);
    writeFile(`${torRoot}/profiles.ini`, '[Profile0]\nIsRelative=1\nPath=profile.default\n', 0o644);

    // Flatpak Epiphany, Qutebrowser, Vieb, Nyxt, Luakit (with existing theme.lua), Falkon, Otter.
    const fpEpiphany = GLib.build_filenamev([env.homeDir, '.var', 'app', 'org.gnome.Epiphany']);
    GLib.mkdir_with_parents(fpEpiphany, 0o755);

    const quteDir = GLib.build_filenamev([env.configDir, 'qutebrowser']);
    GLib.mkdir_with_parents(quteDir, 0o755);
    const origQuteCfg = 'config.load_autoconfig(False)\n';
    writeFile(`${quteDir}/config.py`, origQuteCfg, 0o644);

    const viebDir = GLib.build_filenamev([env.homeDir, '.vieb']);
    GLib.mkdir_with_parents(viebDir, 0o755);

    const nyxtDir = GLib.build_filenamev([env.configDir, 'nyxt']);
    GLib.mkdir_with_parents(nyxtDir, 0o755);

    const luakitDir = GLib.build_filenamev([env.configDir, 'luakit']);
    GLib.mkdir_with_parents(luakitDir, 0o755);
    const origLuakitTheme = 'local theme = {}\ntheme.font = "14px sans"\nreturn theme\n';
    writeFile(`${luakitDir}/theme.lua`, origLuakitTheme, 0o644);

    const falkonDir = GLib.build_filenamev([env.configDir, 'falkon']);
    GLib.mkdir_with_parents(`${falkonDir}/profiles/default`, 0o755);
    const origFalkonIni = '[Themes]\nactiveTheme=linux\n';
    writeFile(`${falkonDir}/profiles/default/settings.ini`, origFalkonIni, 0o644);

    const otterDir = GLib.build_filenamev([env.configDir, 'otter']);
    GLib.mkdir_with_parents(otterDir, 0o755);
    const origOtterConf = '[Paths]\nStyleSheet=/tmp/custom.css\n';
    writeFile(`${otterDir}/otter.conf`, origOtterConf, 0o644);

    // 4. Sync while Helium & Flatpak Brave are locked!
    const pair = {light: colors(210, 0, false), dark: colors(210, 0, true)};
    const record = {};
    let unlockCallbackCount = 0;
    const browserSync = new BrowserSync(() => {
        unlockCallbackCount++;
    }, env);

    const res1 = browserSync.sync(pair, {enabled: true, disabledIds: [], useGtk: true, activeDark: true}, record, writeFile);
    assert(res1.pending.includes('helium'), 'Running Helium must stay pending while locked');
    assert(readUtf8(`${heliumDef}/Preferences`) === origHeliumPrefs, 'Locked Helium Preferences must not be touched');
    assert(detectBrowsers(env).find(b => b.id === 'brave').installations.find(i => i.kind === 'flatpak').locked === true,
        'Live Flatpak Brave detected as locked via .flatpak bwrapinfo');

    // Brave (native stale lock) & Thorium (UID mismatch) were bypassed & updated!
    const bravePrefsAfter = JSON.parse(readUtf8(`${braveRoot}/Default/Preferences`));
    assert(bravePrefsAfter.extensions.theme.system_theme === 1, 'Brave uses live system GTK theme');
    const thoriumPrefsAfter = JSON.parse(readUtf8(`${thoriumRoot}/Default/Preferences`));
    assert(thoriumPrefsAfter.extensions.theme.system_theme === 1, 'Thorium UID-1 stale lock bypassed');
    const braveMode = Gio.File.new_for_path(`${braveRoot}/Default/Preferences`)
        .query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null).get_attribute_uint32('unix::mode') & 0o777;
    assert(braveMode === 0o600, `Brave Preferences permissions expected 0600, got ${braveMode.toString(8)}`);

    // Flatpak Chromium had stale PID-2 lock (no .flatpak entry) & no xdg-data/themes -> fell back to user_color2!
    const fpPrefsAfter = JSON.parse(readUtf8(`${fpChromiumDef}/Preferences`));
    assert(fpPrefsAfter.extensions.theme.system_theme === 0, 'Sandboxed Flatpak Chromium avoids broken system_theme=1');
    assert(fpPrefsAfter.extensions.theme.id === 'user_color_theme_id', 'Sandboxed Flatpak Chromium sets user_color_theme_id');
    assert(fpPrefsAfter.browser.theme.user_color2 === skColorInt32(pair.dark.accent), 'Flatpak Chromium sets OKLab user_color2');

    // Vivaldi preserved user's custom_ui_css_dir & wrote duvar-palette.css inside it!
    assert(GLib.file_test(`${vivaldiCustomMods}/duvar-palette.css`, GLib.FileTest.IS_REGULAR), 'Vivaldi CSS written into user mod dir');

    // Firefox preserved existing userChrome.css, stripped mid-file BOM, kept @charset -> @import -> @namespace!
    const ffUc = readUtf8(`${ffProf}/chrome/userChrome.css`);
    assert(!ffUc.includes('\uFEFF'), 'Firefox userChrome.css must have no mid-file UTF-8 BOM');
    const charsetIdx = ffUc.indexOf('@charset "UTF-8";');
    const importIdx = ffUc.indexOf('@import url("duvar-palette.css");');
    const nsIdx = ffUc.indexOf('@namespace');
    assert(charsetIdx === 0 && importIdx > charsetIdx && nsIdx > importIdx,
        'Firefox CSS order must be @charset -> @import -> @namespace');
    assert(readUtf8(`${ffProf}/user.js`).includes('toolkit.legacyUserProfileCustomizations.stylesheets'), 'Firefox enabled stylesheets');

    // Zen has --zen-primary-color.
    assert(readUtf8(`${zenProf}/chrome/duvar-palette.css`).includes('--zen-primary-color:'), 'Zen tokens generated');

    // Tor Browser privacy check: userChrome.css OK, ZERO user.js or userContent.css!
    assert(GLib.file_test(`${torProf}/chrome/duvar-palette.css`, GLib.FileTest.IS_REGULAR), 'Tor Browser palette written');
    assert(!GLib.file_test(`${torProf}/user.js`, GLib.FileTest.EXISTS), 'Tor Browser must NEVER create user.js');
    assert(!GLib.file_test(`${torProf}/chrome/userContent.css`, GLib.FileTest.EXISTS), 'Tor Browser must NEVER create userContent.css');

    // Qutebrowser existing config.py did NOT duplicate load_autoconfig(); Luakit updated theme.lua without creating rc.lua!
    const quteCfgAfter = readUtf8(`${quteDir}/config.py`);
    assert(quteCfgAfter.includes(origQuteCfg) && quteCfgAfter.match(/load_autoconfig/g).length === 1,
        'Existing Qutebrowser config.py must not duplicate load_autoconfig');
    assert(!GLib.file_test(`${luakitDir}/rc.lua`, GLib.FileTest.EXISTS), 'Luakit must NEVER create shadowing rc.lua');
    assert(readUtf8(`${luakitDir}/theme.lua`).includes('theme.font = "14px sans"') &&
        readUtf8(`${luakitDir}/theme.lua`).includes('dofile('), 'Luakit preserved custom theme.lua and injected Duvar colors');

    // 5. Unlock Helium & remove Flatpak Brave runtime instance, then test Gio.FileMonitor + Web Store pack cleanup!
    GLib.spawn_command_line_sync(`rm -rf "${fpInstDir}"`);
    GLib.unlink(`${heliumRoot}/SingletonLock`);
    const loop = GLib.MainLoop.new(null, false);
    const waitTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
        loop.quit();
        return GLib.SOURCE_REMOVE;
    });
    const pollTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 40, () => {
        if (unlockCallbackCount > 0) {
            loop.quit();
            return GLib.SOURCE_REMOVE;
        }
        return GLib.SOURCE_CONTINUE;
    });
    loop.run();
    GLib.Source.remove(waitTimer);
    if (unlockCallbackCount === 0)
        GLib.Source.remove(pollTimer);
    assert(unlockCallbackCount > 0, 'Removing SingletonLock must fire deferred unlock callback');

    const res2 = browserSync.sync(pair, {enabled: true, disabledIds: [], useGtk: true, activeDark: true}, record, writeFile);
    assert(!res2.pending.includes('helium') && res2.live.includes('helium'), 'Unlocked Helium synced into live GTK mode');
    const heliumDefAfter = JSON.parse(readUtf8(`${heliumDef}/Preferences`));
    const heliumP1After = JSON.parse(readUtf8(`${heliumP1}/Preferences`));
    assert(heliumDefAfter.extensions.theme.system_theme === 1, 'Helium Default synced');
    assert(heliumDefAfter.extensions.theme.pack === undefined, 'Web Store pack removed when applying Duvar theme');
    assert(heliumP1After.extensions.theme.system_theme === 1, 'Helium Profile 1 synced');
    assert(heliumDefAfter.profile.name === 'User', 'Helium sibling keys preserved');

    // 6. Verify O(1) zero-disk-I/O fast path on repeated identical sync()!
    const writesBeforeFastPath = writeCounter;
    const fastRes = browserSync.sync(pair, {enabled: true, disabledIds: [], useGtk: true, activeDark: true}, record, writeFile);
    assert(writeCounter === writesBeforeFastPath, `O(1) fast path must execute 0 writes, got ${writeCounter - writesBeforeFastPath}`);
    assert(fastRes.live.includes('helium'), 'Fast path returns cached summary');

    // 7. Selective disable of qutebrowser restores ONLY qutebrowser, and disabled-while-locked Helium stays pending until unlocked!
    Gio.File.new_for_path(`${heliumRoot}/SingletonLock`).make_symbolic_link(`${host}-${selfPid}`, null);
    const disRes = browserSync.sync(pair, {enabled: true, disabledIds: ['qutebrowser', 'helium'], useGtk: true, activeDark: true}, record, writeFile);
    assert(disRes.pending.includes('helium'), 'Individually disabled locked Helium must track pending restore');
    assert(readUtf8(`${quteDir}/config.py`).trim() === origQuteCfg.trim(), 'Selective disable restored qutebrowser');
    assert(!GLib.file_test(`${quteDir}/duvar_theme.py`, GLib.FileTest.EXISTS), 'qutebrowser theme file deleted');

    // Verify new Qutebrowser config creation includes config.load_autoconfig().
    GLib.unlink(`${quteDir}/config.py`);
    browserSync.sync(pair, {enabled: true, disabledIds: ['helium'], useGtk: true, activeDark: true}, record, writeFile);
    assert(readUtf8(`${quteDir}/config.py`).includes('config.load_autoconfig()'), 'New Qutebrowser config.py preserves autoconfig');

    // Unlock Helium and run full lossless restore.
    GLib.unlink(`${heliumRoot}/SingletonLock`);
    const rest = browserSync.restore(record, writeFile);
    assert(rest.pendingLocks === false, 'All unlocked browsers restored cleanly');
    assert(readUtf8(`${heliumDef}/Preferences`) === origHeliumPrefs, 'Helium Preferences + Web Store pack restored 100%');
    assert(readUtf8(`${braveRoot}/Default/Preferences`) === origBravePrefs, 'Brave Preferences restored 100%');
    assert(readUtf8(`${fpChromiumDef}/Preferences`) === origFpPrefs, 'Flatpak Chromium Preferences restored 100%');
    assert(readUtf8(`${ffProf}/chrome/userChrome.css`).includes('@namespace') &&
        !readUtf8(`${ffProf}/chrome/userChrome.css`).includes('duvar-palette.css'), 'Firefox userChrome.css restored cleanly');
    assert(!GLib.file_test(`${ffProf}/user.js`, GLib.FileTest.EXISTS), 'Duvar-created user.js removed');
    assert(!GLib.file_test(`${vivaldiCustomMods}/duvar-palette.css`, GLib.FileTest.EXISTS), 'Vivaldi CSS removed');
    assert(!GLib.file_test(`${fpEpiphany}/config/gtk-4.0/duvar-palette.css`, GLib.FileTest.EXISTS), 'Flatpak Epiphany CSS removed');
    assert(readUtf8(`${luakitDir}/theme.lua`) === origLuakitTheme, 'Luakit theme.lua restored byte-for-byte');
    assert(readUtf8(`${falkonDir}/profiles/default/settings.ini`) === origFalkonIni, 'Falkon INI restored');
    assert(readUtf8(`${otterDir}/otter.conf`) === origOtterConf, 'Otter conf restored');

    // 8. Symlink refusal verification.
    const decoy = GLib.build_filenamev([tmpRoot, 'decoy.json']);
    writeFile(decoy, '{"should":"stay"}', 0o644);
    GLib.unlink(`${braveRoot}/Default/Preferences`);
    Gio.File.new_for_path(`${braveRoot}/Default/Preferences`).make_symbolic_link(decoy, null);
    browserSync.sync(pair, {enabled: true, disabledIds: [], useGtk: true, activeDark: true}, {}, writeFile);
    assert(readUtf8(decoy) === '{"should":"stay"}', 'Refused symlinked browser Preferences');

    browserSync.destroy();
    print('BROWSER_SYNC TEST PASSED (42 browsers, Flatpak bwrap + UID locks, Web Store pack, O(1) fast path, BOM, Qutebrowser/Luakit & lossless restore)');
} finally {
    GLib.spawn_command_line_sync(`rm -rf "${tmpRoot}"`);
}
