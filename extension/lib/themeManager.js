import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import {AdwaitaSync} from './adwaitaSync.js';
import {restoreAppTargets, syncAppTargets} from './appSync.js';
import {BrowserSync} from './browserSync.js';
import {GtkSync} from './gtkSync.js';
import {PanelInks} from './panelInks.js';
import {blurAccentCss, shellCss} from './paletteCss.js';
import {nativeAccent, normalizePanelOptions, validColors} from './paletteMath.js';
import {WallpaperWatcher} from './wallpaperWatcher.js';

const USER_THEME = 'user-theme@gnome-shell-extensions.gcampax.github.com';
const USER_THEME_SCHEMA = 'org.gnome.shell.extensions.user-theme';
const REPAIR_DEBOUNCE_MS = 250;
const REPAIR_WINDOW_US = 10_000_000;
const REPAIR_MAX_ATTEMPTS = 5;

export class ThemeManager {
    constructor(settings, extPath) {
        this._settings = settings;
        this._extPath = extPath;
        this._iface = null;
        this._bg = null;
        this._signals = [];
        this._themeWatch = null;
        this._themePath = null;
        this._themeMonitors = [];
        this._monitoredKey = null;

        this._selfWrite = 0;
        this._writingFiles = 0;
        this._directSlot = 'a';
        this._directShell = null;
        this._blurAccent = null;
        this._liveThemesReady = false;
        this._pair = null;
        this._appliedPair = null;
        this._shellCssCache = null;
        this._blurCssCache = null;

        this._idle = 0;
        this._idleUrgent = false;
        this._accentTimer = 0;
        this._pendingAccent = null;
        this._repairTimer = 0;
        this._repairAttempts = 0;
        this._repairWindowStart = 0;
        this._repairExhausted = false;

        this._activeOptical = null;
        this._activeDark = false;

        const writeFile = (path, content, mode = 0o644) => this._writeFile(path, content, mode);
        this._gtkSync = new GtkSync(this._themesDir());
        this._adwaitaSync = new AdwaitaSync(writeFile);
        this._browserSync = new BrowserSync(() => {
            if (this._settings)
                this._schedule(false);
        });
        this._panelInks = new PanelInks(() => ({
            enabled: Boolean(this._settings?.get_boolean('palette-enabled')),
            panelStyle: this._panelOptions().panelStyle,
            capsuleMerge: Boolean(this._settings?.get_boolean('palette-panel-capsule-merge')),
            optical: this._activeOptical,
            dark: this._activeDark,
        }));
        this._watcher = null;
    }

