// Modal dialogs: Topic Selector, Source Manager, and About Dialog.
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {allTopics, topicSearchKey} from './catalog.js';
import {
    allSources, APP_VERSION, describeSourceShort, makeCustomRedditSource,
    normalizeSubredditName, sourceLabel, SOURCES, WALLHAVEN_TOP_RANGES,
} from './model.js';
import {
    clearRedditAuth, connectRedditAppOnly, hasKeyringSupport,
} from './redditAuth.js';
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
    if (src.group === 'github') return 'folder-open-symbolic';
    if (src.group === 'reddit_sfw') return 'network-server-symbolic';
    if (src.group === 'reddit_nsfw') return 'security-medium-symbolic';
    if (src.group === 'community') return src.realPhoto ? 'network-server-symbolic' : 'applications-graphics-symbolic';
    if (src.group === 'museum') return 'applications-graphics-symbolic';
    if (src.group === 'adult_art') return src.realPhoto ? 'avatar-default-symbolic' : 'applications-graphics-symbolic';
    return 'camera-photo-symbolic';
}

export function openSourcesDialog(parent, state) {
    const {t, config, i18n} = state;
    const lang = i18n?.lang?.() || 'tr';
    const dialog = new Adw.Dialog({
        title: `${t('settings.sources_row')} (${allSources(config).length})`,
        content_width: 740,
        content_height: 760,
    });
    const toolbar = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    toolbar.add_top_bar(header);

    const groupDefs = [
        ['photo', t('sources.group_photo_title'), t('sources.group_photo_desc')],
        ['community', t('sources.group_community_title'), t('sources.group_community_desc')],
        ['github', t('sources.group_github_title'), t('sources.group_github_desc')],
        ['reddit_sfw', t('sources.group_reddit_sfw_title'), t('sources.group_reddit_sfw_desc')],
        ['reddit_nsfw', t('sources.group_reddit_nsfw_title'), t('sources.group_reddit_nsfw_desc')],
        ['adult_art', t('sources.group_adult_title'), t('sources.group_adult_desc')],
        ['museum', t('sources.group_museum_title'), t('sources.group_museum_desc')],
        ['local', t('sources.group_local_title'), t('sources.group_local_desc')],
    ];

    // Filter + bulk control bar pinned below HeaderBar
    const filterBar = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 6,
        margin_top: 8,
        margin_bottom: 6,
        margin_start: 14,
        margin_end: 14,
    });
    const searchEntry = new Gtk.SearchEntry({
        placeholder_text: t('sources.search_placeholder'),
        hexpand: true,
    });
    const catKeys = ['all', ...groupDefs.map(([k]) => k)];
    const catLabels = [t('sources.filter_all'), ...groupDefs.map(([, title]) => title)];
    const catDrop = new Gtk.DropDown({
        model: Gtk.StringList.new(catLabels),
        selected: 0,
    });
    const bulkBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, css_classes: ['linked']});
    const enableVisBtn = new Gtk.Button({
        icon_name: 'object-select-symbolic',
        tooltip_text: t('sources.bulk_enable_visible'),
    });
    const disableVisBtn = new Gtk.Button({
        icon_name: 'edit-clear-all-symbolic',
        tooltip_text: t('sources.bulk_disable_visible'),
    });
    const resetDefBtn = new Gtk.Button({
        icon_name: 'view-refresh-symbolic',
        tooltip_text: t('sources.bulk_defaults'),
    });
    bulkBox.append(enableVisBtn);
    bulkBox.append(disableVisBtn);
    bulkBox.append(resetDefBtn);
    filterBar.append(searchEntry);
    filterBar.append(catDrop);
    filterBar.append(bulkBox);
    toolbar.add_top_bar(filterBar);

    // Adw.PreferencesPage already has its own internal ScrolledWindow — NEVER wrap in a second one!
    const page = new Adw.PreferencesPage();
    const rowMeta = []; // {src, row, grp, groupKey, hay}
    const groupWidgets = [];
    const groupByKey = new Map();
    let batchUpdating = false;
    let dirty = false;

    const addSourceRow = (grp, groupKey, src, customEntry = null) => {
        const sub = describeSourceShort(src, t, lang);
        const isActive = customEntry
            ? (config[src.key] !== undefined ? Boolean(config[src.key]) : Boolean(customEntry.enabled))
            : Boolean(config[src.key]);
        const row = new Adw.SwitchRow({
            title: GLib.markup_escape_text(sourceLabel(src, t), -1),
            subtitle: GLib.markup_escape_text(sub, -1),
            active: isActive,
        });
        row.add_prefix(new Gtk.Image({icon_name: sourceIconName(src)}));
        row.connect('notify::active', () => {
            config[src.key] = row.active;
            if (customEntry) customEntry.enabled = row.active;
            dirty = true;
            if (!batchUpdating)
                state.onConfigChanged(true);
        });
        if (customEntry) {
            const delBtn = new Gtk.Button({
                icon_name: 'user-trash-symbolic',
                valign: Gtk.Align.CENTER,
                css_classes: ['flat'],
                tooltip_text: t('sources.custom_reddit_remove'),
            });
            delBtn.connect('clicked', () => {
                config.custom_subreddits = (config.custom_subreddits || []).filter(
                    e => e.name.toLowerCase() !== customEntry.name.toLowerCase()
                );
                delete config[src.key];
                grp.remove(row);
                const idx = rowMeta.findIndex(m => m.row === row);
                if (idx >= 0) rowMeta.splice(idx, 1);
                const baseTitle = groupDefs.find(([k]) => k === groupKey)?.[1] || '';
                const cnt = rowMeta.filter(m => m.groupKey === groupKey).length;
                if (baseTitle) grp.title = `${baseTitle} (${cnt})`;
                dialog.title = `${t('settings.sources_row')} (${allSources(config).length})`;
                applyFilter();
                state.onConfigChanged(true);
            });
            row.add_suffix(delBtn);
        }
        grp.add(row);
        rowMeta.push({
            src,
            row,
            grp,
            groupKey,
            hay: `${sourceLabel(src, t)} ${src.id} ${src.key} ${sub} ${src.params?.repo || ''} ${src.params?.subreddit || ''}`.toLowerCase(),
        });
    };

    // Custom Reddit Subreddit Adder + Optional Reddit Account OAuth2 Group
    const redditManageGroup = new Adw.PreferencesGroup({
        title: t('sources.reddit_custom_title'),
        description: t('sources.reddit_custom_desc'),
    });
    const subEntryRow = new Adw.EntryRow({
        title: t('sources.custom_reddit_add_title'),
    });
    subEntryRow.add_prefix(new Gtk.Image({icon_name: 'list-add-symbolic'}));
    const subNsfwToggle = new Gtk.ToggleButton({
        label: 'NSFW',
        valign: Gtk.Align.CENTER,
        tooltip_text: t('sources.custom_reddit_nsfw_tip'),
    });
    const subAddBtn = new Gtk.Button({
        label: t('sources.custom_reddit_add_btn'),
        valign: Gtk.Align.CENTER,
        css_classes: ['suggested-action'],
    });
    subEntryRow.add_suffix(subNsfwToggle);
    subEntryRow.add_suffix(subAddBtn);
    redditManageGroup.add(subEntryRow);

    // Optional Reddit Account OAuth2 Expander (GNOME Keyring only)
    const oauthExp = new Adw.ExpanderRow({
        title: t('sources.reddit_oauth_title'),
        subtitle: state.redditAuth
            ? t('sources.reddit_oauth_connected', {user: state.redditAuth.username || 'reddit'})
            : t('sources.reddit_oauth_disconnected'),
    });
    oauthExp.add_prefix(new Gtk.Image({icon_name: 'dialog-password-symbolic'}));

    const oauthHintRow = new Adw.ActionRow({
        title: t('sources.reddit_oauth_guide_title'),
        subtitle: GLib.markup_escape_text(t('sources.reddit_oauth_guide_desc'), -1),
    });
    const oauthLinkBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 4, valign: Gtk.Align.CENTER});
    const openPolicyBtn = new Gtk.Button({
        label: 'Reddit API Policy',
        css_classes: ['flat'],
    });
    openPolicyBtn.connect('clicked', () => {
        Gio.AppInfo.launch_default_for_uri('https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy', null);
    });
    const openAppsBtn = new Gtk.Button({
        label: 'developers.reddit.com',
        css_classes: ['flat'],
    });
    openAppsBtn.connect('clicked', () => {
        Gio.AppInfo.launch_default_for_uri('https://developers.reddit.com/app-registration', null);
    });
    oauthLinkBox.append(openPolicyBtn);
    oauthLinkBox.append(openAppsBtn);
    oauthHintRow.add_suffix(oauthLinkBox);
    oauthExp.add_row(oauthHintRow);

    const clientIdRow = new Adw.EntryRow({
        title: 'Reddit Client ID',
        text: state.redditAuth?.clientId || '',
    });
    const clientSecretRow = new Adw.PasswordEntryRow({
        title: t('sources.reddit_oauth_secret_title'),
        text: state.redditAuth?.clientSecret || '',
    });
    oauthExp.add_row(clientIdRow);
    oauthExp.add_row(clientSecretRow);

    const oauthActionsRow = new Adw.ActionRow({
        title: t('sources.reddit_oauth_actions_title'),
        subtitle: hasKeyringSupport() ? t('sources.reddit_oauth_keyring_ok') : t('sources.wh_key_unavailable'),
    });
    const oauthBtnBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6, valign: Gtk.Align.CENTER});
    const oauthLoginBtn = new Gtk.Button({
        label: t('sources.reddit_oauth_login'),
        css_classes: ['suggested-action'],
        sensitive: hasKeyringSupport(),
    });
    const oauthDisconnectBtn = new Gtk.Button({
        label: t('sources.reddit_oauth_disconnect'),
        css_classes: ['destructive-action'],
        visible: Boolean(state.redditAuth),
    });
    oauthBtnBox.append(oauthLoginBtn);
    oauthBtnBox.append(oauthDisconnectBtn);
    oauthActionsRow.add_suffix(oauthBtnBox);
    oauthExp.add_row(oauthActionsRow);

    let oauthCancel = null;
    let dialogClosed = false;
    const updateOAuthUi = () => {
        if (dialogClosed) return;
        oauthExp.subtitle = state.redditAuth
            ? t('sources.reddit_oauth_connected', {user: state.redditAuth.username || 'reddit'})
            : t('sources.reddit_oauth_disconnected');
        oauthDisconnectBtn.visible = Boolean(state.redditAuth);
    };
    oauthLoginBtn.connect('clicked', () => {
        const cid = clientIdRow.text.trim();
        const sec = clientSecretRow.text.trim();
        if (!cid || !sec) {
            state.toast(t('sources.reddit_oauth_need_id'));
            return;
        }
        if (oauthCancel) oauthCancel.cancel();
        oauthCancel = new Gio.Cancellable();
        oauthLoginBtn.sensitive = false;
        const flow = connectRedditAppOnly(state.engine._session, cid, sec, oauthCancel);
        flow.then(res => {
            if (!dialogClosed) oauthLoginBtn.sensitive = true;
            state.redditAuth = res.auth;
            state.engine?.setRedditAuth(res.auth, res.accessToken, res.expiresAt);
            state.engine?.clearSearchCache();
            updateOAuthUi();
            state.toast(t('sources.reddit_oauth_connected', {user: res.auth.username || 'reddit'}));
            state.onConfigChanged(true);
        }).catch(err => {
            if (!dialogClosed) oauthLoginBtn.sensitive = true;
            if (dialogClosed || !oauthCancel || oauthCancel.is_cancelled()) return;
            state.toast(String(err?.message || err));
        });
    });
    oauthDisconnectBtn.connect('clicked', () => {
        clearRedditAuth().then(() => {
            state.redditAuth = null;
            state.engine?.setRedditAuth(null);
            state.engine?.clearSearchCache();
            if (!dialogClosed) {
                clientIdRow.text = '';
                clientSecretRow.text = '';
                updateOAuthUi();
            }
            state.toast(t('common.done'));
            state.onConfigChanged(true);
        }).catch(() => {});
    });
    dialog.connect('closed', () => {
        dialogClosed = true;
        if (oauthCancel) {
            oauthCancel.cancel();
            oauthCancel = null;
        }
    });

    redditManageGroup.add(oauthExp);
    page.add(redditManageGroup);

    for (const [groupKey, title, description] of groupDefs) {
        const builtInList = SOURCES.filter(s => s.group === groupKey);
        const customEntries = (config.custom_subreddits || []).filter(
            e => (e.nsfw ? 'reddit_nsfw' : 'reddit_sfw') === groupKey
        );
        if (builtInList.length === 0 && customEntries.length === 0) continue;
        const grp = new Adw.PreferencesGroup({
            title: `${title} (${builtInList.length + customEntries.length})`,
            description,
        });
        groupByKey.set(groupKey, grp);
        for (const entry of customEntries) {
            const src = makeCustomRedditSource(entry);
            if (src) addSourceRow(grp, groupKey, src, entry);
        }
        for (const src of builtInList)
            addSourceRow(grp, groupKey, src, null);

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
                            state.syncDirectoryWatchers?.();
                            state.onConfigChanged(true);
                        }
                    } catch (error) {
                        if (!error.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                            state.toast(String(error?.message || error));
                    }
                });
            });
            folderRow.add_suffix(pickBtn);
            grp.add(folderRow);
        }

        page.add(grp);
        groupWidgets.push({groupKey, grp});
    }

    const handleAddCustomSub = () => {
        const sub = normalizeSubredditName(subEntryRow.text);
        if (!sub) {
            state.toast(t('sources.custom_reddit_invalid'));
            return;
        }
        const low = sub.toLowerCase();
        const existsBuiltIn = SOURCES.some(s => s.adapter === 'reddit' && s.params?.subreddit?.toLowerCase() === low);
        const existsCustom = (config.custom_subreddits || []).some(e => e.name.toLowerCase() === low);
        if (existsBuiltIn || existsCustom) {
            state.toast(t('sources.custom_reddit_exists', {sub: `r/${sub}`}));
            return;
        }
        const entry = {name: sub, nsfw: subNsfwToggle.active, enabled: true};
        if ((config.custom_subreddits || []).length >= 100) {
            state.toast(t('sources.custom_reddit_invalid'));
            return;
        }
        config.custom_subreddits = [entry, ...(config.custom_subreddits || [])].slice(0, 100);
        const src = makeCustomRedditSource(entry);
        if (src) {
            config[src.key] = true;
            const grpKey = entry.nsfw ? 'reddit_nsfw' : 'reddit_sfw';
            const grp = groupByKey.get(grpKey);
            if (grp) {
                addSourceRow(grp, grpKey, src, entry);
                const baseTitle = groupDefs.find(([k]) => k === grpKey)?.[1] || '';
                const cnt = rowMeta.filter(m => m.groupKey === grpKey).length;
                if (baseTitle) grp.title = `${baseTitle} (${cnt})`;
            }
            subEntryRow.text = '';
            dialog.title = `${t('settings.sources_row')} (${allSources(config).length})`;
            applyFilter();
            state.toast(t('sources.custom_reddit_added', {sub: `r/${sub}`}));
            state.onConfigChanged(true);
        }
    };
    subAddBtn.connect('clicked', handleAddCustomSub);
    subEntryRow.connect('entry-activated', handleAddCustomSub);

    const applyFilter = () => {
        const q = searchEntry.text.trim().toLowerCase();
        const selectedCat = catKeys[catDrop.selected] || 'all';
        const visiblePerGroup = new Map();
        for (const item of rowMeta) {
            const catOk = selectedCat === 'all' || item.groupKey === selectedCat;
            const qOk = !q || item.hay.includes(q);
            const vis = catOk && qOk;
            item.row.visible = vis;
            if (vis)
                visiblePerGroup.set(item.groupKey, (visiblePerGroup.get(item.groupKey) || 0) + 1);
        }
        for (const {groupKey, grp} of groupWidgets)
            grp.visible = (visiblePerGroup.get(groupKey) || 0) > 0;
    };
    searchEntry.connect('search-changed', applyFilter);
    catDrop.connect('notify::selected', applyFilter);

    const runBulk = fn => {
        batchUpdating = true;
        try {
            for (const item of rowMeta) {
                if (item.row.visible)
                    fn(item);
            }
        } finally {
            batchUpdating = false;
        }
        if (dirty) {
            dirty = false;
            state.onConfigChanged(true);
        }
    };
    enableVisBtn.connect('clicked', () => runBulk(it => {
        if (it.src.key !== 'local' && !it.row.active) it.row.active = true;
    }));
    disableVisBtn.connect('clicked', () => runBulk(it => {
        if (it.row.active) it.row.active = false;
    }));
    resetDefBtn.connect('clicked', () => {
        batchUpdating = true;
        try {
            for (const it of rowMeta)
                it.row.active = Boolean(it.src.defaultEnabled);
        } finally {
            batchUpdating = false;
        }
        dirty = false;
        state.onConfigChanged(true);
    });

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
    let syncingWhCats = false;
    catDefs.forEach(([label, iconName], idx) => {
        const row = new Adw.SwitchRow({title: label, active: Boolean(config.categories[idx])});
        row.add_prefix(new Gtk.Image({icon_name: iconName}));
        row.connect('notify::active', () => {
            if (syncingWhCats) return;
            if (!row.active && config.categories.filter((v, i) => i !== idx && v).length === 0) {
                syncingWhCats = true;
                row.active = true;
                syncingWhCats = false;
                return;
            }
            config.categories[idx] = row.active;
            state.onConfigChanged(true);
        });
        whGroup.add(row);
    });

    const whSorts = [
        ['toplist', 'Toplist'],
        ['hot', t('sources.wh_sort_hot')],
        ['date_added', t('sources.wh_sort_latest')],
        ['views', t('sources.wh_sort_views')],
        ['favorites', t('sources.wh_sort_favorites')],
        ['random', t('sources.wh_sort_random')],
    ];
    const normalizedSort = config.sort === 'latest' ? 'date_added' : config.sort;
    const sortRow = new Adw.ComboRow({
        title: t('sources.wh_sort_title'),
        model: Gtk.StringList.new(whSorts.map(([, l]) => l)),
        selected: Math.max(0, whSorts.findIndex(([k]) => k === normalizedSort)),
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

    const autoResRow = new Adw.SwitchRow({
        title: t('sources.wh_auto_res_title'),
        subtitle: t('sources.wh_auto_res_desc'),
        active: config.wallhaven_auto_res !== false,
    });
    autoResRow.add_prefix(new Gtk.Image({icon_name: 'video-display-symbolic'}));
    autoResRow.connect('notify::active', () => {
        config.wallhaven_auto_res = autoResRow.active;
        state.onConfigChanged(true);
    });
    whGroup.add(autoResRow);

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
        text: state.wallhavenKey || '',
        show_apply_button: true,
    });
    keyRow.add_prefix(new Gtk.Image({icon_name: 'dialog-password-symbolic'}));
    loadWallhavenKey().then(k => {
        if (!dialogClosed && k && !keyRow.text) keyRow.text = k;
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
