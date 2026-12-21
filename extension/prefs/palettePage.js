import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {detectInstalledApps} from '../lib/appSync.js';
import {buildBrowserSyncRow} from './browserRows.js';
import {
    CAPSULE_STRENGTHS, PANEL_STYLES, capsuleAlphas, colors, layers,
    normalizePanelOptions, paletteRevision, profiles, validAnalysis,
    validColors, validHues, wallpaperPair,
} from '../lib/paletteMath.js';
import {createI18n} from './i18n.js';

function previewCard(modeClass, heading, t) {
    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 10,
        hexpand: true,
        css_classes: ['duvar-preview-card', modeClass],
    });
    const topStrip = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 6,
        css_classes: ['duvar-preview-topbar'],
    });
    const dotPill = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 4,
        valign: Gtk.Align.CENTER,
        css_classes: ['duvar-preview-bar-item'],
    });
    dotPill.append(new Gtk.Box({css_classes: ['duvar-preview-ws-pill']}));
    dotPill.append(new Gtk.Box({css_classes: ['duvar-preview-ws-dot']}));
    const clockPill = new Gtk.Label({
        label: '16:35',
        hexpand: true,
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
        css_classes: ['duvar-preview-bar-item', 'duvar-preview-bar-clock'],
    });
    const rightCluster = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 0,
        valign: Gtk.Align.CENTER,
        css_classes: ['duvar-preview-bar-cluster'],
    });
    const statusPill = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 4,
        valign: Gtk.Align.CENTER,
        css_classes: ['duvar-preview-bar-item', 'duvar-preview-bar-status'],
    });
    statusPill.append(new Gtk.Box({css_classes: ['duvar-preview-tray-dot']}));
    const trayPill = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 4,
        valign: Gtk.Align.CENTER,
        css_classes: ['duvar-preview-bar-item', 'duvar-preview-bar-tray'],
    });
    trayPill.append(new Gtk.Box({css_classes: ['duvar-preview-tray-dot']}));
    trayPill.append(new Gtk.Box({css_classes: ['duvar-preview-tray-dot']}));
    rightCluster.append(statusPill);
    rightCluster.append(trayPill);

    topStrip.append(dotPill);
    topStrip.append(clockPill);
    topStrip.append(rightCluster);

    const head = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8});
    head.append(new Gtk.Label({
        label: heading,
        xalign: 0,
        hexpand: true,
        css_classes: ['duvar-preview-title'],
    }));
    head.append(new Gtk.Label({
        label: t('common.active'),
        valign: Gtk.Align.CENTER,
        css_classes: ['duvar-preview-pill', 'duvar-preview-accent'],
    }));
    const inner = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 2,
        css_classes: ['duvar-preview-inner'],
    });
    inner.append(new Gtk.Label({
        label: t('colors.card_label'),
        xalign: 0,
        css_classes: ['duvar-preview-text'],
    }));
    inner.append(new Gtk.Label({
        label: t('colors.card_secondary'),
        xalign: 0,
        css_classes: ['duvar-preview-secondary'],
    }));
    const chips = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6, homogeneous: true});
    const chipSpecs = [
        [t('colors.chip_passive'), 'passive'],
        [t('colors.chip_selected'), 'selected'],
        [t('colors.chip_focus'), 'focus'],
    ];
    for (const [label, role] of chipSpecs) {
        chips.append(new Gtk.Label({
            label,
            xalign: 0.5,
            hexpand: true,
            css_classes: ['duvar-preview-chip', `duvar-preview-${role}`],
        }));
    }
    card.append(topStrip);
    card.append(head);
    card.append(inner);
    card.append(chips);
    return card;
}

function rgbaHex(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${Number(alpha.toFixed(2))})`;
}

function previewCss(pair, panelOpts) {
    const {panelStyle, capsuleStrength, capsuleMerge} = normalizePanelOptions(panelOpts);
    const mergedPills = capsuleMerge && panelStyle === 'capsule';
    const base = `
