// Modal dialogs: 200-Topic Selector (batched), 13-Source Manager (4 groups + Wallhaven Keyring & TopRange), and About Dialog.
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {allTopics, topicSearchKey} from './catalog.js';
import {
    APP_VERSION, describeSourceShort, sourceLabel, SOURCES,
    WALLHAVEN_TOP_RANGES,
} from './model.js';
import {loadWallhavenKey, saveWallhavenKey} from './store.js';

export {APP_VERSION};

export function openTopicsDialog(parent, state) {
    const {t, config} = state;
    const dialog = new Adw.Dialog({
        title: t('common.categories'),
        content_width: 740,
        content_height: 640,
    });
    const toolbar = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    const stack = new Adw.ViewStack();
    const switcher = new Adw.ViewSwitcher({stack, policy: Adw.ViewSwitcherPolicy.WIDE});
    header.set_title_widget(switcher);
    toolbar.add_top_bar(header);

    let applyTimer = 0;
    let dirty = false;
    const scheduleApply = () => {
        dirty = true;
        if (applyTimer) GLib.Source.remove(applyTimer);
        applyTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 260, () => {
            applyTimer = 0;
            if (dirty) {
                dirty = false;
                state.onConfigChanged(true);
            }
            return GLib.SOURCE_REMOVE;
        });
    };

    const buildPane = sensitive => {
        const topics = allTopics(sensitive);
        const groupPrefix = sensitive ? 'topics.sens_group_' : 'topics.gen_group_';
        const groups = Array.from({length: 10}, (_, i) => t(`${groupPrefix}${i}`));
        const isTurkish = state.i18n.lang() === 'tr';
        const topicLabel = tp => {
            if (isTurkish) return tp.title;
            const raw = tp.aliases?.[0] || tp.title;
            return raw.charAt(0).toUpperCase() + raw.slice(1);
        };
        const field = sensitive ? 'sensitive_topics' : 'general_topics';

        const box = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 10,
            margin_top: 12,
            margin_bottom: 12,
            margin_start: 14,
            margin_end: 14,
        });

        const controls = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8});
        const search = new Gtk.SearchEntry({
            placeholder_text: t('explore.search_placeholder'),
            hexpand: true,
        });
        const groupModel = Gtk.StringList.new([t('topics.all_groups'), ...groups]);
        const groupDrop = new Gtk.DropDown({model: groupModel});
        const onlySel = new Gtk.ToggleButton({label: t('topics.only_selected')});
        controls.append(search);
        controls.append(groupDrop);
        controls.append(onlySel);
        box.append(controls);

        const bulk = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
        const mkBulkBtn = (iconName, label) => {
            const btn = new Gtk.Button({css_classes: ['flat']});
            const row = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
            row.append(new Gtk.Image({icon_name: iconName}));
            row.append(new Gtk.Label({label}));
            btn.set_child(row);
            return btn;
        };
        const btnSelect = mkBulkBtn('edit-select-all-symbolic', t('topics.select_group'));
        const btnClear = mkBulkBtn('edit-clear-all-symbolic', t('topics.clear_group'));
        const btnInvert = mkBulkBtn('view-refresh-symbolic', t('topics.invert_group'));
        const countLabel = new Gtk.Label({hexpand: true, xalign: 1, css_classes: ['dim-label', 'caption']});
        for (const w of [btnSelect, btnClear, btnInvert, countLabel]) bulk.append(w);
        box.append(bulk);

        const scroll = new Gtk.ScrolledWindow({vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER});
        const flow = new Gtk.FlowBox({
            selection_mode: Gtk.SelectionMode.NONE,
            activate_on_single_click: false,
            homogeneous: false,
            column_spacing: 6,
            row_spacing: 6,
            valign: Gtk.Align.START,
            css_classes: ['duvar-clean-flow'],
        });
        scroll.set_child(flow);
        box.append(scroll);

        let batchUpdating = false;
        const buttons = new Map();
        for (const topic of topics) {
            const btn = new Gtk.ToggleButton({
                label: topicLabel(topic),
                active: config.policy[field].includes(topic.id),
                css_classes: ['pill'],
            });
            btn.connect('toggled', () => {
                const list = config.policy[field];
                const idx = list.indexOf(topic.id);
                if (btn.active && idx < 0) list.push(topic.id);
                else if (!btn.active && idx >= 0) list.splice(idx, 1);
                if (!batchUpdating) {
                    updateCount();
                    scheduleApply();
                }
            });
            buttons.set(topic.id, {btn, topic});
            flow.append(btn);
            const fc = btn.get_parent();
            if (fc) fc.focusable = false;
        }

        const visibleTopics = () => {
            const q = topicSearchKey(search.text);
            const gIdx = groupDrop.selected;
            const only = onlySel.active;
            return topics.filter(tp => {
                if (gIdx > 0 && tp.group !== gIdx - 1) return false;
                if (only && !config.policy[field].includes(tp.id)) return false;
                if (!q) return true;
                return topicSearchKey(tp.title).includes(q) ||
                    tp.aliases.some(a => topicSearchKey(a).includes(q));
            });
        };

        const updateCount = () => {
            countLabel.label = `${config.policy[field].length} / ${topics.length}`;
        };

        const applyFilter = () => {
            const vis = new Set(visibleTopics().map(tp => tp.id));
            for (const [id, {btn}] of buttons) {
                const child = btn.get_parent();
                if (child) child.visible = vis.has(id);
            }
            updateCount();
        };

        const runBulk = mutator => {
            batchUpdating = true;
            try {
                for (const tp of visibleTopics()) {
                    const entry = buttons.get(tp.id);
                    if (entry) mutator(entry.btn);
                }
            } finally {
                batchUpdating = false;
            }
            updateCount();
            scheduleApply();
        };

        btnSelect.connect('clicked', () => runBulk(b => { if (!b.active) b.active = true; }));
        btnClear.connect('clicked', () => runBulk(b => { if (b.active) b.active = false; }));
        btnInvert.connect('clicked', () => runBulk(b => { b.active = !b.active; }));

        search.connect('search-changed', applyFilter);
        groupDrop.connect('notify::selected', applyFilter);
        onlySel.connect('toggled', applyFilter);
        applyFilter();
        return box;
    };

    stack.add_titled_with_icon(buildPane(false), 'general', t('topics.general_tab'), 'view-grid-symbolic');
    stack.add_titled_with_icon(buildPane(true), 'sensitive', t('topics.sensitive_tab'), 'security-medium-symbolic');

    dialog.connect('closed', () => {
        if (applyTimer) {
            GLib.Source.remove(applyTimer);
            applyTimer = 0;
        }
        if (dirty) {
            dirty = false;
            state.onConfigChanged(true);
        }
    });

    toolbar.set_content(stack);
    dialog.set_child(toolbar);
    dialog.present(parent);
}

