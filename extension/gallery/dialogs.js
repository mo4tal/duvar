// Modal dialogs: 200-Topic Selector, 12-Source Manager (+ Wallhaven Keyring), and About Dialog.
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {allTopics, topicSearchKey} from './catalog.js';
import {describeSource, sourceLabel, SOURCES} from './model.js';
import {loadWallhavenKey, saveWallhavenKey} from './store.js';

export const APP_VERSION = '0.7.1';

export function openTopicsDialog(parent, state) {
    const {t, config} = state;
    const dialog = new Adw.Dialog({
        title: t('common.categories'),
        content_width: 720,
        content_height: 620,
    });
    const toolbar = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    const stack = new Adw.ViewStack();
    const switcher = new Adw.ViewSwitcher({stack, policy: Adw.ViewSwitcherPolicy.WIDE});
    header.set_title_widget(switcher);
    toolbar.add_top_bar(header);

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
        const btnSelect = new Gtk.Button({label: t('topics.select_group'), css_classes: ['flat']});
        const btnClear = new Gtk.Button({label: t('topics.clear_group'), css_classes: ['flat']});
        const btnInvert = new Gtk.Button({label: t('topics.invert_group'), css_classes: ['flat']});
        const countLabel = new Gtk.Label({hexpand: true, xalign: 1, css_classes: ['dim-label', 'caption']});
        for (const w of [btnSelect, btnClear, btnInvert, countLabel]) bulk.append(w);
        box.append(bulk);

        const scroll = new Gtk.ScrolledWindow({vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER});
        const flow = new Gtk.FlowBox({
            selection_mode: Gtk.SelectionMode.NONE,
            homogeneous: false,
            column_spacing: 6,
            row_spacing: 6,
            valign: Gtk.Align.START,
            css_classes: ['duvar-clean-flow'],
        });
        scroll.set_child(flow);
        box.append(scroll);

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
                updateCount();
                state.onConfigChanged(true);
            });
            buttons.set(topic.id, {btn, topic});
            flow.append(btn);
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

        btnSelect.connect('clicked', () => {
            for (const tp of visibleTopics()) {
                const entry = buttons.get(tp.id);
                if (entry && !entry.btn.active) entry.btn.active = true;
            }
        });
        btnClear.connect('clicked', () => {
            for (const tp of visibleTopics()) {
                const entry = buttons.get(tp.id);
                if (entry && entry.btn.active) entry.btn.active = false;
            }
        });
        btnInvert.connect('clicked', () => {
            for (const tp of visibleTopics()) {
                const entry = buttons.get(tp.id);
                if (entry) entry.btn.active = !entry.btn.active;
            }
        });

        search.connect('search-changed', applyFilter);
        groupDrop.connect('notify::selected', applyFilter);
        onlySel.connect('toggled', applyFilter);
        applyFilter();
        return box;
    };

    stack.add_titled_with_icon(buildPane(false), 'general', t('topics.general_tab'), 'view-grid-symbolic');
    stack.add_titled_with_icon(buildPane(true), 'sensitive', t('topics.sensitive_tab'), 'dialog-warning-symbolic');

    toolbar.set_content(stack);
    dialog.set_child(toolbar);
    dialog.present(parent);
}

export function openSourcesDialog(parent, state) {
    const {t, config} = state;
    const dialog = new Adw.Dialog({
        title: t('settings.sources_row'),
        content_width: 620,
        content_height: 640,
    });
    const toolbar = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    toolbar.add_top_bar(header);

    const page = new Adw.PreferencesPage();

    // 1. All 12 Sources
    const srcGroup = new Adw.PreferencesGroup({title: t('settings.sources_row')});
    for (const src of SOURCES) {
        const row = new Adw.SwitchRow({
            title: GLib.markup_escape_text(sourceLabel(src, t), -1),
            subtitle: GLib.markup_escape_text(describeSource(src, t), -1),
            active: Boolean(config[src.key]),
        });
        row.connect('notify::active', () => {
            config[src.key] = row.active;
            state.onConfigChanged(true);
        });
        srcGroup.add(row);
    }
    page.add(srcGroup);

    // 2. Wallhaven Options & Keyring API Key
    const whGroup = new Adw.PreferencesGroup({
        title: 'Wallhaven',
        description: t('sources.wh_desc'),
    });
    const catLabels = [t('sources.wh_cat_general'), t('sources.wh_cat_anime'), t('sources.wh_cat_people')];
    catLabels.forEach((label, idx) => {
        const row = new Adw.SwitchRow({title: label, active: Boolean(config.categories[idx])});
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
    sortRow.connect('notify::selected', () => {
        const entry = whSorts[sortRow.selected];
        if (entry) {
            config.sort = entry[0];
            state.onConfigChanged(true);
        }
    });
    whGroup.add(sortRow);

    const keyRow = new Adw.PasswordEntryRow({
        title: t('sources.wh_key_title'),
        show_apply_button: true,
    });
    loadWallhavenKey().then(k => {
        if (k) keyRow.text = k;
    }).catch(() => {});
    keyRow.connect('apply', () => {
        const val = keyRow.text.trim();
        saveWallhavenKey(val).then(ok => {
            state.wallhavenKey = val;
            state.toast(t(ok ? 'sources.wh_key_saved' : 'sources.wh_key_unavailable'));
            state.onConfigChanged(true);
        });
    });
    whGroup.add(keyRow);
    page.add(whGroup);

    const scroll = new Gtk.ScrolledWindow({vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER});
    scroll.set_child(page);
    toolbar.set_content(scroll);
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
