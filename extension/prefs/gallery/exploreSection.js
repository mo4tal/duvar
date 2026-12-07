import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {openSourcesDialog, openTopicsDialog} from './dialogs.js';
import {SeenFlag} from './discovery.js';
import {createExploreFactory} from './exploreCards.js';
import {openLightbox} from './lightbox.js';
import {enabledSources, policyAccepts, sortWallpapers} from './model.js';
import {logDiag, saveConfig} from './store.js';
import {makeIconButton, makeIconToggle, WallpaperRow} from './styles.js';

export function createExploreSection(ctx) {
    const {window, t, config, engine, memory, state} = ctx;
    const explorePage = new Adw.PreferencesPage({
        name: 'explore',
        title: t('tabs.explore'),
        icon_name: 'image-x-generic-symbolic',
        css_classes: ['duvar-explore-page'],
    });
    const exploreGroup = new Adw.PreferencesGroup();
    const exploreRoot = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        hexpand: true,
        vexpand: true,
    });

    // Primary toolbar: [Search] [Sort] [Categories] [Sources] [Favorites] [Tools]
    const toolbarRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 6,
        css_classes: ['duvar-toolbar-row'],
    });
    const searchEntry = new Gtk.SearchEntry({
        placeholder_text: t('explore.search_placeholder'),
        text: config.query || '',
        hexpand: true,
    });
    const sortEntries = [
        ['source', t('explore.sort_recommended')],
        ['newest', t('explore.sort_latest')],
        ['resolution', t('explore.sort_resolution')],
        ['wide', t('explore.sort_landscape')],
        ['random', t('explore.sort_random')],
    ];
    const sortDrop = new Gtk.DropDown({
        model: Gtk.StringList.new(sortEntries.map(([, l]) => l)),
        selected: Math.max(0, sortEntries.findIndex(([k]) => k === config.gallery_order)),
        tooltip_text: t('explore.sort_tooltip'),
    });
    const categoriesBtn = makeIconButton('view-grid-symbolic', t('common.categories'));
    const sourcesBtn = makeIconButton('network-server-symbolic', t('common.manage_sources'));
    sourcesBtn.tooltip_text = t('settings.sources_row');
    const favToggle = new Gtk.ToggleButton({
        icon_name: 'starred-symbolic',
        tooltip_text: t('explore.favorites_tooltip'),
    });
    const toolsBtn = new Gtk.MenuButton({
        icon_name: 'open-menu-symbolic',
        tooltip_text: t('explore.tools_history'),
    });
    const toolsPopover = new Gtk.Popover();
    const toolsBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 4,
        margin_top: 6,
        margin_bottom: 6,
        margin_start: 6,
        margin_end: 6,
    });
    const refreshKeepBtn = makeIconButton('view-refresh-symbolic', t('explore.refresh_keep'), ['flat']);
    const refreshAllBtn = makeIconButton('edit-clear-all-symbolic', t('common.refresh'), ['flat']);
    const hideSeenCheck = new Gtk.CheckButton({
        label: t('explore.hide_seen'),
        active: Boolean(config.behavior.hide_seen),
    });
    hideSeenCheck.connect('toggled', () => {
        config.behavior.hide_seen = hideSeenCheck.active;
        ctx.scheduleSave();
        if (hideSeenCheck.active) {
            memory.beginBrowseSession();
            memory.flush(false);
        }
        ctx.autoSkipRounds = 0;
        renderExploreGrid(true);
        if (hideSeenCheck.active && !ctx.showingFavorites)
            maybeTriggerAutoLoad('underfill');
    });
    const historyListBox = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 2});
    toolsBox.append(refreshKeepBtn);
    toolsBox.append(refreshAllBtn);
    toolsBox.append(hideSeenCheck);
    toolsBox.append(new Gtk.Separator());
    toolsBox.append(historyListBox);
    toolsPopover.set_child(toolsBox);
    toolsBtn.set_popover(toolsPopover);

    for (const w of [searchEntry, sortDrop, categoriesBtn, sourcesBtn, favToggle, toolsBtn])
        toolbarRow.append(w);
    exploreRoot.append(toolbarRow);

    // Quick context strip: Wallhaven quick categories (General / Anime / People) + active ratings button
    const contextRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        css_classes: ['duvar-context-bar'],
    });
    const whCatBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, css_classes: ['linked']});
    const whCatToggles = [
        [0, 'image-x-generic-symbolic', t('sources.wh_cat_general')],
        [1, 'applications-graphics-symbolic', t('sources.wh_cat_anime')],
        [2, 'avatar-default-symbolic', t('sources.wh_cat_people')],
    ].map(([idx, icon, label]) => {
        const tb = makeIconToggle(icon, label, Boolean(config.categories[idx]), ['duvar-chip-btn']);
        tb._catIdx = idx;
        whCatBox.append(tb);
        return tb;
    });
    ctx.syncingWhCats = false;
    for (const tb of whCatToggles) {
        tb.connect('toggled', () => {
            if (ctx.syncingWhCats) return;
            config.categories[tb._catIdx] = tb.active;
            if (!config.categories.some(Boolean)) {
                ctx.syncingWhCats = true;
                tb.active = true;
                config.categories[tb._catIdx] = true;
                ctx.syncingWhCats = false;
                return;
            }
            state.onConfigChanged(true);
        });
    }
    contextRow.append(whCatBox);

    const contextSpacer = new Gtk.Box({hexpand: true});
    contextRow.append(contextSpacer);

    const ratingSummaryBtn = makeIconButton('duvar-filter-symbolic', 'SFW', ['flat', 'duvar-chip-btn']);
    ratingSummaryBtn.tooltip_text = t('tabs.filters');
    ratingSummaryBtn.connect('clicked', () => window.set_visible_page(ctx.filtersPage));
    contextRow.append(ratingSummaryBtn);
    exploreRoot.append(contextRow);

    // Actionable notice / error strip (Wallhaven key prompt, rate limits, local folder warning)
    const alertBar = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        visible: false,
        css_classes: ['duvar-error-note'],
    });
    alertBar.append(new Gtk.Image({icon_name: 'dialog-warning-symbolic'}));
    const alertLabel = new Gtk.Label({xalign: 0, wrap: true, hexpand: true, css_classes: ['caption']});
    const alertActionBtn = new Gtk.Button({css_classes: ['pill', 'duvar-chip-btn'], valign: Gtk.Align.CENTER});
    let alertActionHandler = null;
    alertActionBtn.connect('clicked', () => alertActionHandler?.());
    alertBar.append(alertLabel);
    alertBar.append(alertActionBtn);
    exploreRoot.append(alertBar);

    // Compatibility notice banner
    const compatBar = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        visible: false,
        css_classes: ['duvar-compat-note'],
    });
    compatBar.append(new Gtk.Image({icon_name: 'dialog-information-symbolic'}));
    const compatLabel = new Gtk.Label({xalign: 0, wrap: true, hexpand: true, css_classes: ['caption']});
    compatBar.append(compatLabel);
    exploreRoot.append(compatBar);

    // Virtualized Gtk.GridView backed by Gio.ListStore
    const exploreStore = ctx.exploreStore = new Gio.ListStore({item_type: WallpaperRow.$gtype});
    const selectionModel = new Gtk.NoSelection({model: exploreStore});
    const {factory, factorySignals} = createExploreFactory(ctx);
    const gridView = new Gtk.GridView({
        model: selectionModel,
        factory,
        min_columns: 1,
        max_columns: 4,
        single_click_activate: true,
        hexpand: true,
        vexpand: true,
        css_classes: ['duvar-gallery-grid'],
    });
    gridView.connect('activate', (_g, pos) => {
        // Read directly from exploreStore so the opened wallpaper ALWAYS matches the clicked card!
        const n = exploreStore.get_n_items();
        if (pos < 0 || pos >= n) return;
        const clicked = exploreStore.get_item(pos)?.item;
        if (!clicked) return;
        const displayed = [];
        let targetIdx = 0;
        for (let i = 0; i < n; i++) {
            const it = exploreStore.get_item(i)?.item;
            if (!it) continue;
            if (it.id !== clicked.id && engine.isDeadThumb(it.id)) continue;
            if (it.id === clicked.id) targetIdx = displayed.length;
            displayed.push(it);
        }
        if (displayed.length > 0) {
            memory.recordEngagement(displayed[targetIdx], SeenFlag.OPENED, 2);
            const collectLiveExplore = () => {
                const list = [];
                for (let i = 0; i < exploreStore.get_n_items(); i++) {
                    const it = exploreStore.get_item(i)?.item;
                    if (it && !engine.isDeadThumb(it.id)) list.push(it);
                }
                return list;
            };
            const dlg = openLightbox(window, state, displayed, targetIdx, {
                getLiveItems: collectLiveExplore,
                hasMore: () => !ctx.showingFavorites && [...ctx.cursors.values()].some(c => !c.exhausted && !c.failed),
                isLoading: () => [...ctx.cursors.values()].some(c => c.loading),
                requestMore: () => {
                    if (!ctx.showingFavorites && !ctx.destroyed)
                        fetchNextPages(false);
                },
                subscribeItems: cb => {
                    ctx.activeLightboxSync = cb;
                    let disconnected = false;
                    const sigId = exploreStore.connect('items-changed', () => cb());
                    return () => {
                        if (ctx.activeLightboxSync === cb) ctx.activeLightboxSync = null;
                        if (!disconnected) {
                            disconnected = true;
                            exploreStore.disconnect(sigId);
                        }
                    };
                },
                onDeadItem: itemId => ctx.schedulePruneDeadCard(itemId),
                onViewed: it => {
                    if (!ctx.showingFavorites && it) memory.recordSeen(it);
                },
                onLoaded: (it, w, h) => {
                    if (w > 0 && h > 0 && (!it.width || !it.height)) {
                        it.width = w;
                        it.height = h;
                        ctx.syncBoundCards({dims: true, itemId: it.id});
                    }
                },
                onToastOverlay: fn => { ctx.activeLightboxToast = fn; },
            });
            ctx.activeLightboxDialog = dlg;
            dlg?.connect('closed', () => {
                if (ctx.activeLightboxDialog === dlg) {
                    ctx.activeLightboxDialog = null;
                    ctx.activeLightboxToast = null;
                }
            });
        }
    });

    const exploreScroll = ctx.exploreScroll = new Gtk.ScrolledWindow({
        hexpand: true,
        vexpand: true,
        min_content_height: 260,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
        vscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
    });
    exploreScroll.set_child(gridView);

    const emptyExplore = ctx.emptyExplore = new Adw.StatusPage({
        icon_name: 'image-missing-symbolic',
        title: t('explore.no_results'),
        visible: false,
        vexpand: true,
    });

    exploreRoot.append(exploreScroll);
    exploreRoot.append(emptyExplore);

    // Bottom status + spinner + retry + load more bar
    const footerRow = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8});
    const footerSpinner = new Gtk.Spinner({spinning: false, visible: false});
    const statusLabel = new Gtk.Label({xalign: 0, hexpand: true, css_classes: ['dim-label', 'caption']});
    const retryFailedBtn = makeIconButton('view-refresh-symbolic', t('common.retry'), ['pill', 'flat']);
    retryFailedBtn.visible = false;
    const loadMoreBtn = makeIconButton('list-add-symbolic', t('explore.load_more'), ['pill']);
    loadMoreBtn.visible = false;
    footerRow.append(footerSpinner);
    footerRow.append(statusLabel);
    footerRow.append(retryFailedBtn);
    footerRow.append(loadMoreBtn);
    exploreRoot.append(footerRow);

    exploreGroup.add(exploreRoot);
    explorePage.add(exploreGroup);

    // Eliminate nested ScrolledWindow conflict on ExplorePage: disable outer scroll & widen Clamp
    const configureExploreShell = widget => {
        if (!widget || widget === exploreScroll) return;
        if (widget instanceof Gtk.ScrolledWindow) {
            widget.vscrollbar_policy = Gtk.PolicyType.NEVER;
            widget.hscrollbar_policy = Gtk.PolicyType.NEVER;
            widget.propagate_natural_height = false;
        }
        if (widget instanceof Adw.Clamp) {
            widget.maximum_size = 2400;
            widget.tightening_threshold = 1600;
            widget.vexpand = true;
        }
        if (widget instanceof Gtk.Viewport)
            widget.vexpand = true;
        for (let c = widget.get_first_child(); c; c = c.get_next_sibling())
            configureExploreShell(c);
    };
    configureExploreShell(explorePage);

    const currentVisibleExploreItems = () => {
        const base = ctx.showingFavorites
            ? config.favorites.filter(f => {
                if (!policyAccepts(config.policy, f)) return false;
                const q = config.query.trim().toLowerCase();
                if (!q) return true;
                return (f.title || '').toLowerCase().includes(q) ||
                    (f.provider || '').toLowerCase().includes(q) ||
                    (f.tags || []).some(tg => tg.toLowerCase().includes(q));
            })
            : ctx.rawItems.filter(item => !engine.isDeadThumb(item.id) && policyAccepts(config.policy, item));
        return sortWallpapers(base, config.gallery_order, ctx.randomSeed, config.query, {
            memory: ctx.showingFavorites ? null : memory,
            display: ctx.displayMetrics,
            hideSeen: !ctx.showingFavorites && Boolean(config.behavior.hide_seen),
            localInventory: ctx.showingFavorites ? null : engine.localInventory,
            localActive: !ctx.showingFavorites && Boolean(config.local),
            visualCache: engine._visualCache,
        });
    };

    const updateAlertBar = ctx.updateAlertBar = () => {
        if (ctx.showingFavorites) {
            alertBar.visible = false;
            return;
        }
        if (ctx.wallhavenKeyNotice && config.wallhaven && config.policy.adult && !state.wallhavenKey) {
            alertLabel.label = t('compat.wh_adult_key_needed');
            alertActionBtn.label = t('sources.add_key_action');
            alertActionHandler = () => openSourcesDialog(window, state);
            alertBar.visible = true;
            return;
        }
        if (ctx.providerErrors.size > 0) {
            const entries = [...ctx.providerErrors.entries()];
            const anyLoading = [...ctx.cursors.values()].some(c => c.loading);
            const hasResults = exploreStore.get_n_items() > 0;
            const isTransient = msg => /\b(?:422|429)\b|Hız sınırı/i.test(String(msg || ''));
            // While other sources are streaming cleanly, never flash noisy transient 422/429 alerts
            const realEntries = hasResults ? entries.filter(([, m]) => !isTransient(m)) : entries;
            if (realEntries.length === 0 && (anyLoading || hasResults)) {
                alertBar.visible = false;
                return;
            }
            const shown = realEntries.length > 0 ? realEntries : entries;
            const head = shown
                .slice(0, 2)
                .map(([src, msg]) => `${src}: ${msg}`)
                .join(' · ');
            alertLabel.label = shown.length > 2 ? `${head} (+${shown.length - 2})` : head;
            const localMissing = ctx.providerErrors.has('Yerel') && !config.local_directory;
            alertActionBtn.label = localMissing ? t('settings.pick_folder') : t('common.retry');
            alertActionHandler = localMissing
                ? () => openSourcesDialog(window, state)
                : () => fetchNextPages(true);
            alertBar.visible = true;
            return;
        }
        alertBar.visible = false;
    };

    ctx.activeLightboxSync = null;

    const updateFooterOnly = ctx.updateFooterOnly = count => {
        const activeCount = enabledSources(config).length;
        const anyLoading = [...ctx.cursors.values()].some(c => c.loading);
        const anyFailed = !ctx.showingFavorites && [...ctx.cursors.values()].some(c => c.failed);
        const anyMore = !ctx.showingFavorites && [...ctx.cursors.values()].some(c => !c.exhausted && !c.failed);
        const anyReadyForMore = !ctx.showingFavorites && [...ctx.cursors.values()].some(c => !c.loading && !c.exhausted && !c.failed);
        footerSpinner.visible = anyLoading;
        footerSpinner.spinning = anyLoading;
        const stateText = anyLoading ? t('common.downloading')
            : anyMore ? t('explore.load_more')
                : t('explore.all_loaded');
        statusLabel.label = t('explore.status_line', {count, state: stateText, sources: activeCount});
        retryFailedBtn.visible = anyFailed;
        loadMoreBtn.visible = anyReadyForMore;
        updateAlertBar();
        if (ctx.activeLightboxSync) {
            try { ctx.activeLightboxSync(); } catch (error) {
                console.error('Duvar explore:', error);
            }
        }
    };

    const resetExploreScrollTop = () => {
        ctx.suppressScrollUntilMs = Date.now() + 550;
        ctx.lastScrollValue = 0;
        const adj = exploreScroll.get_vadjustment();
        adj.value = 0;
        // Also reset after GTK4 finishes laying out the rebuilt GridView so focus/scroll anchor cannot drift down
        if (ctx.scrollResetIdleId) {
            GLib.Source.remove(ctx.scrollResetIdleId);
            ctx.scrollResetIdleId = 0;
        }
        ctx.scrollResetIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            ctx.scrollResetIdleId = 0;
            if (ctx.destroyed) return GLib.SOURCE_REMOVE;
            ctx.suppressScrollUntilMs = Date.now() + 300;
            ctx.lastScrollValue = 0;
            adj.value = 0;
            return GLib.SOURCE_REMOVE;
        });
    };

    const renderExploreGrid = ctx.renderExploreGrid = (resetScroll = false) => {
        const list = currentVisibleExploreItems();
        const count = list.length;

        // Check if this is a pure append to the tail (zero-splice fast path!)
        let isPureAppend = !resetScroll && list.length >= ctx.displayedIds.length;
        if (isPureAppend) {
            for (let i = 0; i < ctx.displayedIds.length; i++) {
                if (list[i].id !== ctx.displayedIds[i]) {
                    isPureAppend = false;
                    break;
                }
            }
        }

        if (isPureAppend) {
            if (list.length > ctx.displayedIds.length) {
                ctx.suppressScrollUntilMs = Math.max(ctx.suppressScrollUntilMs, Date.now() + 200);
                const newRows = [];
                for (let i = ctx.displayedIds.length; i < list.length; i++) {
                    newRows.push(new WallpaperRow(list[i]));
                    ctx.displayedIds.push(list[i].id);
                    ctx.trackDisplayedItem(list[i]);
                }
                exploreStore.splice(exploreStore.get_n_items(), 0, newRows);
            }
        } else {
            ctx.suppressScrollUntilMs = Date.now() + 450;
            // Only move focus off GridView on explicit resets so user scroll/focus is never disrupted
            if (resetScroll && (gridView.has_focus || gridView.get_focus_child()))
                searchEntry.grab_focus();
            exploreStore.splice(0, exploreStore.get_n_items(), list.map(item => new WallpaperRow(item)));
            ctx.displayedIds = list.map(item => item.id);
            ctx.displayedIdSet.clear();
            ctx.displayedUrlSet.clear();
            ctx.displayedHashSet.clear();
            for (const item of list) ctx.trackDisplayedItem(item);
        }

        exploreScroll.visible = count > 0;
        emptyExplore.visible = count === 0;
        if (count === 0)
            emptyExplore.title = ctx.showingFavorites ? t('explore.no_favorites') : t('explore.no_results');
        if (resetScroll)
            resetExploreScrollTop();

        updateFooterOnly(count);
    };

    const flushPendingBatches = () => {
        if (ctx.batchFlushTimer) {
            GLib.Source.remove(ctx.batchFlushTimer);
            ctx.batchFlushTimer = 0;
        }
        if (ctx.destroyed || ctx.showingFavorites || ctx.pendingBatchItems.length === 0) return;
        const incoming = ctx.pendingBatchItems.splice(0, ctx.pendingBatchItems.length);

        // Once the grid has items, NEVER splice/re-sort above existing cards (prevents top-spawning & scroll jumps).
        // Sort only the incoming batch and append cleanly to the tail.
        if (exploreStore.get_n_items() > 0) {
            const accepted = incoming.filter(item =>
                !ctx.isAlreadyDisplayed(item) && !engine.isDeadThumb(item.id) && policyAccepts(config.policy, item)
            );
            const newRows = [];
            if (accepted.length > 0) {
                const sortedTail = sortWallpapers(accepted, config.gallery_order, ctx.randomSeed, config.query, {
                    memory,
                    display: ctx.displayMetrics,
                    hideSeen: Boolean(config.behavior.hide_seen),
                    localInventory: engine.localInventory,
                    localActive: Boolean(config.local),
                    visualCache: engine._visualCache,
                });
                for (const it of sortedTail) {
                    if (ctx.isAlreadyDisplayed(it)) continue;
                    ctx.trackDisplayedItem(it);
                    ctx.displayedIds.push(it.id);
                    newRows.push(new WallpaperRow(it));
                }
                if (newRows.length > 0) {
                    ctx.autoSkipRounds = 0;
                    ctx.suppressScrollUntilMs = Math.max(ctx.suppressScrollUntilMs, Date.now() + 180);
                    exploreStore.splice(exploreStore.get_n_items(), 0, newRows);
                }
            }
            const total = exploreStore.get_n_items();
            exploreScroll.visible = total > 0;
            emptyExplore.visible = total === 0;
            updateFooterOnly(total);
            if (newRows.length === 0)
                maybeTriggerAutoLoad('underfill');
            return;
        }

        renderExploreGrid(false);
        if (exploreStore.get_n_items() > 0)
            ctx.autoSkipRounds = 0;
        else
            maybeTriggerAutoLoad('underfill');
    };

    const scheduleBatchFlush = () => {
        if (ctx.batchFlushTimer || ctx.destroyed) return;
        // Coalesce first fast sources briefly (90ms) so initial cards settle cleanly; subsequent batches every 240ms
        const delayMs = exploreStore.get_n_items() === 0 ? 90 : 240;
        ctx.batchFlushTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, delayMs, () => {
            ctx.batchFlushTimer = 0;
            flushPendingBatches();
            return GLib.SOURCE_REMOVE;
        });
    };

    const MAX_CONCURRENT_SEARCHES = 12;

    const pickNextSearchTaskIndex = () => {
        for (let i = 0; i < ctx.searchPendingQueue.length; i++) {
            const task = ctx.searchPendingQueue[i];
            if (task.warm) return i;
            const inHost = ctx.searchHostActive.get(task.bucket.host) || 0;
            if (inHost < task.bucket.maxActive) return i;
        }
        return -1;
    };

    const pumpSearchQueue = () => {
        const cancel = ctx.searchCancel;
        const myGen = ctx.searchGen;
        while (!ctx.destroyed && cancel && !cancel.is_cancelled() &&
            ctx.activeSearchWorkers < MAX_CONCURRENT_SEARCHES && ctx.searchPendingQueue.length > 0) {
            const idx = pickNextSearchTaskIndex();
            if (idx < 0) break;
            const [task] = ctx.searchPendingQueue.splice(idx, 1);
            const {src, cur, nextPage, bucket, warm, fetchConfig} = task;
            ctx.activeSearchWorkers++;
            if (!warm)
                ctx.searchHostActive.set(bucket.host, (ctx.searchHostActive.get(bucket.host) || 0) + 1);
            engine.search(src.id, fetchConfig, nextPage, state.wallhavenKey, cancel).then(batch => {
                if (ctx.destroyed || myGen !== ctx.searchGen || cancel !== ctx.searchCancel || cancel.is_cancelled()) return;
                cur.loading = false;
                cur.page = nextPage;
                cur.exhausted = !batch.hasMore;
                if (batch.notice === 'wallhaven_key_needed')
                    ctx.wallhavenKeyNotice = true;
                let addedCount = 0;
                for (const item of batch.items) {
                    if (!ctx.seenIds.has(item.id) && ctx.rawItems.length < 5000) {
                        ctx.seenIds.add(item.id);
                        ctx.rawItems.push(item);
                        ctx.pendingBatchItems.push(item);
                        addedCount++;
                    }
                }
                if (addedCount > 0) {
                    ctx.autoSkipRounds = 0;
                    scheduleBatchFlush();
                } else {
                    updateFooterOnly(exploreStore.get_n_items());
                    maybeTriggerAutoLoad('underfill');
                }
            }).catch(err => {
                if (ctx.destroyed || myGen !== ctx.searchGen || cancel !== ctx.searchCancel || cancel.is_cancelled()) return;
                cur.loading = false;
                cur.failed = true;
                const msg = String(err?.message || err);
                ctx.providerErrors.set(src.id, msg);
                logDiag('search', src.id, msg);
                updateFooterOnly(exploreStore.get_n_items());
                maybeTriggerAutoLoad('underfill');
            }).finally(() => {
                if (myGen === ctx.searchGen) {
                    ctx.activeSearchWorkers = Math.max(0, ctx.activeSearchWorkers - 1);
                    if (!warm) {
                        const rem = (ctx.searchHostActive.get(bucket.host) || 1) - 1;
                        if (rem <= 0) ctx.searchHostActive.delete(bucket.host);
                        else ctx.searchHostActive.set(bucket.host, rem);
                    }
                    if (!ctx.destroyed && cancel === ctx.searchCancel && !cancel.is_cancelled())
                        pumpSearchQueue();
                }
            });
        }
    };

    const fetchNextPages = (retryFailed = false) => {
        if (ctx.showingFavorites || ctx.destroyed) return;
        const sources = enabledSources(config);
        if (sources.length === 0) {
            renderExploreGrid(false);
            return;
        }
        const hasQuery = config.query.trim().length > 0;
        const hasKey = Boolean(state.wallhavenKey && state.wallhavenKey.trim());
        const fetchConfig = {...config, gallery_order: ctx.searchFetchOrder, _randomSeed: ctx.randomSeed};
        let enqueued = 0;
        for (const src of sources) {
            let cur = ctx.cursors.get(src.id);
            if (!cur) {
                cur = {page: 0, loading: false, exhausted: false, failed: false};
                ctx.cursors.set(src.id, cur);
            }
            if (cur.loading || cur.exhausted) continue;
            if (cur.failed && !retryFailed) continue;
            const nextPage = cur.page + 1;
            const bucket = engine.sourceHostBucket(src);
            const warm = engine.hasWarmSearchCache(src.id, fetchConfig, nextPage, hasKey);
            cur.loading = true;
            cur.failed = false;
            ctx.providerErrors.delete(src.id);
            ctx.searchPendingQueue.push({src, cur, nextPage, bucket, warm, fetchConfig});
            enqueued++;
        }
        if (enqueued === 0) return;

        // Priority order: warm RAM/disk cache hits first (<10ms instant fill), then fast unthrottled CDNs
        // ahead of serial throttled hosts (Arctic Shift/DA), then search-capable when querying.
        ctx.searchPendingQueue.sort((a, b) => {
            if (a.warm !== b.warm) return a.warm ? -1 : 1;
            if (a.bucket.throttled !== b.bucket.throttled)
                return a.bucket.throttled ? 1 : -1;
            if (hasQuery && Boolean(a.src.search) !== Boolean(b.src.search))
                return a.src.search ? -1 : 1;
            if (Boolean(a.src.curatedStatic) !== Boolean(b.src.curatedStatic))
                return a.src.curatedStatic ? 1 : -1;
            return 0;
        });

        updateFooterOnly(exploreStore.get_n_items());
        pumpSearchQueue();
    };

    const maybeTriggerAutoLoad = (reason = 'scroll') => {
        if (ctx.destroyed || ctx.showingFavorites || ctx.rawItems.length >= 5000) return;
        const anyReadyForMore = [...ctx.cursors.values()].some(c => !c.loading && !c.exhausted && !c.failed);
        if (!anyReadyForMore) return;
        const now = Date.now();
        const vadjCur = exploreScroll.get_vadjustment();
        const max = Math.max(0, vadjCur.upper - vadjCur.page_size);
        const threshold = Math.max(0, max - Math.min(600, Math.max(260, vadjCur.page_size * 0.75)));
        if (reason === 'scroll') {
            if (now - ctx.lastAutoFetchMs < 650) return;
            if (max <= 0 || vadjCur.value < threshold) return;
        } else {
            if (ctx.autoSkipRounds >= ctx.MAX_AUTO_SKIP_ROUNDS) return;
            if (now - ctx.lastAutoFetchMs < 450) return;
            const underfilled = exploreStore.get_n_items() < 16;
            const nearBottom = max > 0 && vadjCur.value >= threshold && !ctx.isUserScrolling;
            if (!underfilled && !nearBottom) return;
            ctx.autoSkipRounds++;
        }
        ctx.lastAutoFetchMs = now;
        fetchNextPages(false);
    };

    const startFreshSearch = ctx.startFreshSearch = () => {
        ctx.searchGen++;
        ctx.searchFetchOrder = config.gallery_order || 'source';
        ctx.searchPendingQueue.length = 0;
        ctx.activeSearchWorkers = 0;
        ctx.searchHostActive.clear();
        if (ctx.searchTimer) {
            GLib.Source.remove(ctx.searchTimer);
            ctx.searchTimer = 0;
        }
        if (ctx.searchCancel) ctx.searchCancel.cancel();
        if (ctx.prefetchCancel) { ctx.prefetchCancel.cancel(); ctx.prefetchCancel = null; }
        if (ctx.batchFlushTimer) {
            GLib.Source.remove(ctx.batchFlushTimer);
            ctx.batchFlushTimer = 0;
        }
        if (ctx.deadPruneTimer) {
            GLib.Source.remove(ctx.deadPruneTimer);
            ctx.deadPruneTimer = 0;
        }
        ctx.pendingDeadPruneIds.clear();
        ctx.searchCancel = new Gio.Cancellable();
        memory.beginBrowseSession();
        ctx.rawItems.length = 0;
        ctx.pendingBatchItems.length = 0;
        ctx.seenIds.clear();
        ctx.displayedIds = [];
        ctx.displayedIdSet.clear();
        ctx.displayedUrlSet.clear();
        ctx.displayedHashSet.clear();
        ctx.cursors.clear();
        ctx.providerErrors.clear();
        ctx.wallhavenKeyNotice = false;
        ctx.autoSkipRounds = 0;
        if (config.behavior.history_enabled && config.query.trim()) {
            const q = config.query.trim();
            config.behavior.search_history = [q, ...config.behavior.search_history.filter(x => x !== q)].slice(0, 20);
            ctx.rebuildHistoryMenu();
            ctx.scheduleSave();
        }
        if (ctx.showingFavorites) {
            renderExploreGrid(true);
            return;
        }
        renderExploreGrid(true);
        fetchNextPages(false);
    };

    ctx.rebuildHistoryMenu = () => {
        let child;
        while ((child = historyListBox.get_first_child()) !== null) historyListBox.remove(child);
        if (!config.behavior.history_enabled || config.behavior.search_history.length === 0) return;
        historyListBox.append(new Gtk.Label({label: t('explore.recent_searches'), xalign: 0, css_classes: ['caption', 'dim-label']}));
        for (const q of config.behavior.search_history.slice(0, 8)) {
            const btn = makeIconButton('document-open-recent-symbolic', q, ['flat']);
            btn.connect('clicked', () => {
                toolsPopover.popdown();
                ctx.suppressSearchChanged = true;
                searchEntry.text = q;
                ctx.suppressSearchChanged = false;
                config.query = q;
                startFreshSearch();
            });
            historyListBox.append(btn);
        }
    };
    ctx.rebuildHistoryMenu();

    // Scroll-aware progressive loading & hardened infinite scroll (never fights up/down scroll!)
    const vadj = exploreScroll.get_vadjustment();
    vadj.connect('value-changed', () => {
        const val = vadj.value;
        const prev = ctx.lastScrollValue;
        ctx.lastScrollValue = val;
        if (ctx.destroyed) return;

        // Pause heavy background thumbnail encodes & defer offscreen binds during active flick-scrolling
        ctx.isUserScrolling = true;
        engine.setScrolling(true);
        if (ctx.prefetchCancel) { ctx.prefetchCancel.cancel(); ctx.prefetchCancel = null; }
        if (ctx.scrollIdleTimer) GLib.Source.remove(ctx.scrollIdleTimer);
        ctx.scrollIdleTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 75, () => {
            ctx.scrollIdleTimer = 0;
            ctx.isUserScrolling = false;
            engine.setScrolling(false);
            ctx.flushDeferredThumbBinds();
            ctx.flushDeadCardPrune();
            ctx.prefetchBelowViewport();
            maybeTriggerAutoLoad('scroll');
            return GLib.SOURCE_REMOVE;
        });

        if (ctx.showingFavorites) return;
        const now = Date.now();
        if (val <= prev + 1) return; // ONLY on genuine downward scroll
        ctx.autoSkipRounds = 0;
        if (now < ctx.suppressScrollUntilMs) return;
        maybeTriggerAutoLoad('scroll');
    });

    const runSearchImmediate = () => {
        if (ctx.searchTimer) {
            GLib.Source.remove(ctx.searchTimer);
            ctx.searchTimer = 0;
        }
        config.query = searchEntry.text.trim();
        ctx.scheduleSave();
        if (ctx.showingFavorites) {
            ctx.exploreDirtyWhileFav = true;
            renderExploreGrid(true);
        } else {
            startFreshSearch();
        }
    };
    searchEntry.connect('search-changed', () => {
        if (ctx.suppressSearchChanged) return;
        if (ctx.searchTimer) GLib.Source.remove(ctx.searchTimer);
        ctx.searchTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 220, () => {
            ctx.searchTimer = 0;
            runSearchImmediate();
            return GLib.SOURCE_REMOVE;
        });
    });
    searchEntry.connect('activate', runSearchImmediate);
    sortDrop.connect('notify::selected', () => {
        const entry = sortEntries[sortDrop.selected];
        if (!entry || config.gallery_order === entry[0]) return;
        config.gallery_order = entry[0];
        if (entry[0] === 'random')
            ctx.randomSeed = Math.floor(Math.random() * 1e9) || 1;
        saveConfig(config);
        ctx.syncCompatAndSummaries();
        // Pure client-side reorder of already-loaded items (never wipes/re-fetches new wallpapers)
        renderExploreGrid(true);
    });
    categoriesBtn.connect('clicked', () => openTopicsDialog(window, state));
    sourcesBtn.connect('clicked', () => openSourcesDialog(window, state));
    favToggle.connect('toggled', () => {
        if (ctx.suppressFavToggle) return;
        ctx.showingFavorites = favToggle.active;
        ctx.syncCompatAndSummaries();
        if (!ctx.showingFavorites && (ctx.exploreDirtyWhileFav || (ctx.rawItems.length === 0 && enabledSources(config).length > 0))) {
            ctx.exploreDirtyWhileFav = false;
            startFreshSearch();
        } else {
            renderExploreGrid(true);
        }
    });
    refreshKeepBtn.connect('clicked', () => {
        toolsPopover.popdown();
        ctx.autoSkipRounds = 0;
        fetchNextPages(true);
    });
    refreshAllBtn.connect('clicked', () => {
        toolsPopover.popdown();
        engine.clearSearchCache();
        startFreshSearch();
    });
    retryFailedBtn.connect('clicked', () => {
        ctx.autoSkipRounds = 0;
        fetchNextPages(true);
    });
    loadMoreBtn.connect('clicked', () => {
        ctx.autoSkipRounds = 0;
        ctx.suppressScrollUntilMs = Date.now() + 500;
        fetchNextPages(false);
    });

    return {
        explorePage, exploreStore, gridView, factory, factorySignals, searchEntry, favToggle,
        compatBar, compatLabel, sourcesBtn, categoriesBtn, whCatBox, whCatToggles,
        ratingSummaryBtn, contextRow, updateAlertBar,
    };
}