    enable() {
        const s = this._settings;
        const iface = this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const bg = this._bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._watcher = new WallpaperWatcher(s, bg, this._extPath, () => this._update());
        this._panelInks.enable();

        this._systemMenu = Main.panel.statusArea.quickSettings;
        if (this._systemMenu)
            this._systemMenu.add_style_class_name('duvar-system-menu');

        const context = St.ThemeContext.get_for_stage(global.stage);
        const st = St.Settings.get();

        const resetRepair = () => {
            this._repairAttempts = 0;
            this._repairWindowStart = 0;
            this._repairExhausted = false;
        };
        const schedule = (urgent = false) => {
            resetRepair();
            this._schedule(urgent);
        };
        const onSchemeChanged = () => {
            resetRepair();
            this._syncDesktopSchemeKeysNow();
            this._schedule(true);
        };
        const externalSchedule = () => {
            if (!this._selfWrite)
                this._schedule(false);
        };

        this._signals = [
            [s, s.connect('changed::palette-enabled', () => schedule(false))],
            [s, s.connect('changed::palette-follow', () => schedule(false))],
            [s, s.connect('changed::palette-gtk', () => schedule(false))],
            [s, s.connect('changed::palette-adwaita', () => schedule(false))],
            [s, s.connect('changed::palette-antigravity', () => schedule(false))],
            [s, s.connect('changed::palette-ghostty', () => schedule(false))],
            [s, s.connect('changed::palette-browsers', () => schedule(false))],
            [s, s.connect('changed::palette-browsers-disabled', () => schedule(false))],
            [s, s.connect('changed::palette-panel-style', () => schedule(false))],
            [s, s.connect('changed::palette-panel-capsule-strength', () => schedule(false))],
            [s, s.connect('changed::palette-panel-capsule-merge', () => this._panelInks.sync())],
            [s, s.connect('changed::palette-colors', () => schedule(false))],
            [bg, bg.connect('changed::picture-uri', () => this._watcher.schedule())],
            [bg, bg.connect('changed::picture-uri-dark', () => this._watcher.schedule())],
            [bg, bg.connect('changed::primary-color', () => this._watcher.schedule())],
            [iface, iface.connect('changed::accent-color', externalSchedule)],
            [iface, iface.connect('changed::gtk-theme', externalSchedule)],
            [iface, iface.connect('changed::color-scheme', onSchemeChanged)],
            [st, st.connect('notify::color-scheme', () => schedule(true))],
            [st, st.connect('notify::high-contrast', () => schedule(true))],
            [context, context.connect('changed', () => {
                if ((this._blurAccent && !this._hasBlurAccent()) ||
                    (this._directShell && !this._hasDirectShell()))
                    schedule(true);
            })],
            [Main.extensionManager, Main.extensionManager.connect('extension-state-changed', (_m, ext) => {
                if (ext.uuid === USER_THEME)
                    schedule(false);
            })],
        ];

        iface.get_string('color-scheme');
        this._update();
    }

    disable() {
        this._clearAccentTimer();
        this._clearRepairTimer();
        this._watcher.destroy();
        this._watcher = null;
        this._panelInks.destroy();

        for (const [obj, id] of this._signals)
            obj.disconnect(id);
        this._signals = [];

        if (this._systemMenu) {
            this._systemMenu.remove_style_class_name('duvar-system-menu');
            this._systemMenu = null;
        }
        if (this._themeWatch) {
            this._themeWatch[0].disconnect(this._themeWatch[1]);
            this._themeWatch = null;
        }
        this._themePath = null;

        if (this._idle) {
            GLib.Source.remove(this._idle);
            this._idle = 0;
        }
        this._idleUrgent = false;

        this._restore(true);
        this._browserSync.destroy();
        this._browserSync = null;
        this._gtkSync.resetState();
        this._adwaitaSync.resetState();
        this._blurCssCache = null;
        this._shellCssCache = null;
        this._liveThemesReady = false;
        this._directSlot = 'a';
        this._pair = null;
        this._appliedPair = null;
        this._settings = null;
        this._iface = null;
        this._bg = null;
    }

    _themesDir() {
        return GLib.build_filenamev([GLib.get_user_data_dir(), 'themes']);
    }

    _panelOptions() {
        return normalizePanelOptions({
            panelStyle: this._settings.get_string('palette-panel-style'),
            capsuleStrength: this._settings.get_string('palette-panel-capsule-strength'),
        });
    }

    _writeFile(path, content, mode = 0o644) {
        this._writingFiles++;
        try {
            return GLib.file_set_contents_full(path, content, GLib.FileSetContentsFlags.NONE, mode);
        } finally {
            this._writingFiles--;
        }
    }

    _setString(settings, key, value) {
        if (settings.get_string(key) === value)
            return;
        this._selfWrite++;
        try {
            settings.set_string(key, value);
        } finally {
            this._selfWrite--;
        }
    }

    _themeSettings() {
        const ext = Main.extensionManager.lookup(USER_THEME);
        const parent = Gio.SettingsSchemaSource.get_default();
        const dir = ext?.dir?.get_child('schemas');
        const source = dir?.get_child('gschemas.compiled').query_exists(null)
            ? Gio.SettingsSchemaSource.new_from_directory(dir.get_path(), parent, false)
            : parent;
        const schema = source.lookup(USER_THEME_SCHEMA, true);
        return schema ? new Gio.Settings({settings_schema: schema}) : null;
    }