function sourceIconName(src) {
    if (src.group === 'local') return 'folder-pictures-symbolic';
    if (src.group === 'museum') return 'applications-graphics-symbolic';
    if (src.group === 'adult_art') return src.realPhoto ? 'avatar-default-symbolic' : 'applications-graphics-symbolic';
    return 'camera-photo-symbolic';
}

export function openSourcesDialog(parent, state) {
    const {t, config} = state;
    const dialog = new Adw.Dialog({
        title: t('settings.sources_row'),
        content_width: 660,
        content_height: 680,
    });
    const toolbar = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    toolbar.add_top_bar(header);

    // Adw.PreferencesPage already has its own internal ScrolledWindow — NEVER wrap in a second one!
    const page = new Adw.PreferencesPage();

    const groupDefs = [
        ['photo', t('sources.group_photo_title'), t('sources.group_photo_desc')],
        ['adult_art', t('sources.group_adult_title'), t('sources.group_adult_desc')],
        ['museum', t('sources.group_museum_title'), t('sources.group_museum_desc')],
        ['local', t('sources.group_local_title'), t('sources.group_local_desc')],
    ];

    for (const [groupKey, title, description] of groupDefs) {
        const list = SOURCES.filter(s => s.group === groupKey);
        if (list.length === 0) continue;
        const grp = new Adw.PreferencesGroup({title, description});
        for (const src of list) {
            const row = new Adw.SwitchRow({
                title: GLib.markup_escape_text(sourceLabel(src, t), -1),
                subtitle: GLib.markup_escape_text(describeSourceShort(src, t), -1),
                active: Boolean(config[src.key]),
            });
            row.add_prefix(new Gtk.Image({icon_name: sourceIconName(src)}));
            row.connect('notify::active', () => {
                config[src.key] = row.active;
                state.onConfigChanged(true);
            });
            grp.add(row);
        }

        // Inline Local Folder picker right beneath the Local source toggle
        if (groupKey === 'local') {
            const folderRow = new Adw.ActionRow({
                title: t('settings.local_dir'),
                subtitle: GLib.markup_escape_text(config.local_directory || t('settings.not_set'), -1),
            });
            folderRow.add_prefix(new Gtk.Image({icon_name: 'folder-open-symbolic'}));
            const pickBtn = new Gtk.Button({
                label: t('settings.pick_folder'),
                valign: Gtk.Align.CENTER,
            });
            pickBtn.connect('clicked', () => {
                const fd = new Gtk.FileDialog({title: t('settings.local_dir')});
                fd.select_folder(parent, null, (_d, res) => {
                    try {
                        const folder = fd.select_folder_finish(res);
                        const p = folder?.get_path();
                        if (p) {
                            config.local_directory = p;
                            folderRow.subtitle = GLib.markup_escape_text(p, -1);
                            state.engine?.invalidateLocalIndex();
                            state.onConfigChanged(true);
                        }
                    } catch {}
                });
            });
            folderRow.add_suffix(pickBtn);
            grp.add(folderRow);
        }

        page.add(grp);
    }

    // Wallhaven Options & Keyring API Key
    const whGroup = new Adw.PreferencesGroup({
        title: 'Wallhaven',
        description: t('sources.wh_desc'),
    });
    const catDefs = [
        [t('sources.wh_cat_general'), 'image-x-generic-symbolic'],
        [t('sources.wh_cat_anime'), 'applications-graphics-symbolic'],
        [t('sources.wh_cat_people'), 'avatar-default-symbolic'],
    ];
    catDefs.forEach(([label, iconName], idx) => {
        const row = new Adw.SwitchRow({title: label, active: Boolean(config.categories[idx])});
        row.add_prefix(new Gtk.Image({icon_name: iconName}));
        row.connect('notify::active', () => {
            config.categories[idx] = row.active;
            state.onConfigChanged(true);
        });
        whGroup.add(row);
    });

    const whSorts = [
        ['toplist', 'Toplist'],
        ['latest', t('sources.wh_sort_latest')],
        ['random', t('sources.wh_sort_random')],
    ];
    const sortRow = new Adw.ComboRow({
        title: t('sources.wh_sort_title'),
        model: Gtk.StringList.new(whSorts.map(([, l]) => l)),
        selected: Math.max(0, whSorts.findIndex(([k]) => k === config.sort)),
    });
    sortRow.add_prefix(new Gtk.Image({icon_name: 'view-sort-descending-symbolic'}));
    sortRow.connect('notify::selected', () => {
        const entry = whSorts[sortRow.selected];
        if (entry) {
            config.sort = entry[0];
            state.onConfigChanged(true);
        }
    });
    whGroup.add(sortRow);

    const topRangeRow = new Adw.ComboRow({
        title: t('sources.wh_top_range_title'),
        model: Gtk.StringList.new(WALLHAVEN_TOP_RANGES.map(r => r)),
        selected: Math.max(0, WALLHAVEN_TOP_RANGES.indexOf(config.wallhaven_top_range || '1M')),
    });
    topRangeRow.add_prefix(new Gtk.Image({icon_name: 'document-open-recent-symbolic'}));
    topRangeRow.connect('notify::selected', () => {
        const val = WALLHAVEN_TOP_RANGES[topRangeRow.selected];
        if (val) {
            config.wallhaven_top_range = val;
            state.onConfigChanged(true);
        }
    });
    whGroup.add(topRangeRow);

    const keyRow = new Adw.PasswordEntryRow({
        title: t('sources.wh_key_title'),
        show_apply_button: true,
    });
    keyRow.add_prefix(new Gtk.Image({icon_name: 'dialog-password-symbolic'}));
    loadWallhavenKey().then(k => {
        if (k) keyRow.text = k;
    }).catch(() => {});
    keyRow.connect('apply', () => {
        const val = keyRow.text.trim();
        saveWallhavenKey(val).then(ok => {
            state.wallhavenKey = val;
            state.engine?.clearSearchCache();
            state.toast(t(ok ? 'sources.wh_key_saved' : 'sources.wh_key_unavailable'));
            state.onConfigChanged(true);
        });
    });
    whGroup.add(keyRow);
    page.add(whGroup);

    toolbar.set_content(page);
    dialog.set_child(toolbar);
    dialog.present(parent);
}