.duvar-preview-card { border-radius: 14px; padding: 12px; border: 1px solid transparent; }
.duvar-preview-topbar { border-radius: 9px; padding: 3px 6px; min-height: 24px; }
.duvar-preview-bar-item { border-radius: 999px; padding: 3px 8px; font-size: 0.78em; font-weight: 700; }
.duvar-preview-bar-status { margin-right: ${mergedPills ? '0' : '4px'}; border-radius: ${mergedPills ? '999px 0 0 999px' : '999px'}; }
.duvar-preview-bar-tray { margin-left: 0; border-radius: ${mergedPills ? '0 999px 999px 0' : '999px'}; }
.duvar-preview-ws-pill { min-width: 14px; min-height: 5px; border-radius: 999px; }
.duvar-preview-ws-dot, .duvar-preview-tray-dot { min-width: 5px; min-height: 5px; border-radius: 999px; opacity: 0.75; }
.duvar-preview-title { font-weight: 700; }
.duvar-preview-pill { border-radius: 999px; padding: 2px 10px; font-weight: 600; font-size: 0.85em; }
.duvar-preview-inner { border-radius: 9px; padding: 8px 10px; border: 1px solid transparent; }
.duvar-preview-text { font-weight: 600; }
.duvar-preview-secondary { font-size: 0.88em; }
.duvar-preview-chip { border-radius: 7px; padding: 4px 6px; font-size: 0.84em; border: 1px solid transparent; }
`;
    return base + pair.map((tokens, j) => {
        const dark = j === 1;
        const cls = dark ? '.duvar-preview-dark' : '.duvar-preview-light';
        const {surface, text} = tokens;
        const {card, secondary, control, controlEdge, border, frame, selected, focus, accentBg, accentFg} =
            layers(tokens, dark);
        const {lightGlass, darkGlass, lightAlpha, darkAlpha} = capsuleAlphas(tokens, dark, capsuleStrength);
        const barBg = dark
            ? 'linear-gradient(90deg, #1b2230 0%, #5b697c 50%, #e4e9f2 100%)'
            : 'linear-gradient(90deg, #16181f 0%, #647182 50%, #eef2f7 100%)';
        const scrimOverlay = dark
            ? `linear-gradient(180deg, rgba(16,18,24,0.62) 0%, rgba(16,18,24,0.12) 100%), ${barBg}`
            : `linear-gradient(180deg, rgba(242,244,248,0.68) 0%, rgba(242,244,248,0.14) 100%), ${barBg}`;
        const usePill = panelStyle === 'capsule';
        const useSmart = panelStyle === 'smart';
        const pillBg = dark ? rgbaHex(darkGlass, darkAlpha) : rgbaHex(lightGlass, lightAlpha);
        const pillInk = dark ? '#f5f5f5' : '#191919';
        const barCss = panelStyle === 'scrim' ? scrimOverlay : barBg;
        const itemBg = usePill ? pillBg : 'transparent';
        const itemInk = usePill ? pillInk : (panelStyle === 'scrim' ? (dark ? '#f5f5f5' : '#191919') : '#f5f5f5');
        const smartClockRule = useSmart
            ? `${cls} .duvar-preview-bar-clock { background-color: ${pillBg}; color: ${pillInk}; }\n` +
              `${cls} .duvar-preview-bar-status .duvar-preview-tray-dot, ` +
              `${cls} .duvar-preview-bar-tray .duvar-preview-tray-dot { background-color: #191919; }\n`
            : '';
        return `${cls} { background-color: ${surface}; color: ${text}; border-color: ${frame}; }\n` +
            `${cls} .duvar-preview-topbar { background-image: ${barCss}; }\n` +
            `${cls} .duvar-preview-bar-item { background-color: ${itemBg}; color: ${itemInk}; }\n` +
            `${cls} .duvar-preview-ws-pill, ${cls} .duvar-preview-ws-dot, ` +
            `${cls} .duvar-preview-tray-dot { background-color: ${itemInk}; }\n` +
            smartClockRule +
            `${cls} .duvar-preview-title, ${cls} .duvar-preview-text { color: ${text}; }\n` +
            `${cls} .duvar-preview-accent { background-color: ${accentBg}; color: ${accentFg}; }\n` +
            `${cls} .duvar-preview-inner { background-color: ${card}; border-color: ${border}; }\n` +
            `${cls} .duvar-preview-secondary { color: ${secondary}; }\n` +
            `${cls} .duvar-preview-passive { background-color: ${control}; color: ${text}; ` +
            `border-color: ${controlEdge}; }\n` +
            `${cls} .duvar-preview-selected { background-color: ${selected}; color: ${text}; ` +
            `border-color: ${border}; }\n` +
            `${cls} .duvar-preview-focus { background-color: ${control}; color: ${text}; ` +
            `box-shadow: inset 0 0 0 2px ${focus}; }\n`;
    }).join('');
}

