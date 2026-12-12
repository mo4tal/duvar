import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {BROWSER_CATALOG, BROWSER_GROUPS} from '../lib/browserCatalog.js';
import {defaultBrowserEnv, detectBrowsers} from '../lib/browserSync.js';

function readDisabledSet(settings) {
    const raw = settings.get_string('palette-browsers-disabled');
    if (!raw)
        return new Set();
    try {
        const parsed = JSON.parse(raw);
        return new Set(Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : []);
    } catch (error) {
        console.error('Duvar palette-browsers-disabled parse:', error);
        return new Set();
    }
}

function writeDisabledSet(settings, disabledSet) {
    settings.set_string('palette-browsers-disabled', JSON.stringify([...disabledSet].sort()));
}

function readOwnership(settings) {
    const raw = settings.get_string('palette-ownership');
    if (!raw)
        return null;
    try {
        return JSON.parse(raw);
    } catch (error) {
        console.error('Duvar palette-ownership parse:', error);
        return null;
    }
}

function formatStatusText(browser, t) {
    if (!browser.detected)
        return t('colors.browsers_not_installed');
    if (browser.liveGtk)
        return t('colors.browsers_status_live');
    if (browser.pendingLock || browser.locked)
        return t('colors.browsers_status_pending');
    return t('colors.browsers_status_synced');
}

function formatSummarySubtitle(browsers, t) {
    const detected = browsers.filter(b => b.detected);
    if (detected.length === 0)
        return t('colors.browsers_none_detected', {total: browsers.length});
    const head = detected.slice(0, 3).map(b => b.name).join(', ');
    const names = detected.length > 3 ? `${head} +${detected.length - 3}` : head;
    return t('colors.browsers_desc', {
        count: detected.length,
        total: browsers.length,
        names,
    });
}

function openBrowserCatalogDialog(window, settings, t) {
    const dialog = new Adw.Dialog({
        title: t('colors.browsers_dialog_title', {total: BROWSER_CATALOG.length}),
        content_width: 560,
        content_height: 640,
    });
    const header = new Adw.HeaderBar();
    const search = new Gtk.SearchEntry({
        placeholder_text: t('colors.browsers_search_placeholder'),
        hexpand: true,
    });
    const searchBar = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        margin_start: 16,
        margin_end: 16,
        margin_top: 8,
        margin_bottom: 4,
    });
    searchBar.append(search);

    const prefPage = new Adw.PreferencesPage();
    const toolbarView = new Adw.ToolbarView();
    toolbarView.add_top_bar(header);
    toolbarView.add_top_bar(searchBar);
    toolbarView.set_content(prefPage);
    dialog.set_child(toolbarView);

    const browsers = detectBrowsers(defaultBrowserEnv(), readOwnership(settings));
    const byId = new Map(browsers.map(b => [b.id, b]));
    const rows = [];
    const groups = [];
    let syncing = false;

    const refreshDialogRows = () => {
        syncing = true;
        try {
            const disabled = readDisabledSet(settings);
            const updated = detectBrowsers(defaultBrowserEnv(), readOwnership(settings));
            const updatedMap = new Map(updated.map(b => [b.id, b]));
            for (const entry of rows) {
                const info = updatedMap.get(entry.browser.id) ?? entry.browser;
                entry.row.active = !disabled.has(info.id);
                entry.row.subtitle = GLib.markup_escape_text(
                    `${info.engine.toUpperCase()} · ${formatStatusText(info, t)}`, -1
                );
                entry.badge.visible = info.detected;
            }
        } finally {
            syncing = false;
        }
    };

    const disabledInit = readDisabledSet(settings);
    for (const grp of BROWSER_GROUPS) {
        const members = BROWSER_CATALOG.filter(b => b.group === grp.id);
        if (members.length === 0)
            continue;
        const prefGroup = new Adw.PreferencesGroup({title: t(grp.titleKey)});
        const groupRows = [];
        for (const item of members) {
            const info = byId.get(item.id) ?? {...item, detected: false, locked: false, liveGtk: false, pendingLock: false};
            const row = new Adw.SwitchRow({
                title: GLib.markup_escape_text(info.name, -1),
                subtitle: GLib.markup_escape_text(
                    `${info.engine.toUpperCase()} · ${formatStatusText(info, t)}`, -1
                ),
                active: !disabledInit.has(info.id),
            });
            const badge = new Gtk.Label({
                label: t('colors.browsers_detected_badge'),
                valign: Gtk.Align.CENTER,
                visible: info.detected,
                css_classes: ['caption', 'accent'],
            });
            row.add_suffix(badge);
            row.connect('notify::active', () => {
                if (syncing)
                    return;
                const next = readDisabledSet(settings);
                if (row.active)
                    next.delete(info.id);
                else
                    next.add(info.id);
                writeDisabledSet(settings, next);
            });
            prefGroup.add(row);
            const record = {browser: info, row, badge};
            rows.push(record);
            groupRows.push(record);
        }
        prefPage.add(prefGroup);
        groups.push({group: prefGroup, items: groupRows});
    }

    search.connect('search-changed', () => {
        const q = search.text.trim().toLowerCase();
        for (const grp of groups) {
            let anyVisible = false;
            for (const entry of grp.items) {
                const hay = `${entry.browser.name} ${entry.browser.engine} ${entry.browser.id}`.toLowerCase();
                const show = !q || hay.includes(q);
                entry.row.visible = show;
                if (show)
                    anyVisible = true;
            }
            grp.group.visible = anyVisible;
        }
    });

    const subs = [
        [settings, settings.connect('changed::palette-browsers-disabled', refreshDialogRows)],
        [settings, settings.connect('changed::palette-ownership', refreshDialogRows)],
    ];
    dialog.connect('closed', () => {
        for (const [src, id] of subs)
            src.disconnect(id);
    });
    dialog.present(window);
}