    _ownership() {
        const raw = this._settings.get_string('palette-ownership');
        if (!raw)
            return null;
        try {
            const record = JSON.parse(raw);
            return ['theme', 'accent', 'appliedTheme', 'appliedAccent']
                .every(k => typeof record?.[k] === 'string')
                ? record
                : null;
        } catch (error) {
            console.error('Duvar palette-ownership parse:', error);
            return null;
        }
    }

    _hasLiveThemes(themesDir) {
        for (const mode of ['light', 'dark']) {
            const dir = `${themesDir}/Duvar-Live-${mode}/gnome-shell`;
            if (!GLib.file_test(`${dir}/gnome-shell.css`, GLib.FileTest.IS_REGULAR) ||
                !GLib.file_test(`${dir}/duvar-blur-accent.css`, GLib.FileTest.IS_REGULAR))
                return false;
        }
        return true;
    }

    _clearRepairTimer() {
        if (this._repairTimer) {
            GLib.Source.remove(this._repairTimer);
            this._repairTimer = 0;
        }
    }

    _clearThemeMonitors() {
        this._clearRepairTimer();
        for (const [monitor, id] of this._themeMonitors) {
            monitor.disconnect(id);
            monitor.cancel();
        }
        this._themeMonitors = [];
        this._monitoredKey = null;
    }

