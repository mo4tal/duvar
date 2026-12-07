import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {APP_VERSION, openAboutDialog, openSourcesDialog} from './dialogs.js';
import {enabledSources, sourceLabel, summarizeSourceNames} from './model.js';
import {
    cacheStatsAsync, canUndoWallpaper, clearSensitiveCacheAsync,
    clearThumbnailCacheAsync, defaultDownloadDir, exportDiagnosticsAsync, trimCacheAsync,
    undoWallpaper,
} from './store.js';
import {formatBytes} from './styles.js';

export function createSettingsSection(ctx) {
    const {window, settings, i18n, t, config, engine, memory, state} = ctx;
    const settingsPage = new Adw.PreferencesPage({
        name: 'settings',
        title: t('tabs.settings'),
        icon_name: 'emblem-system-symbolic',
    });

    // Collections
    const colGroup = new Adw.PreferencesGroup({title: t('settings.group_collections')});
    const sourcesRow = new Adw.ActionRow({
        title: t('settings.sources_row'),
        activatable: true,
    });
    sourcesRow.add_prefix(new Gtk.Image({icon_name: 'network-server-symbolic'}));
    const manageHint = new Gtk.Label({
        label: t('common.manage_sources'),
        valign: Gtk.Align.CENTER,
        css_classes: ['dim-label', 'caption'],
    });
    sourcesRow.connect('activated', () => openSourcesDialog(window, state));
    sourcesRow.add_suffix(manageHint);
    sourcesRow.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
    colGroup.add(sourcesRow);
    settingsPage.add(colGroup);

    // Files & Wallpaper
    const filesGroup = new Adw.PreferencesGroup({title: t('settings.group_files')});
    const addFolderRow = (titleKey, field, fallbackPath, prefixIcon) => {
        const row = new Adw.ActionRow({
            title: t(titleKey),
            subtitle: GLib.markup_escape_text(config[field] || fallbackPath || t('settings.not_set'), -1),
        });
        row.add_prefix(new Gtk.Image({icon_name: prefixIcon}));
        const pickBtn = new Gtk.Button({
            icon_name: 'folder-open-symbolic',
            tooltip_text: t('settings.pick_folder'),
            valign: Gtk.Align.CENTER,
        });
        pickBtn.connect('clicked', () => {
            const fd = new Gtk.FileDialog({title: t(titleKey)});
            fd.select_folder(window, null, (_d, res) => {
                try {
                    const folder = fd.select_folder_finish(res);
                    const p = folder?.get_path();
                    if (p) {
                        config[field] = p;
                        row.subtitle = GLib.markup_escape_text(p, -1);
                        engine.invalidateLocalIndex();
                        ctx.syncDirectoryWatchers();
                        state.onConfigChanged(field === 'local_directory');
                    }
                } catch (error) {
                    if (!error.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                        state.toast(String(error?.message || error));
                }
            });
        });
        row.add_suffix(pickBtn);
        filesGroup.add(row);
        return row;
    };
    addFolderRow('settings.download_dir', 'download_directory', defaultDownloadDir(), 'folder-download-symbolic');
    addFolderRow('settings.local_dir', 'local_directory', '', 'folder-pictures-symbolic');

    const cropOnApplyRow = new Adw.SwitchRow({
        title: t('settings.crop_on_apply_title'),
        subtitle: t('settings.crop_on_apply_desc'),
        active: config.behavior?.crop_on_apply !== false,
    });
    cropOnApplyRow.add_prefix(new Gtk.Image({icon_name: 'duvar-crop-symbolic'}));
    cropOnApplyRow.connect('notify::active', () => {
        config.behavior.crop_on_apply = cropOnApplyRow.active;
        state.onConfigChanged(false);
    });
    filesGroup.add(cropOnApplyRow);

    const undoRow = new Adw.ActionRow({
        title: t('settings.undo_last'),
        subtitle: t('settings.undo_last_desc'),
    });
    undoRow.add_prefix(new Gtk.Image({icon_name: 'edit-undo-symbolic'}));
    const undoBtn = new Gtk.Button({
        label: t('common.undo'),
        valign: Gtk.Align.CENTER,
        sensitive: canUndoWallpaper(),
    });
    state.refreshUndoState = () => { undoBtn.sensitive = canUndoWallpaper(); };
    undoBtn.connect('clicked', () => {
        if (undoWallpaper()) {
            state.refreshUndoState();
            state.toast(t('lightbox.toast_both_set'));
        }
    });
    undoRow.add_suffix(undoBtn);
    filesGroup.add(undoRow);
    settingsPage.add(filesGroup);

    // Appearance & Privacy
    const appGroup = new Adw.PreferencesGroup({title: t('settings.group_appearance')});
    if (settings.settings_schema?.has_key('ui-language')) {
        const languages = [
            ['tr', `Türkçe (${t('settings.lang_default')})`],
            ['en', 'English'],
            ['es', 'Español'],
            ['de', 'Deutsch'],
            ['fr', 'Français'],
            ['pt', 'Português'],
            ['ru', 'Русский'],
            ['ja', '日本語'],
            ['zh', '中文'],
            ['ar', 'العربية'],
        ];
        const langRow = new Adw.ComboRow({
            title: t('settings.language_title'),
            subtitle: t('settings.language_desc'),
            model: Gtk.StringList.new(languages.map(([, l]) => l)),
            selected: Math.max(0, languages.findIndex(([c]) => c === i18n.lang())),
        });
        langRow.add_prefix(new Gtk.Image({icon_name: 'preferences-desktop-locale-symbolic'}));
        langRow.connect('notify::selected', () => {
            const picked = languages[langRow.selected];
            if (!picked || settings.get_string('ui-language') === picked[0]) return;
            settings.set_string('ui-language', picked[0]);
            state.toast(t('settings.language_changed_toast'));
        });
        appGroup.add(langRow);
    }

    const checkerRow = new Adw.SwitchRow({
        title: t('settings.checkerboard_title'),
        active: Boolean(config.behavior.checkerboard),
    });
    checkerRow.add_prefix(new Gtk.Image({icon_name: 'view-app-grid-symbolic'}));
    checkerRow.connect('notify::active', () => {
        config.behavior.checkerboard = checkerRow.active;
        state.onConfigChanged(false);
    });
    appGroup.add(checkerRow);

    const histRow = new Adw.SwitchRow({
        title: t('settings.history_title'),
        subtitle: t('settings.history_desc'),
        active: Boolean(config.behavior.history_enabled),
    });
    histRow.add_prefix(new Gtk.Image({icon_name: 'document-open-recent-symbolic'}));
    histRow.connect('notify::active', () => {
        config.behavior.history_enabled = histRow.active;
        if (!histRow.active) config.behavior.search_history = [];
        ctx.rebuildHistoryMenu();
        state.onConfigChanged(false);
    });
    appGroup.add(histRow);
    settingsPage.add(appGroup);

    // Cache & Maintenance (async stats + configurable cache MiB limit + proper Save dialog)
    const cacheGroup = new Adw.PreferencesGroup({
        title: t('settings.group_cache'),
        description: t('settings.cache_desc'),
    });
    const cacheLimitRow = new Adw.SpinRow({
        title: t('settings.cache_limit_title'),
        subtitle: t('settings.cache_limit_desc'),
        adjustment: new Gtk.Adjustment({
            lower: 64,
            upper: 5120,
            step_increment: 64,
            page_increment: 256,
            value: Math.max(64, Math.min(5120, config.cache_mib || 256)),
        }),
    });
    cacheLimitRow.add_prefix(new Gtk.Image({icon_name: 'drive-harddisk-symbolic'}));
    cacheLimitRow.connect('notify::value', () => {
        const val = Math.round(cacheLimitRow.value);
        if (val === config.cache_mib) return;
        config.cache_mib = val;
        engine.setCacheLimit(val);
        ctx.scheduleSave();
        trimCacheAsync(val, true).then(refreshCacheStatsAsync).catch(() => {});
    });
    cacheGroup.add(cacheLimitRow);

    const memoryLimitRow = new Adw.SpinRow({
        title: t('settings.memory_limit_title'),
        subtitle: t('settings.memory_limit_desc'),
        adjustment: new Gtk.Adjustment({
            lower: 64,
            upper: 5120,
            step_increment: 128,
            page_increment: 512,
            value: Math.max(64, Math.min(5120, config.memory_mib || 1024)),
        }),
    });
    memoryLimitRow.add_prefix(new Gtk.Image({icon_name: 'document-open-recent-symbolic'}));
    memoryLimitRow.connect('notify::value', () => {
        const val = Math.round(memoryLimitRow.value);
        if (val === config.memory_mib) return;
        config.memory_mib = val;
        memory.setOptions(val, config.remember_sensitive);
        ctx.scheduleSave();
        refreshCacheStatsAsync();
    });
    cacheGroup.add(memoryLimitRow);

    const cacheExp = new Adw.ExpanderRow({
        title: t('settings.cache_manage'),
        subtitle: '…',
    });
    cacheExp.add_prefix(new Gtk.Image({icon_name: 'preferences-other-symbolic'}));
    const refreshCacheStatsAsync = () => {
        if (ctx.destroyed) return;
        const ms = memory.stats();
        const memText = t('settings.memory_stats', {
            count: String(ms.count),
            size: formatBytes(ms.bytes),
            limit: String(ms.limitMib),
        });
        cacheStatsAsync().then(st => {
            if (!ctx.destroyed)
                cacheExp.subtitle = `${formatBytes(st.bytes)} · ${st.thumbnails}/${st.originals} · ${memText}`;
        }).catch(() => {});
    };

    const clearThumbsRow = new Adw.ButtonRow({
        title: t('settings.clear_thumbs'),
        start_icon_name: 'edit-clear-all-symbolic',
    });
    clearThumbsRow.connect('activated', () => {
        engine.clearLru();
        clearThumbnailCacheAsync().then(() => {
            refreshCacheStatsAsync();
            state.toast(t('common.done'));
        }).catch(() => {});
    });
    const clearMemoryRow = new Adw.ButtonRow({
        title: t('settings.clear_memory'),
        start_icon_name: 'document-open-recent-symbolic',
    });
    clearMemoryRow.connect('activated', () => {
        memory.clearAll();
        refreshCacheStatsAsync();
        ctx.renderExploreGrid(false);
        state.toast(t('common.done'));
    });
    const clearSensRow = new Adw.ButtonRow({
        title: t('settings.clear_sensitive'),
        start_icon_name: 'security-low-symbolic',
    });
    clearSensRow.connect('activated', () => {
        memory.clearSensitive();
        clearSensitiveCacheAsync().then(() => {
            refreshCacheStatsAsync();
            state.toast(t('common.done'));
        }).catch(() => {});
    });
    const exportDiagRow = new Adw.ActionRow({
        title: t('settings.export_diag'),
        subtitle: t('settings.export_diag_desc'),
        activatable: true,
    });
    exportDiagRow.add_prefix(new Gtk.Image({icon_name: 'document-save-symbolic'}));
    exportDiagRow.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
    exportDiagRow.connect('activated', () => {
        const fd = new Gtk.FileDialog({
            title: t('settings.export_diag'),
            initial_name: `duvar-diagnostics-${Date.now()}.json`,
        });
        const dlDir = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) || GLib.get_user_cache_dir();
        try { fd.set_initial_folder(Gio.File.new_for_path(dlDir)); } catch (error) {
            if (!error.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                state.toast(String(error?.message || error));
        }
        fd.save(window, null, (_d, res) => {
            try {
                const file = fd.save_finish(res);
                const dest = file?.get_path();
                if (!dest) return;
                exportDiagnosticsAsync(dest)
                    .then(() => state.toast(dest))
                    .catch(e => state.toast(e.message));
            } catch (error) {
                if (!error.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                    state.toast(String(error?.message || error));
            }
        });
    });
    const shortcutsRow = new Adw.ActionRow({
        title: t('settings.shortcuts_title'),
        subtitle: GLib.markup_escape_text(t('settings.shortcuts_desc'), -1),
    });
    shortcutsRow.add_prefix(new Gtk.Image({icon_name: 'input-keyboard-symbolic'}));
    for (const r of [clearThumbsRow, clearMemoryRow, clearSensRow, exportDiagRow, shortcutsRow]) cacheExp.add_row(r);
    cacheGroup.add(cacheExp);
    settingsPage.add(cacheGroup);

    // About Duvar
    const aboutGroup = new Adw.PreferencesGroup();
    const aboutRow = new Adw.ActionRow({
        title: t('about.row_title'),
        subtitle: t('about.row_subtitle', {version: APP_VERSION}),
        activatable: true,
    });
    aboutRow.add_prefix(new Gtk.Image({icon_name: 'io.github.mo4tal.Duvar', pixel_size: 32}));
    aboutRow.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
    aboutRow.connect('activated', () => openAboutDialog(window, state));
    aboutGroup.add(aboutRow);
    settingsPage.add(aboutGroup);

    // Refresh cache stats & undo availability lazily when Settings page becomes visible
    window.connect('notify::visible-page', () => {
        if (window.get_visible_page() === settingsPage) {
            refreshCacheStatsAsync();
            state.refreshUndoState();
        }
    });

    ctx.syncSettingsSummaries = () => {
        const activeNames = enabledSources(config).map(s => sourceLabel(s, t));
        sourcesRow.subtitle = GLib.markup_escape_text(
            activeNames.length
                ? `${activeNames.length} ${t('common.active').toLowerCase()}: ${summarizeSourceNames(activeNames, 4)}`
                : t('explore.no_sources'),
            -1
        );
    };
    return {settingsPage, refreshCacheStatsAsync, sourcesRow};
}