export function buildBrowserSyncRow(window, settings, t, watch) {
    let browsers = detectBrowsers(defaultBrowserEnv(), readOwnership(settings));
    const expander = new Adw.ExpanderRow({
        title: GLib.markup_escape_text(t('colors.browsers_title'), -1),
        subtitle: GLib.markup_escape_text(formatSummarySubtitle(browsers, t), -1),
    });
    const masterSwitch = new Gtk.Switch({valign: Gtk.Align.CENTER});
    expander.add_suffix(masterSwitch);
    settings.bind('palette-browsers', masterSwitch, 'active', Gio.SettingsBindFlags.DEFAULT);

    let syncing = false;
    const detectedRows = new Map();
    const disabled = readDisabledSet(settings);

    for (const browser of browsers.filter(b => b.detected)) {
        const row = new Adw.SwitchRow({
            title: GLib.markup_escape_text(browser.name, -1),
            subtitle: GLib.markup_escape_text(
                `${browser.engine.toUpperCase()} · ${formatStatusText(browser, t)}`, -1
            ),
            active: !disabled.has(browser.id),
        });
        row.connect('notify::active', () => {
            if (syncing)
                return;
            const next = readDisabledSet(settings);
            if (row.active)
                next.delete(browser.id);
            else
                next.add(browser.id);
            writeDisabledSet(settings, next);
        });
        expander.add_row(row);
        detectedRows.set(browser.id, row);
    }

    const catalogRow = new Adw.ActionRow({
        title: GLib.markup_escape_text(t('colors.browsers_catalog_title', {total: BROWSER_CATALOG.length}), -1),
        subtitle: GLib.markup_escape_text(t('colors.browsers_catalog_desc'), -1),
        activatable: true,
    });
    catalogRow.add_suffix(new Gtk.Image({
        icon_name: 'go-next-symbolic',
        css_classes: ['dim-label'],
    }));
    catalogRow.connect('activated', () => openBrowserCatalogDialog(window, settings, t));
    expander.add_row(catalogRow);

    const refreshRows = () => {
        syncing = true;
        try {
            browsers = detectBrowsers(defaultBrowserEnv(), readOwnership(settings));
            expander.subtitle = GLib.markup_escape_text(formatSummarySubtitle(browsers, t), -1);
            const curDisabled = readDisabledSet(settings);
            for (const browser of browsers) {
                const row = detectedRows.get(browser.id);
                if (!row)
                    continue;
                row.active = !curDisabled.has(browser.id);
                row.subtitle = GLib.markup_escape_text(
                    `${browser.engine.toUpperCase()} · ${formatStatusText(browser, t)}`, -1
                );
            }
        } finally {
            syncing = false;
        }
    };

    watch(settings, 'palette-browsers-disabled', refreshRows);
    watch(settings, 'palette-ownership', refreshRows);
    return expander;
}