export function openAboutDialog(parent, state) {
    const {t, i18n} = state;
    const debugInfo = [
        `Duvar ${APP_VERSION} (Pure GJS)`,
        `Language: ${i18n.lang()}`,
        `GTK: ${Gtk.get_major_version()}.${Gtk.get_minor_version()}.${Gtk.get_micro_version()}`,
        `Libadwaita: ${Adw.get_major_version()}.${Adw.get_minor_version()}.${Adw.get_micro_version()}`,
        'Extension UUID: duvar@mo4tal.github.io',
        'Repository: https://github.com/mo4tal/duvar',
    ].join('\n');

    const esc = s => GLib.markup_escape_text(String(s ?? ''), -1);
    const wnIntro = esc(t('about.whats_new_intro'));
    const wnBullets = [1, 2, 3, 4, 5, 6]
        .map(n => `<li>${esc(t(`about.whats_new_${n}`))}</li>`)
        .join('');
    const releaseNotes = `<p>${wnIntro}</p><ul>${wnBullets}</ul>`;

    const about = new Adw.AboutDialog({
        application_name: 'Duvar',
        application_icon: 'io.github.mo4tal.Duvar',
        version: APP_VERSION,
        developer_name: 'mo4tal',
        developers: ['mo4tal https://github.com/mo4tal'],
        website: 'https://github.com/mo4tal/duvar',
        issue_url: 'https://github.com/mo4tal/duvar/issues',
        copyright: '© 2026 mo4tal',
        license_type: Gtk.License.GPL_3_0,
        comments: t('about.comments'),
        release_notes_version: APP_VERSION,
        release_notes: releaseNotes,
        debug_info: debugInfo,
    });
    about.add_credit_section(t('about.credits_title'), [
        'WSelector (functional inspiration)',
        'GNOME Shell, GTK 4 & Libadwaita',
    ]);
    about.add_acknowledgement_section(t('about.ack_title'), [t('about.ack_body')]);
    about.present(parent);
}
