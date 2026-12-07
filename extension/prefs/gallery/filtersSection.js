import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {openTopicsDialog} from './dialogs.js';
import {defaultPolicy} from './model.js';

export function createFiltersSection(ctx) {
    const {window, t, config, state} = ctx;
    let tagFilterTimer = 0;
    const filtersPage = new Adw.PreferencesPage({
        name: 'filters',
        title: t('tabs.filters'),
        icon_name: 'duvar-filter-symbolic',
    });

    const compatGroup = new Adw.PreferencesGroup({title: t('filters.source_compat')});
    const compatRowsBox = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
    compatGroup.add(compatRowsBox);
    filtersPage.add(compatGroup);

    let syncingFilters = false;
    const permGroup = new Adw.PreferencesGroup({
        title: t('filters.permissions_title'),
        description: t('filters.permissions_desc'),
    });
    const mkPolicySwitch = (titleKey, descKey, field, iconName) => {
        const row = new Adw.SwitchRow({
            title: t(titleKey),
            subtitle: t(descKey),
            active: Boolean(config.policy[field]),
        });
        row.add_prefix(new Gtk.Image({icon_name: iconName}));
        row.connect('notify::active', () => {
            if (syncingFilters) return;
            config.policy[field] = row.active;
            state.onConfigChanged(true);
            ctx.renderDownloads();
        });
        permGroup.add(row);
        return row;
    };
    const sfwRow = mkPolicySwitch('filters.sfw_title', 'filters.sfw_desc', 'safe', 'security-high-symbolic');
    const sketchyRow = mkPolicySwitch('filters.questionable_title', 'filters.questionable_desc', 'sketchy', 'security-medium-symbolic');
    const explicitRow = mkPolicySwitch('filters.explicit_title', 'filters.explicit_desc', 'adult', 'security-low-symbolic');
    const unknownRow = mkPolicySwitch('filters.unknown_title', 'filters.unknown_desc', 'unknown', 'dialog-information-symbolic');
    const remSensRow = new Adw.SwitchRow({
        title: t('filters.remember_sensitive_title'),
        subtitle: t('filters.remember_sensitive_desc'),
        active: Boolean(config.remember_sensitive),
    });
    remSensRow.add_prefix(new Gtk.Image({icon_name: 'dialog-password-symbolic'}));
    remSensRow.connect('notify::active', () => {
        config.remember_sensitive = remSensRow.active;
        state.onConfigChanged(false);
    });
    permGroup.add(remSensRow);
    filtersPage.add(permGroup);

    const specsGroup = new Adw.PreferencesGroup({
        title: t('filters.specs_title'),
        description: t('filters.specs_desc'),
    });
    const resPresets = [
        [0, 0, t('filters.no_limit')],
        [1920, 1080, 'Full HD (1920 × 1080+)'],
        [2560, 1440, 'QHD / 2K (2560 × 1440+)'],
        [3840, 2160, '4K UHD (3840 × 2160+)'],
    ];
    const resRow = new Adw.ComboRow({
        title: t('filters.min_resolution'),
        model: Gtk.StringList.new(resPresets.map(([, , l]) => l)),
        selected: Math.max(0, resPresets.findIndex(([w, h]) => w === config.policy.minimum_width && h === config.policy.minimum_height)),
    });
    resRow.add_prefix(new Gtk.Image({icon_name: 'preferences-desktop-display-symbolic'}));
    resRow.connect('notify::selected', () => {
        if (syncingFilters) return;
        const p = resPresets[resRow.selected];
        if (!p) return;
        config.policy.minimum_width = p[0];
        config.policy.minimum_height = p[1];
        state.onConfigChanged(true);
    });
    specsGroup.add(resRow);

    const orientPresets = [
        ['any', t('filters.all_orientations')],
        ['landscape', t('filters.orient_landscape')],
        ['portrait', t('filters.orient_portrait')],
        ['square', t('filters.orient_square')],
    ];
    const orientRow = new Adw.ComboRow({
        title: t('filters.orientation'),
        model: Gtk.StringList.new(orientPresets.map(([, l]) => l)),
        selected: Math.max(0, orientPresets.findIndex(([k]) => k === config.policy.orientation)),
    });
    orientRow.add_prefix(new Gtk.Image({icon_name: 'orientation-landscape-symbolic'}));
    orientRow.connect('notify::selected', () => {
        if (syncingFilters) return;
        const p = orientPresets[orientRow.selected];
        if (!p) return;
        config.policy.orientation = p[0];
        state.onConfigChanged(true);
    });
    specsGroup.add(orientRow);

    // Compact single-row linked format selector (replaces 3 bulky SwitchRows)
    const fmtRow = new Adw.ActionRow({title: t('filters.formats')});
    fmtRow.add_prefix(new Gtk.Image({icon_name: 'document-properties-symbolic'}));
    const fmtBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, valign: Gtk.Align.CENTER, css_classes: ['linked']});
    const fmtToggles = [];
    for (const fmt of ['jpg', 'png', 'webp']) {
        const tb = new Gtk.ToggleButton({
            label: fmt.toUpperCase(),
            active: config.policy.formats.includes(fmt),
        });
        tb.connect('toggled', () => {
            if (syncingFilters) return;
            const set = new Set(config.policy.formats);
            if (tb.active) set.add(fmt);
            else set.delete(fmt);
            config.policy.formats = [...set].sort();
            state.onConfigChanged(true);
        });
        fmtBox.append(tb);
        fmtToggles.push([fmt, tb]);
    }
    fmtRow.add_suffix(fmtBox);
    specsGroup.add(fmtRow);

    const missingDimsRow = new Adw.SwitchRow({
        title: t('filters.allow_missing_dims_title'),
        subtitle: t('filters.allow_missing_dims_desc'),
        active: Boolean(config.policy.allow_missing_dimensions),
    });
    missingDimsRow.add_prefix(new Gtk.Image({icon_name: 'view-dual-symbolic'}));
    missingDimsRow.connect('notify::active', () => {
        if (syncingFilters) return;
        config.policy.allow_missing_dimensions = missingDimsRow.active;
        state.onConfigChanged(true);
    });
    specsGroup.add(missingDimsRow);
    filtersPage.add(specsGroup);

    const tagsGroup = new Adw.PreferencesGroup({title: t('filters.tag_rules')});
    const topicsSummaryRow = new Adw.ActionRow({
        title: t('common.categories'),
        activatable: true,
    });
    topicsSummaryRow.add_prefix(new Gtk.Image({icon_name: 'view-grid-symbolic'}));
    topicsSummaryRow.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
    topicsSummaryRow.connect('activated', () => openTopicsDialog(window, state));
    tagsGroup.add(topicsSummaryRow);

    const scheduleTagSearch = () => {
        if (tagFilterTimer) {
            GLib.Source.remove(tagFilterTimer);
            tagFilterTimer = 0;
        }
        tagFilterTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 420, () => {
            tagFilterTimer = 0;
            state.onConfigChanged(true);
            return GLib.SOURCE_REMOVE;
        });
    };
    const incEntry = new Adw.EntryRow({title: t('filters.include_tags_label'), text: config.policy.include_tags || ''});
    incEntry.connect('changed', () => {
        if (syncingFilters) return;
        config.policy.include_tags = incEntry.text;
        config.policy.include_enabled = incEntry.text.trim().length > 0;
        scheduleTagSearch();
    });
    const excEntry = new Adw.EntryRow({title: t('filters.exclude_tags_label'), text: config.policy.exclude_tags || ''});
    excEntry.connect('changed', () => {
        if (syncingFilters) return;
        config.policy.exclude_tags = excEntry.text;
        config.policy.exclude_enabled = excEntry.text.trim().length > 0;
        scheduleTagSearch();
    });
    const resetSafeBtn = new Adw.ButtonRow({
        title: t('filters.reset_safe'),
        start_icon_name: 'edit-undo-symbolic',
    });
    resetSafeBtn.connect('activated', () => {
        if (tagFilterTimer) {
            GLib.Source.remove(tagFilterTimer);
            tagFilterTimer = 0;
        }
        config.policy = defaultPolicy();
        syncingFilters = true;
        try {
            sfwRow.active = true;
            sketchyRow.active = false;
            explicitRow.active = false;
            unknownRow.active = false;
            resRow.selected = 0;
            orientRow.selected = 0;
            missingDimsRow.active = false;
            incEntry.text = '';
            excEntry.text = '';
            for (const [, tb] of fmtToggles) tb.active = false;
        } finally {
            syncingFilters = false;
        }
        state.onConfigChanged(true);
        ctx.renderDownloads();
    });
    tagsGroup.add(incEntry);
    tagsGroup.add(excEntry);
    tagsGroup.add(resetSafeBtn);
    filtersPage.add(tagsGroup);

    const cleanupFilters = () => {
        if (tagFilterTimer) {
            GLib.Source.remove(tagFilterTimer);
            tagFilterTimer = 0;
        }
    };
    return {filtersPage, cleanupFilters};
}