function localFileExists(uri) {
    if (!uri)
        return false;
    if (uri.startsWith('color:'))
        return true;
    if (!uri.startsWith('file://'))
        return false;
    try {
        return Gio.File.new_for_uri(uri).query_exists(null);
    } catch {
        return false;
    }
}

export function addPalettePage(window, settings, path, addWallpaperAction = null) {
    const i18n = createI18n(path, settings);
    const t = i18n.t;
    const bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const cancellable = new Gio.Cancellable();

    const page = new Adw.PreferencesPage({
        name: 'colors',
        title: t('tabs.colors'),
        icon_name: 'applications-graphics-symbolic',
    });
    const subscriptions = [];
    const watch = (source, key, callback) =>
        subscriptions.push([source, source.connect(`changed::${key}`, callback)]);

    const currentPanelOptions = () => normalizePanelOptions({
        panelStyle: settings.get_string('palette-panel-style'),
        capsuleStrength: settings.get_string('palette-panel-capsule-strength'),
        capsuleMerge: settings.get_boolean('palette-panel-capsule-merge'),
    });

    const group = new Adw.PreferencesGroup({
        title: t('colors.group_theme_title'),
        description: t('colors.group_theme_desc'),
    });
    const active = new Adw.SwitchRow({
        title: t('colors.enable_title'),
        subtitle: t('colors.enable_desc'),
    });
    settings.bind('palette-enabled', active, 'active', Gio.SettingsBindFlags.DEFAULT);
    const status = new Adw.ActionRow({title: t('colors.status_title')});
    const statusIcon = new Gtk.Image({icon_name: 'object-select-symbolic', css_classes: ['dim-label']});
    status.add_prefix(statusIcon);
    const updateStatus = () => {
        const txt = settings.get_string('palette-status');
        const enabled = settings.get_boolean('palette-enabled');
        statusIcon.icon_name = enabled ? 'object-select-symbolic' : 'dialog-information-symbolic';
        const label = txt && txt.startsWith('status:')
            ? t(`status.${txt.slice(7)}`)
            : txt || (enabled ? t('common.active') : t('common.off'));
        status.subtitle = GLib.markup_escape_text(label, -1);
    };
    updateStatus();
    watch(settings, 'palette-status', updateStatus);
    watch(settings, 'palette-enabled', updateStatus);
    group.add(active);
    group.add(status);
    page.add(group);

    const preview = new Adw.PreferencesGroup({title: t('colors.preview_title'), visible: false});
    const swatches = new Gtk.Box({spacing: 12, homogeneous: true});
    swatches.append(previewCard('duvar-preview-light', t('colors.light_preview'), t));
    swatches.append(previewCard('duvar-preview-dark', t('colors.dark_preview'), t));
    preview.add(swatches);
    page.add(preview);

    const panelGroup = new Adw.PreferencesGroup({
        title: t('colors.panel_group_title'),
        description: t('colors.panel_group_desc'),
    });
    const panelStyleRow = new Adw.ComboRow({
        title: t('colors.panel_style_title'),
        model: Gtk.StringList.new(PANEL_STYLES.map(([id]) => t(`colors.style_${id}`))),
        subtitle_lines: 2,
    });
    const capsuleStrengthRow = new Adw.ComboRow({
        title: t('colors.capsule_strength_title'),
        model: Gtk.StringList.new(CAPSULE_STRENGTHS.map(([id]) => t(`colors.strength_${id}`))),
        subtitle_lines: 2,
    });
    const capsuleMergeRow = new Adw.SwitchRow({
        title: t('colors.capsule_merge_title'),
        subtitle: t('colors.capsule_merge_desc'),
    });
    settings.bind('palette-panel-capsule-merge', capsuleMergeRow, 'active', Gio.SettingsBindFlags.DEFAULT);
    panelGroup.add(panelStyleRow);
    panelGroup.add(capsuleStrengthRow);
    panelGroup.add(capsuleMergeRow);
    page.add(panelGroup);

    const draft = new Adw.PreferencesGroup({
        title: t('colors.character_group_title'),
        description: t('colors.analyzing'),
    });
    const model = Gtk.StringList.new(profiles.map((_, idx) => t(`colors.profile_${idx}_name`)));
    const pick = new Adw.ComboRow({title: t('colors.palette_row'), model, subtitle_lines: 2});
    const apply = new Adw.ButtonRow({
        title: t('colors.save_palette'),
        start_icon_name: 'document-save-symbolic',
        sensitive: false,
        css_classes: ['suggested-action'],
    });
    const prepare = new Adw.ButtonRow({
        title: t('colors.prepare_palettes'),
        start_icon_name: 'view-refresh-symbolic',
    });
    for (const row of [pick, apply, prepare])
        draft.add(row);
    page.add(draft);

    const backgrounds = new Adw.PreferencesGroup({
        title: t('colors.wallpapers_group'),
        description: addWallpaperAction ? t('colors.wallpapers_desc_gallery') : t('colors.wallpapers_desc_store'),
    });
    const mode = () => (desktop.get_string('color-scheme') === 'prefer-dark' ? 'dark' : 'light');
    for (const [targetMode, key, title, icon] of [
        ['light', 'picture-uri', t('colors.light_theme'), 'weather-clear-symbolic'],
        ['dark', 'picture-uri-dark', t('colors.dark_theme'), 'weather-clear-night-symbolic'],
    ]) {
        const row = new Adw.ActionRow({title, subtitle_lines: 1});
        row.add_prefix(new Gtk.Image({icon_name: icon}));
        const badge = new Gtk.Label({
            label: t('common.active'),
            valign: Gtk.Align.CENTER,
            css_classes: ['caption', 'accent'],
        });
        row.add_suffix(badge);
        const update = () => {
            const uri = bg.get_string(key);
            row.subtitle = GLib.markup_escape_text(
                uri ? Gio.File.new_for_uri(uri).get_basename() ?? t('colors.no_image') : t('colors.no_image'),
                -1
            );
            badge.visible = mode() === targetMode;
        };
        update();
        watch(bg, key, update);
        watch(desktop, 'color-scheme', update);
        backgrounds.add(row);
        if (addWallpaperAction)
            addWallpaperAction(backgrounds, window, settings, targetMode, title, cancellable, t);
    }
    if (addWallpaperAction)
        addWallpaperAction(backgrounds, window, settings, 'both', t('colors.both_themes'), cancellable, t);
    page.add(backgrounds);

    const follow = new Adw.SwitchRow({
        title: t('colors.follow_title'),
        subtitle: t('colors.follow_desc'),
    });
    settings.bind('palette-follow', follow, 'active', Gio.SettingsBindFlags.DEFAULT);

    const gtkTheme = new Adw.SwitchRow({
        title: t('colors.gtk_title'),
        subtitle: t('colors.gtk_desc'),
    });
    settings.bind('palette-gtk', gtkTheme, 'active', Gio.SettingsBindFlags.DEFAULT);

    const adwaita = new Adw.SwitchRow({
        title: t('colors.adwaita_title'),
        subtitle: t('colors.adwaita_desc'),
    });
    settings.bind('palette-adwaita', adwaita, 'active', Gio.SettingsBindFlags.DEFAULT);

    const detected = detectInstalledApps();
    const antigravity = new Adw.SwitchRow({
        title: t('colors.antigravity_title'),
        subtitle: detected.antigravity
            ? t('colors.antigravity_desc')
            : `${t('colors.antigravity_desc')} (${t('colors.app_not_detected')})`,
    });
    settings.bind('palette-antigravity', antigravity, 'active', Gio.SettingsBindFlags.DEFAULT);

    const ghostty = new Adw.SwitchRow({
        title: t('colors.ghostty_title'),
        subtitle: detected.ghostty
            ? t('colors.ghostty_desc')
            : `${t('colors.ghostty_desc')} (${t('colors.app_not_detected')})`,
    });
    settings.bind('palette-ghostty', ghostty, 'active', Gio.SettingsBindFlags.DEFAULT);

    const browsers = buildBrowserSyncRow(window, settings, t, watch);

    const options = new Adw.PreferencesGroup({
        title: t('colors.layers_group_title'),
        description: t('colors.layers_group_desc'),
    });
    for (const row of [follow, gtkTheme, adwaita, antigravity, ghostty, browsers])
        options.add(row);
    page.add(options);

    if (!addWallpaperAction) {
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
        const langModel = Gtk.StringList.new(languages.map(([, label]) => label));
        const currentLang = settings.get_string('ui-language');
        const currentIdx = Math.max(0, languages.findIndex(([code]) => code === currentLang));
        const langRow = new Adw.ComboRow({
            title: t('settings.language_title'),
            subtitle: t('settings.language_desc'),
            model: langModel,
            selected: currentIdx,
        });
        langRow.add_prefix(new Gtk.Image({icon_name: 'preferences-desktop-locale-symbolic'}));
        langRow.connect('notify::selected', () => {
            const picked = languages[langRow.selected];
            if (!picked || settings.get_string('ui-language') === picked[0])
                return;
            settings.set_string('ui-language', picked[0]);
            window.add_toast(new Adw.Toast({title: t('settings.language_changed_toast')}));
        });
        const langGroup = new Adw.PreferencesGroup();
        langGroup.add(langRow);
        page.add(langGroup);
    }

    const provider = new Gtk.CssProvider();
    const display = window.get_display() ?? Gdk.Display.get_default();
    if (display)
        Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    let analysis, snapshot, proc, saved, timeout = 0, autoTried = '';
    let syncingPanelUi = false;
    const current = () => wallpaperPair(
        bg.get_string('picture-uri'),
        bg.get_string('picture-uri-dark'),
        bg.get_string('primary-color')
    );
    const samePair = pair => Array.isArray(pair) && pair.length === 2 &&
        current().every((uri, i) => uri === pair[i]);
    const readSaved = () => {
        const raw = settings.get_string('palette-colors');
        if (!raw)
            return null;
        try {
            return JSON.parse(raw);
        } catch (error) {
            console.error('Duvar palette-colors parse:', error);
            return null;
        }
    };

    const syncPanelControls = () => {
        syncingPanelUi = true;
        try {
            const {panelStyle, capsuleStrength} = currentPanelOptions();
            const styleIdx = Math.max(0, PANEL_STYLES.findIndex(([id]) => id === panelStyle));
            const strengthIdx = Math.max(0, CAPSULE_STRENGTHS.findIndex(([id]) => id === capsuleStrength));
            if (panelStyleRow.selected !== styleIdx)
                panelStyleRow.selected = styleIdx;
            panelStyleRow.subtitle = t(`colors.style_${PANEL_STYLES[styleIdx]?.[0] ?? 'capsule'}_desc`);
            if (capsuleStrengthRow.selected !== strengthIdx)
                capsuleStrengthRow.selected = strengthIdx;
            capsuleStrengthRow.subtitle = t(
                `colors.strength_${CAPSULE_STRENGTHS[strengthIdx]?.[0] ?? 'balanced'}_desc`
            );
            capsuleStrengthRow.sensitive = panelStyle === 'capsule' || panelStyle === 'smart';
            capsuleMergeRow.sensitive = panelStyle === 'capsule' || panelStyle === 'smart';
        } finally {
            syncingPanelUi = false;
        }
    };

    const showPreview = () => {
        const i = pick.selected;
        const pair = analysis && i < profiles.length
            ? [colors(analysis[0], i, false), colors(analysis[1], i, true)]
            : [saved?.light, saved?.dark];
        preview.title = analysis ? t('colors.preview_title') : t('colors.last_saved');
        pick.subtitle = i < profiles.length ? t(`colors.profile_${i}_desc`) : '';
        pick.sensitive = Boolean(analysis);
        apply.sensitive = Boolean(
            analysis && i < profiles.length &&
            (!samePair(saved?.wallpapers) || saved.revision !== paletteRevision || i !== saved.profile ||
            !validColors(saved.light) || !validColors(saved.dark))
        );
        preview.visible = Boolean(!proc && pair.every(validColors));
        if (!preview.visible)
            return;
        provider.load_from_string(previewCss(pair, currentPanelOptions()));
    };

    const startAnalyze = () => {
        if (proc)
            return;
        analysis = null;
        showPreview();
        apply.sensitive = false;
        snapshot = current();
        const uris = snapshot;
        try {
            proc = Gio.Subprocess.new(
                ['gjs', '-m', `${path}/lib/wallpaperWorker.js`, ...uris],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
        } catch {
            draft.description = t('colors.err_worker_start');
            return;
        }
        prepare.sensitive = false;
        showPreview();
        draft.description = t('colors.analyzing');

        if (timeout) {
            GLib.Source.remove(timeout);
            timeout = 0;
        }
        timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 12, () => {
            timeout = 0;
            proc?.force_exit();
            return GLib.SOURCE_REMOVE;
        });

        proc.communicate_utf8_async(null, cancellable, (child, res) => {
            if (timeout) {
                GLib.Source.remove(timeout);
                timeout = 0;
            }
            proc = null;
            if (cancellable.is_cancelled())
                return;
            prepare.sensitive = true;
            if (!samePair(uris)) {
                sync();
                return;
            }
            try {
                const [, out] = child.communicate_utf8_finish(res);
                if (!child.get_successful())
                    throw new Error('Worker exited with non-zero status');
                const parsed = JSON.parse(out);
                if (!validAnalysis(parsed) && !validHues(parsed))
                    throw new Error('Invalid analysis payload');
                analysis = parsed;
                sync();
            } catch (error) {
                console.error('Duvar prefs worker:', error);
                draft.description = t('colors.err_analyze_failed');
                showPreview();
            }
        });
    };

    const maybeAutoAnalyze = () => {
        if (cancellable.is_cancelled() || proc || analysis)
            return;
        const uris = current();
        const key = uris.join('\0');
        if (!uris.every(localFileExists) || autoTried === key)
            return;
        autoTried = key;
        startAnalyze();
    };

    const sync = () => {
        saved = readSaved();
        if (!analysis && Number.isInteger(saved?.profile) && saved.profile >= 0 && saved.profile < profiles.length)
            pick.selected = saved.profile;
        if (analysis && !samePair(snapshot))
            analysis = null;
        if (!proc && !analysis && saved?.revision === paletteRevision && samePair(saved.wallpapers) &&
            (validAnalysis(saved.analysis) || validHues(saved.hues))) {
            analysis = validAnalysis(saved.analysis) ? saved.analysis : saved.hues;
            snapshot = saved.wallpapers;
        }
        draft.description = proc
            ? t('colors.analyzing')
            : analysis ? t('colors.compare_prompt') : t('colors.prepare_prompt');
        syncPanelControls();
        showPreview();
        if (window.get_mapped())
            maybeAutoAnalyze();
    };

    sync();
    watch(bg, 'picture-uri', sync);
    watch(bg, 'picture-uri-dark', sync);
    watch(bg, 'primary-color', sync);
    watch(settings, 'palette-colors', sync);
    watch(settings, 'palette-panel-style', () => {
        syncPanelControls();
        showPreview();
    });
    watch(settings, 'palette-panel-capsule-strength', () => {
        syncPanelControls();
        showPreview();
    });
    watch(settings, 'palette-panel-capsule-merge', () => {
        syncPanelControls();
        showPreview();
    });

    panelStyleRow.connect('notify::selected', () => {
        if (syncingPanelUi)
            return;
        const entry = PANEL_STYLES[panelStyleRow.selected];
        if (!entry)
            return;
        settings.set_string('palette-panel-style', entry[0]);
        syncPanelControls();
        showPreview();
    });
    capsuleStrengthRow.connect('notify::selected', () => {
        if (syncingPanelUi)
            return;
        const entry = CAPSULE_STRENGTHS[capsuleStrengthRow.selected];
        if (!entry)
            return;
        settings.set_string('palette-panel-capsule-strength', entry[0]);
        syncPanelControls();
        showPreview();
    });

    pick.connect('notify::selected', showPreview);
    prepare.connect('activated', () => {
        autoTried = '';
        startAnalyze();
    });
    window.connect('map', maybeAutoAnalyze);
    apply.connect('activated', () => {
        if (!analysis || current().some((uri, i) => uri !== snapshot[i])) {
            apply.sensitive = false;
            draft.description = t('colors.err_wallpaper_changed');
            return;
        }
        if (pick.selected >= profiles.length)
            return;
        const hues = analysis.map(item => (item && typeof item === 'object' ? item.hue : item));
        const next = {
            light: colors(analysis[0], pick.selected, false),
            dark: colors(analysis[1], pick.selected, true),
            profile: pick.selected,
            hues,
            ...(validAnalysis(analysis) ? {analysis} : {}),
            wallpapers: snapshot,
            revision: paletteRevision,
        };
        if (!settings.set_string('palette-colors', JSON.stringify(next))) {
            window.add_toast(new Adw.Toast({title: t('colors.err_save_readonly')}));
            return;
        }
        sync();
        window.add_toast(new Adw.Toast({
            title: active.active ? t('colors.toast_saved') : t('colors.toast_saved_enable'),
        }));
    });

    window.add(page);
    window.connect('destroy', () => {
        cancellable.cancel();
        if (timeout) {
            GLib.Source.remove(timeout);
            timeout = 0;
        }
        if (proc) {
            proc.force_exit();
            proc = null;
        }
        for (const [source, id] of subscriptions)
            source.disconnect(id);
        if (display)
            Gtk.StyleContext.remove_provider_for_display(display, provider);
    });
}