    _scheduleRepair() {
        if (this._writingFiles || !this._settings?.get_boolean('palette-enabled') || this._repairExhausted)
            return;
        this._liveThemesReady = false;
        this._gtkSync.invalidate();
        this._adwaitaSync.invalidate();

        if (this._repairTimer) {
            GLib.Source.remove(this._repairTimer);
            this._repairTimer = 0;
        }
        this._repairTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REPAIR_DEBOUNCE_MS, () => {
            this._repairTimer = 0;
            if (!this._settings?.get_boolean('palette-enabled'))
                return GLib.SOURCE_REMOVE;
            const now = GLib.get_monotonic_time();
            if (!this._repairWindowStart || now - this._repairWindowStart > REPAIR_WINDOW_US) {
                this._repairWindowStart = now;
                this._repairAttempts = 0;
            }
            if (this._repairAttempts >= REPAIR_MAX_ATTEMPTS) {
                this._repairExhausted = true;
                this._setString(this._settings, 'palette-status', 'status:repair_stopped');
                return GLib.SOURCE_REMOVE;
            }
            this._repairAttempts++;
            this._update();
            return GLib.SOURCE_REMOVE;
        });
    }

    _syncThemeMonitors(force = false) {
        if (!this._settings?.get_boolean('palette-enabled')) {
            this._clearThemeMonitors();
            return;
        }
        const themesDir = this._themesDir();
        const gtk4Dir = GLib.build_filenamev([GLib.get_user_config_dir(), 'gtk-4.0']);
        const watchAdwaita = this._settings.get_boolean('palette-adwaita');
        const gtkSlot = this._gtkSync.slot;
        const specs = [
            {
                path: themesDir,
                match: (file, name) => file.get_path() === themesDir ||
                    name === 'duvar-blur-accent.css' ||
                    /^duvar-shell-direct-[ab]-(light|dark)\.css$/.test(name) ||
                    /^Duvar-Live-(light|dark)$/.test(name) ||
                    (this._settings?.get_boolean('palette-gtk') &&
                        (!gtkSlot
                            ? /^Duvar-GTK-[ab]-(light|dark)$/.test(name)
                            : name.startsWith(`Duvar-GTK-${gtkSlot}-`))),
            },
            ...['light', 'dark'].map(mode => {
                const dir = `${themesDir}/Duvar-Live-${mode}/gnome-shell`;
                return {
                    path: dir,
                    match: (file, name) => file.get_path() === dir ||
                        name === 'gnome-shell.css' || name === 'duvar-blur-accent.css',
                };
            }),
            ...(watchAdwaita ? [{
                path: gtk4Dir,
                match: (file, name) => file.get_path() === gtk4Dir ||
                    name === 'duvar-palette.css' || name === 'gtk.css',
            }] : []),
        ];
        const key = specs.map(s => s.path).join('|');
        if (!force && this._monitoredKey === key && this._themeMonitors.length === specs.length)
            return;
        this._clearThemeMonitors();
        for (const spec of specs) {
            if (!GLib.file_test(spec.path, GLib.FileTest.IS_DIR))
                continue;
            try {
                const monitor = Gio.File.new_for_path(spec.path)
                    .monitor_directory(Gio.FileMonitorFlags.NONE, null);
                const id = monitor.connect('changed', (_m, file, _other, eventType) => {
                    if (eventType !== Gio.FileMonitorEvent.DELETED &&
                        eventType !== Gio.FileMonitorEvent.MOVED_OUT)
                        return;
                    const name = file?.get_basename();
                    if (file && name && spec.match(file, name))
                        this._scheduleRepair();
                });
                this._themeMonitors.push([monitor, id]);
            } catch (error) {
                console.error(`Duvar theme monitor (${spec.path}):`, error);
            }
        }
        this._monitoredKey = this._themeMonitors.length === specs.length ? key : null;
    }

    _syncDesktopSchemeKeysNow() {
        if (!this._settings?.get_boolean('palette-enabled') || St.Settings.get().high_contrast)
            return;
        const record = this._ownership();
        if (!record)
            return;
        this._gtkSync.syncSchemeNow(
            this._iface,
            this._settings,
            record,
            (s, k, v) => this._setString(s, k, v)
        );
    }

    _clearAccentTimer() {
        if (this._accentTimer) {
            GLib.Source.remove(this._accentTimer);
            this._accentTimer = 0;
        }
        this._pendingAccent = null;
    }

    _hasBlurAccent() {
        return this._blurAccent && St.ThemeContext.get_for_stage(global.stage).get_theme()
            .get_custom_stylesheets().some(file => file.equal(this._blurAccent));
    }

    _clearBlurAccent() {
        if (!this._blurAccent)
            return;
        const file = this._blurAccent;
        this._blurAccent = null;
        St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(file);
    }

    _hasDirectShell() {
        return this._directShell && St.ThemeContext.get_for_stage(global.stage).get_theme()
            .get_custom_stylesheets().some(file => file.equal(this._directShell));
    }

    _clearDirectShell() {
        if (!this._directShell)
            return;
        const file = this._directShell;
        this._directShell = null;
        St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(file);
    }

    _disabledBrowsers() {
        const raw = this._settings.get_string('palette-browsers-disabled');
        if (!raw)
            return [];
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : [];
        } catch (error) {
            console.error('Duvar palette-browsers-disabled parse:', error);
            return [];
        }
    }

    _restore(disabling = false) {
        this._clearThemeMonitors();
        this._clearAccentTimer();
        this._panelInks.clear();
        this._clearBlurAccent();
        this._clearDirectShell();
        this._liveThemesReady = false;
        this._gtkSync.invalidate();
        this._adwaitaSync.invalidate();
        this._adwaitaSync.sync(null);

        const record = this._ownership();
        if (!record)
            return;

        const writeFile = (p, c, m) => this._writeFile(p, c, m);
        restoreAppTargets(record, writeFile);
        const browserRes = this._browserSync.restore(record, writeFile);
        if (disabling)
            this._browserSync.clearMonitors();
        const theme = this._themeSettings();
        if (theme && record.appliedTheme && theme.get_string('name') === record.appliedTheme)
            this._setString(theme, 'name', record.theme);
        if (record.appliedAccent && this._iface.get_string('accent-color') === record.appliedAccent)
            this._setString(this._iface, 'accent-color', record.accent);
        this._gtkSync.restore(this._iface, record, (s, k, v) => this._setString(s, k, v));
        if (browserRes.pendingLocks && record.browsersPrev) {
            const carried = {
                theme: '',
                accent: '',
                appliedTheme: '',
                appliedAccent: '',
                browsersPrev: record.browsersPrev,
                browsersApplied: record.browsersApplied,
                browsersState: record.browsersState,
            };
            this._setString(this._settings, 'palette-ownership', JSON.stringify(carried));
        } else {
            this._setString(this._settings, 'palette-ownership', '');
        }
    }

    _schedule(urgent = false) {
        if (this._idle) {
            if (!urgent || this._idleUrgent)
                return;
            GLib.Source.remove(this._idle);
            this._idle = 0;
        }
        this._idleUrgent = urgent;
        const prio = urgent ? GLib.PRIORITY_HIGH_IDLE : GLib.PRIORITY_DEFAULT_IDLE;
        this._idle = GLib.idle_add(prio, () => {
            this._idle = 0;
            this._idleUrgent = false;
            this._update();
            return GLib.SOURCE_REMOVE;
        });
    }

    _update() {
        try {
            const s = this._settings;
            const theme = this._themeSettings();
            const themePath = Main.extensionManager.lookup(USER_THEME)?.path;
            if (themePath !== this._themePath || (theme && !this._themeWatch)) {
                if (this._themeWatch)
                    this._themeWatch[0].disconnect(this._themeWatch[1]);
                this._themeWatch = theme ? [theme, theme.connect('changed::name', () => {
                    if (!this._selfWrite)
                        this._schedule();
                })] : null;
                theme?.get_string('name');
                this._themePath = themePath;
            }
            let status;
            if (!s.get_boolean('palette-enabled')) {
                this._restore();
                status = 'status:off';
            } else {
                status = this._apply(theme);
            }
            this._setString(s, 'palette-status', status);
            this._watcher.sync();
        } catch (error) {
            console.error('Duvar palette:', error);
            this._setString(this._settings, 'palette-status', 'status:apply_failed');
        }
    }

    _apply(theme) {
        const s = this._settings;
        const userThemeActive = Boolean(
            theme && Main.extensionManager.lookup(USER_THEME)?.state === ExtensionState.ACTIVE
        );
        if (St.Settings.get().high_contrast) {
            this._restore();
            return 'status:high_contrast';
        }
        let pair = null;
        const rawColors = s.get_string('palette-colors');
        if (rawColors) {
            try {
                pair = JSON.parse(rawColors);
            } catch (error) {
                console.error('Duvar palette-colors parse:', error);
            }
        }
        if (!validColors(pair?.light) || !validColors(pair?.dark))
            return 'status:prepare_first';

        const iface = this._iface;
        const currentTheme = userThemeActive ? theme.get_string('name') : '';
        const currentAccent = iface.get_string('accent-color');
        const currentGtk = iface.get_string('gtk-theme');
        const useGtk = s.get_boolean('palette-gtk') && iface.is_writable('gtk-theme');
        const canWriteAccent = iface.is_writable('accent-color');
        let record = this._ownership();

        if (record && (
            (userThemeActive && record.appliedTheme && record.appliedTheme !== currentTheme) ||
            (record.appliedAccent && record.appliedAccent !== currentAccent) ||
            (record.appliedGtk && record.appliedGtk !== currentGtk)
        )) {
            this._restore();
            s.set_boolean('palette-enabled', false);
            return 'status:external_change';
        }
        if (userThemeActive && !theme.is_writable('name'))
            return 'status:readonly';

        if (!record || (!record.appliedTheme && !record.appliedAccent && !record.appliedGtk)) {
            record = {
                ...(record ?? {}),
                theme: currentTheme,
                accent: currentAccent,
            };
        }
        const panelOpts = this._panelOptions();
        const rendered = JSON.stringify([pair.light, pair.dark, panelOpts]);
        const themesDir = this._themesDir();
        const themesMissing = !this._liveThemesReady && !this._hasLiveThemes(themesDir);

        if (this._pair !== rendered || themesMissing) {
            const blurCache = {};
            const shellCache = {};
            const nextDirectSlot = this._directSlot === 'a' ? 'b' : 'a';
            for (const [mode, tokens] of Object.entries({light: pair.light, dark: pair.dark})) {
                const dir = `${themesDir}/Duvar-Live-${mode}/gnome-shell`;
                if (GLib.mkdir_with_parents(dir, 0o755) !== 0)
                    throw new Error(`Cannot create ${dir}`);
                const dark = mode === 'dark';
                const shell = shellCss(tokens, dark, panelOpts);
                const blur = blurAccentCss(tokens, dark, panelOpts);
                shellCache[mode] = shell;
                blurCache[mode] = blur;
                this._writeFile(`${dir}/gnome-shell.css`, shell);
                this._writeFile(`${dir}/duvar-blur-accent.css`, blur);
                if (!userThemeActive)
                    this._writeFile(`${themesDir}/duvar-shell-direct-${nextDirectSlot}-${mode}.css`, `${shell}\n${blur}`);
            }
            this._shellCssCache = shellCache;
            this._blurCssCache = blurCache;
            if (!userThemeActive)
                this._directSlot = nextDirectSlot;
            this._pair = rendered;
        }
        this._liveThemesReady = true;

        if (/rewaita/i.test(`${currentTheme} ${currentGtk}`)) {
            this._restore();
            return 'status:rewaita';
        }

        const mode = iface.get_string('color-scheme') === 'prefer-dark' ? 'dark' : 'light';
        const name = userThemeActive ? `Duvar-Live-${mode}` : '';
        const accent = canWriteAccent ? nativeAccent(pair[mode].accent) : '';
        const activeCss = JSON.stringify([mode, userThemeActive, pair[mode], panelOpts]);
        const blurPath = `${themesDir}/duvar-blur-accent.css`;
        const blurMissing = userThemeActive &&
            (!this._blurAccent || !GLib.file_test(blurPath, GLib.FileTest.IS_REGULAR));
        const reload = (userThemeActive ? currentTheme !== name : !this._hasDirectShell()) ||
            this._appliedPair !== activeCss || themesMissing || blurMissing;

        let targetGtk = null;
        if (useGtk) {
            this._gtkSync.prepare(pair, currentGtk, (p, c, m) => this._writeFile(p, c, m));
            record.gtk ??= currentGtk;
            targetGtk = `Duvar-GTK-${this._gtkSync.slot}-${mode}`;
        } else if (record.appliedGtk && iface.is_writable('gtk-theme')) {
            this._gtkSync.restore(iface, record, (st, k, v) => this._setString(st, k, v));
            delete record.gtk;
            delete record.appliedGtk;
        }

        if (this._accentTimer && this._pendingAccent !== accent)
            this._clearAccentTimer();
        if (targetGtk)
            record.appliedGtk = targetGtk;
        const deferAccent = canWriteAccent && (reload || Boolean(this._accentTimer)) && currentAccent !== accent;
        const appliedAccent = canWriteAccent ? (deferAccent ? currentAccent : accent) : '';
        this._setString(s, 'palette-ownership', JSON.stringify({...record, appliedTheme: name, appliedAccent}));

        if (targetGtk && currentGtk !== targetGtk)
            this._setString(iface, 'gtk-theme', targetGtk);
        if (canWriteAccent && currentAccent !== accent && !deferAccent)
            this._setString(iface, 'accent-color', accent);

        if (userThemeActive) {
            this._clearDirectShell();
            if (reload || !this._blurAccent) {
                const blur = this._blurCssCache?.[mode] ?? blurAccentCss(pair[mode], mode === 'dark', panelOpts);
                this._writeFile(blurPath, blur);
            }
            if (currentTheme !== name)
                this._setString(theme, 'name', name);
            else if (reload)
                Main.loadTheme();
            if (!this._hasBlurAccent()) {
                this._clearBlurAccent();
                const file = Gio.File.new_for_path(blurPath);
                St.ThemeContext.get_for_stage(global.stage).get_theme().load_stylesheet(file);
                this._blurAccent = file;
            }
        } else {
            this._clearBlurAccent();
            const directPath = `${themesDir}/duvar-shell-direct-${this._directSlot}-${mode}.css`;
            if (reload || !this._hasDirectShell()) {
                if (!GLib.file_test(directPath, GLib.FileTest.IS_REGULAR)) {
                    const shell = this._shellCssCache?.[mode] ?? shellCss(pair[mode], mode === 'dark', panelOpts);
                    const blur = this._blurCssCache?.[mode] ?? blurAccentCss(pair[mode], mode === 'dark', panelOpts);
                    this._writeFile(directPath, `${shell}\n${blur}`);
                }
                const stTheme = St.ThemeContext.get_for_stage(global.stage).get_theme();
                const nextFile = Gio.File.new_for_path(directPath);
                const prevFile = this._directShell;
                if (!prevFile || !prevFile.equal(nextFile) || !this._hasDirectShell()) {
                    stTheme.load_stylesheet(nextFile);
                    if (prevFile && !prevFile.equal(nextFile))
                        stTheme.unload_stylesheet(prevFile);
                    this._directShell = nextFile;
                }
            }
        }

        this._appliedPair = activeCss;
        this._activeOptical = pair[mode].optical ?? null;
        this._activeDark = mode === 'dark';
        this._panelInks.sync();

        if (deferAccent && !this._accentTimer) {
            this._pendingAccent = accent;
            this._accentTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
                this._accentTimer = 0;
                const target = this._pendingAccent;
                this._pendingAccent = null;
                if (!target || !this._settings?.get_boolean('palette-enabled') || !this._iface?.is_writable('accent-color'))
                    return GLib.SOURCE_REMOVE;
                const latest = this._ownership();
                if (!latest || this._iface.get_string('accent-color') !== latest.appliedAccent)
                    return GLib.SOURCE_REMOVE;
                this._setString(this._settings, 'palette-ownership', JSON.stringify({...latest, appliedAccent: target}));
                this._setString(this._iface, 'accent-color', target);
                return GLib.SOURCE_REMOVE;
            });
        }

        const ownershipNow = this._ownership() ?? {...record, appliedTheme: name, appliedAccent};
        const writeFile = (p, c, m) => this._writeFile(p, c, m);
        const appSnapshot = JSON.stringify(ownershipNow);
        syncAppTargets(s, pair, ownershipNow, writeFile);
        this._browserSync.sync(pair, {
            enabled: s.get_boolean('palette-browsers'),
            disabledIds: this._disabledBrowsers(),
            useGtk,
            activeDark: mode === 'dark',
        }, ownershipNow, writeFile);
        if (JSON.stringify(ownershipNow) !== appSnapshot)
            this._setString(s, 'palette-ownership', JSON.stringify(ownershipNow));

        if (s.get_boolean('palette-adwaita')) {
            const gtk4Missing = !GLib.file_test(
                GLib.build_filenamev([GLib.get_user_config_dir(), 'gtk-4.0', 'duvar-palette.css']),
                GLib.FileTest.IS_REGULAR
            );
            const synced = this._adwaitaSync.sync(pair);
            this._syncThemeMonitors(themesMissing || gtk4Missing);
            if (!synced)
                return 'status:adw_preserved';
            return useGtk ? 'status:active_shell_adw_gtk' : 'status:active_shell_adw';
        }
        this._adwaitaSync.sync(null);
        this._syncThemeMonitors(themesMissing);
        return useGtk ? 'status:active_shell_gtk' : 'status:active_shell';
    }
}
