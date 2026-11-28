// Full 5-tab Adwaita Preferences Gallery UI (Explore, Downloads, Filters, Settings).
// Pure GJS (GTK 4 + Libadwaita + Soup 3 + Gio + GdkPixbuf). Zero native binaries.
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import {createI18n} from '../i18n.js';
import {
    compatibilityNotes, defaultPolicy, enabledSources, policyAccepts,
    ratingLabel, sortWallpapers, sourceLabel, validateConfig,
} from './model.js';
import {GalleryEngine} from './providers.js';
import {
    applyWallpaper, cacheStats, canUndoWallpaper, clearSensitiveCache,
    clearThumbnailCache, defaultDownloadDir, exportDiagnostics,
    loadConfig, loadDownloads, loadQueue, loadWallhavenKey, logDiag,
    restoreTrashedFile, saveConfig, saveDownloads, saveQueue,
    trashFile, undoWallpaper,
} from './store.js';
import {APP_VERSION, openAboutDialog, openSourcesDialog, openTopicsDialog} from './dialogs.js';
import {openLightbox} from './lightbox.js';

const GALLERY_CSS = `
.duvar-gallery-grid { background-color: transparent; }
.duvar-gallery-grid > child,
.duvar-gallery-grid > child:hover,
.duvar-gallery-grid > child:active,
.duvar-gallery-grid > child:focus {
    padding: 5px;
    border-radius: 14px;
    background-color: transparent;
    outline: none;
    box-shadow: none;
}
flowbox.duvar-clean-flow > flowboxchild,
flowbox.duvar-clean-flow > flowboxchild:hover,
flowbox.duvar-clean-flow > flowboxchild:active,
flowbox.duvar-clean-flow > flowboxchild:focus {
    background-color: transparent;
    box-shadow: none;
    outline: none;
    padding: 0;
    margin: 0;
}
.duvar-card {
    border-radius: 12px;
    background-color: var(--card-bg-color, alpha(currentColor, 0.05));
    border: 1px solid alpha(currentColor, 0.08);
    padding: 6px;
    transition: border-color 160ms ease, background-color 160ms ease;
}
.duvar-card:hover {
    border-color: alpha(var(--accent-bg-color, currentColor), 0.34);
    background-color: var(--card-bg-color, alpha(currentColor, 0.07));
}
.duvar-thumb-frame {
    border-radius: 9px;
    background-color: alpha(currentColor, 0.07);
}
.duvar-card-badge {
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 0.76em;
    font-weight: 700;
}
.duvar-card-osd-btn {
    min-width: 30px;
    min-height: 30px;
    padding: 0;
}
.duvar-fav-active { color: #f6d32d; }
.duvar-card-title { font-weight: 600; font-size: 0.92em; }
.duvar-card-sub { font-size: 0.78em; }
.duvar-card-apply-btn {
    min-height: 29px;
    padding: 2px 5px;
    font-size: 0.78em;
    font-weight: 600;
}
.duvar-toolbar-row { margin-bottom: 4px; }
.duvar-toolbar-row > button,
.duvar-toolbar-row > togglebutton,
.duvar-toolbar-row > menubutton > togglebutton,
.duvar-toolbar-row > dropdown > button { min-height: 34px; }
.duvar-compat-note {
    border-radius: 10px;
    padding: 8px 12px;
    background-color: alpha(currentColor, 0.06);
}
.duvar-lightbox-canvas { background-color: alpha(#000000, 0.16); }
.duvar-lightbox-bottom {
    padding: 8px 14px 10px 14px;
    border-top: 1px solid alpha(currentColor, 0.09);
}
.duvar-action-btn {
    min-height: 34px;
    padding: 0 12px;
    border-radius: 9px;
    font-weight: 600;
    font-size: 0.88em;
}
.duvar-icon-btn { min-width: 34px; min-height: 34px; padding: 0; }
.duvar-nav-btn { min-width: 38px; min-height: 38px; opacity: 0.78; }
.duvar-nav-btn:hover { opacity: 1.0; }
.duvar-checkerboard {
    background-image: repeating-linear-gradient(45deg, alpha(currentColor, 0.09) 0px, alpha(currentColor, 0.09) 10px, transparent 10px, transparent 20px);
}
`;

const WallpaperRow = GObject.registerClass({
    GTypeName: 'DuvarWallpaperRow',
}, class WallpaperRow extends GObject.Object {
    _init(item) {
        super._init();
        this.item = item;
    }
});

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function populateGallery(window, settings, extPath) {
    const i18n = createI18n(extPath, settings);
    const t = (key, vars) => i18n.t(key, vars);
    window.search_enabled = false;
    const engine = new GalleryEngine();
    const config = loadConfig();

    const provider = new Gtk.CssProvider();
    provider.load_from_string(GALLERY_CSS);
    const display = window.get_display() ?? Gdk.Display.get_default();
    if (display)
        Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    let destroyed = false;
    let searchCancel = null;
    let saveTimer = 0;
    let searchTimer = 0;
    let randomSeed = Math.floor(Math.random() * 1e9) || 1;
    let showingFavorites = false;

    const rawItems = [];
    const seenIds = new Set();
    const cursors = new Map();
    let downloads = loadDownloads();
    let queue = loadQueue();
    const activeDownloads = new Map(); // id -> Gio.Cancellable

    const state = {
        t,
        i18n,
        config,
        settings,
        engine,
        wallhavenKey: '',
        toast: msg => {
            if (!destroyed) window.add_toast(new Adw.Toast({title: String(msg), timeout: 3}));
        },
        isFavorite: id => config.favorites.some(f => f.id === id),
        findDownloaded: id => downloads.find(d => d.item?.id === id && GLib.file_test(d.path, GLib.FileTest.IS_REGULAR)) ?? null,
        toggleFavorite(item) {
            const idx = config.favorites.findIndex(f => f.id === item.id);
            let added = false;
            if (idx >= 0) {
                config.favorites.splice(idx, 1);
            } else {
                config.favorites.unshift(item);
                if (config.favorites.length > 128) config.favorites.length = 128;
                added = true;
            }
            scheduleSave();
            if (showingFavorites) renderExploreGrid();
            return added;
        },
        removeDownloadRecord(itemId) {
            downloads = downloads.filter(d => d.item?.id !== itemId);
            saveDownloads(downloads);
            renderDownloads();
        },
        restoreDownloadRecord(rec) {
            if (!downloads.some(d => d.item?.id === rec.item?.id)) {
                downloads.unshift(rec);
                saveDownloads(downloads);
                renderDownloads();
            }
        },
        enqueueDownload(item, applyTarget) {
            if (activeDownloads.has(item.id)) return;
            const job = {
                id: `${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
                item,
                target: applyTarget,
                status: 'downloading',
                error: '',
                created_at: Math.floor(Date.now() / 1000),
            };
            queue.unshift(job);
            if (queue.length > 64) queue.length = 64;
            saveQueue(queue);
            renderQueue();

            const cancel = new Gio.Cancellable();
            activeDownloads.set(item.id, cancel);
            const destDir = config.download_directory || defaultDownloadDir();
            engine.downloadWallpaper(item, destDir, cancel).then(res => {
                activeDownloads.delete(item.id);
                job.status = 'done';
                job.path = res.path;
                saveQueue(queue);
                const enriched = {
                    ...item,
                    width: res.width || item.width,
                    height: res.height || item.height,
                };
                downloads = downloads.filter(d => d.item?.id !== item.id);
                downloads.unshift({
                    item: enriched,
                    path: res.path,
                    width: res.width,
                    height: res.height,
                    bytes: res.bytes,
                    downloaded_at: Math.floor(Date.now() / 1000),
                });
                saveDownloads(downloads);
                renderDownloads();
                renderQueue();
                if (applyTarget) {
                    applyWallpaper(res.uri, applyTarget);
                    state.refreshUndoState();
                    const key = applyTarget === 'light' ? 'lightbox.toast_light_set'
                        : applyTarget === 'dark' ? 'lightbox.toast_dark_set' : 'lightbox.toast_both_set';
                    state.toast(t(key));
                }
            }).catch(err => {
                activeDownloads.delete(item.id);
                job.status = cancel.is_cancelled() ? 'cancelled' : 'failed';
                job.error = String(err?.message || err);
                saveQueue(queue);
                renderQueue();
                if (!cancel.is_cancelled())
                    state.toast(`${t('common.failed')}: ${job.error}`);
            });
        },
        onConfigChanged(reloadExplore = false) {
            scheduleSave();
            syncCompatAndSummaries();
            if (reloadExplore) {
                if (showingFavorites) renderExploreGrid();
                else startFreshSearch();
            }
        },
        searchByTag(tag) {
            searchEntry.text = tag;
            showingFavorites = false;
            favToggle.active = false;
            window.set_visible_page(explorePage);
            startFreshSearch();
        },
        refreshUndoState: () => {},
    };

    loadWallhavenKey().then(k => { state.wallhavenKey = k; }).catch(() => {});

    const scheduleSave = () => {
        if (saveTimer) GLib.Source.remove(saveTimer);
        saveTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            saveTimer = 0;
            saveConfig(config);
            return GLib.SOURCE_REMOVE;
        });
    };

    // =========================================================================
    // 1. EXPLORE TAB
    // =========================================================================
    const explorePage = new Adw.PreferencesPage({
        name: 'explore',
        title: t('tabs.explore'),
        icon_name: 'image-x-generic-symbolic',
    });
    const exploreGroup = new Adw.PreferencesGroup();
    const exploreRoot = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 10,
        hexpand: true,
        vexpand: true,
    });

    // Top search + sort + categories + favorites + tools toolbar
    const toolbarRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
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
    const categoriesBtn = new Gtk.Button({
        label: t('common.categories'),
    });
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
    const refreshKeepBtn = new Gtk.Button({label: t('explore.refresh_keep'), css_classes: ['flat']});
    const refreshAllBtn = new Gtk.Button({label: t('common.refresh'), css_classes: ['flat']});
    const historyListBox = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 2});
    toolsBox.append(refreshKeepBtn);
    toolsBox.append(refreshAllBtn);
    toolsBox.append(new Gtk.Separator());
    toolsBox.append(historyListBox);
    toolsPopover.set_child(toolsBox);
    toolsBtn.set_popover(toolsPopover);

    for (const w of [searchEntry, sortDrop, categoriesBtn, favToggle, toolsBtn])
        toolbarRow.append(w);
    exploreRoot.append(toolbarRow);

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
    const exploreStore = new Gio.ListStore({item_type: WallpaperRow.$gtype});
    const selectionModel = new Gtk.NoSelection({model: exploreStore});
    const factory = new Gtk.SignalListItemFactory();

    factory.connect('setup', (_f, listItem) => {
        const card = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
            css_classes: ['duvar-card'],
        });
        const aspect = new Gtk.AspectFrame({
            ratio: 16 / 9,
            obey_child: false,
            hexpand: true,
            css_classes: ['duvar-thumb-frame'],
        });
        const ov = new Gtk.Overlay();
        const pic = new Gtk.Picture({
            content_fit: Gtk.ContentFit.COVER,
            can_shrink: true,
            hexpand: true,
            vexpand: true,
            height_request: 138,
        });
        ov.set_child(pic);

        const badge = new Gtk.Label({
            halign: Gtk.Align.START,
            valign: Gtk.Align.START,
            margin_top: 6,
            margin_start: 6,
            css_classes: ['osd', 'duvar-card-badge'],
        });
        ov.add_overlay(badge);

        const fav = new Gtk.ToggleButton({
            icon_name: 'non-starred-symbolic',
            halign: Gtk.Align.END,
            valign: Gtk.Align.START,
            margin_top: 5,
            margin_end: 5,
            css_classes: ['osd', 'circular', 'duvar-card-osd-btn'],
        });
        ov.add_overlay(fav);
        aspect.set_child(ov);

        const titleLbl = new Gtk.Label({
            xalign: 0,
            ellipsize: 3, // Pango.EllipsizeMode.END
            single_line_mode: true,
            css_classes: ['duvar-card-title'],
        });
        const subLbl = new Gtk.Label({
            xalign: 0,
            ellipsize: 3,
            single_line_mode: true,
            css_classes: ['dim-label', 'duvar-card-sub'],
        });

        const btnBar = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            homogeneous: true,
            css_classes: ['linked'],
        });
        const lightBtn = new Gtk.Button({
            label: t('common.apply_light_short'),
            tooltip_text: t('common.apply_light'),
            css_classes: ['duvar-card-apply-btn'],
        });
        const darkBtn = new Gtk.Button({
            label: t('common.apply_dark_short'),
            tooltip_text: t('common.apply_dark'),
            css_classes: ['duvar-card-apply-btn'],
        });
        btnBar.append(lightBtn);
        btnBar.append(darkBtn);

        card.append(aspect);
        card.append(titleLbl);
        card.append(subLbl);
        card.append(btnBar);
        listItem.set_child(card);

        listItem._refs = {pic, badge, fav, titleLbl, subLbl, lightBtn, darkBtn, cancel: null, item: null, syncingFav: false};

        fav.connect('toggled', () => {
            const refs = listItem._refs;
            if (refs.syncingFav || !refs.item) return;
            const added = state.toggleFavorite(refs.item);
            fav.icon_name = added ? 'starred-symbolic' : 'non-starred-symbolic';
            if (added) fav.add_css_class('duvar-fav-active');
            else fav.remove_css_class('duvar-fav-active');
        });
        const applyTarget = target => {
            const item = listItem._refs.item;
            if (!item) return;
            const dl = state.findDownloaded(item.id);
            const localUri = item.local ? item.image : dl ? Gio.File.new_for_path(dl.path).get_uri() : null;
            if (localUri) {
                applyWallpaper(localUri, target);
                state.refreshUndoState();
                state.toast(t(target === 'light' ? 'lightbox.toast_light_set' : 'lightbox.toast_dark_set'));
            } else {
                state.enqueueDownload(item, target);
                state.toast(t('common.downloading'));
            }
        };
        lightBtn.connect('clicked', () => applyTarget('light'));
        darkBtn.connect('clicked', () => applyTarget('dark'));
    });

    factory.connect('bind', (_f, listItem) => {
        const refs = listItem._refs;
        if (refs.cancel) {
            refs.cancel.cancel();
            refs.cancel = null;
        }
        const rowObj = listItem.get_item();
        const item = rowObj?.item;
        refs.item = item;
        if (!item) return;

        refs.titleLbl.label = item.title || item.provider || 'Duvar';
        const dims = item.width > 0 && item.height > 0 ? `${item.width} × ${item.height}` : '';
        refs.subLbl.label = dims ? `${item.provider} · ${dims}` : item.provider;
        const rLbl = ratingLabel(item.rating, t);
        refs.badge.label = dims ? `${dims} · ${rLbl}` : rLbl;

        const isFav = state.isFavorite(item.id);
        refs.syncingFav = true;
        refs.fav.active = isFav;
        refs.fav.icon_name = isFav ? 'starred-symbolic' : 'non-starred-symbolic';
        if (isFav) refs.fav.add_css_class('duvar-fav-active');
        else refs.fav.remove_css_class('duvar-fav-active');
        refs.syncingFav = false;

        const cached = engine.getCachedTexture(item.id);
        if (cached) {
            refs.pic.set_paintable(cached);
        } else {
            refs.pic.set_paintable(null);
            const cancel = refs.cancel = new Gio.Cancellable();
            engine.loadThumbnail(item, cancel).then(tex => {
                if (destroyed || cancel.is_cancelled() || refs.item?.id !== item.id) return;
                refs.pic.set_paintable(tex);
            }).catch(() => {});
        }
    });

    factory.connect('unbind', (_f, listItem) => {
        const refs = listItem._refs;
        if (refs?.cancel) {
            refs.cancel.cancel();
            refs.cancel = null;
        }
        if (refs) refs.item = null;
    });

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
        const currentList = currentVisibleExploreItems();
        if (pos < currentList.length)
            openLightbox(window, state, currentList, pos);
    });

    const exploreScroll = new Gtk.ScrolledWindow({
        hexpand: true,
        vexpand: true,
        min_content_height: 520,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
    });
    exploreScroll.set_child(gridView);

    const emptyExplore = new Adw.StatusPage({
        icon_name: 'image-missing-symbolic',
        title: t('explore.no_results'),
        visible: false,
        vexpand: true,
    });

    exploreRoot.append(exploreScroll);
    exploreRoot.append(emptyExplore);

    // Bottom status + load more bar
    const footerRow = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 10});
    const statusLabel = new Gtk.Label({xalign: 0, hexpand: true, css_classes: ['dim-label', 'caption']});
    const loadMoreBtn = new Gtk.Button({label: t('explore.load_more'), visible: false, css_classes: ['pill']});
    footerRow.append(statusLabel);
    footerRow.append(loadMoreBtn);
    exploreRoot.append(footerRow);

    exploreGroup.add(exploreRoot);
    explorePage.add(exploreGroup);
    // Widen Explore page's internal AdwClamp so 4 wallpaper columns fill wide windows cleanly
    const widenClamp = widget => {
        if (!widget) return;
        if (widget instanceof Adw.Clamp) {
            widget.maximum_size = 1600;
            widget.tightening_threshold = 1200;
        }
        for (let c = widget.get_first_child(); c; c = c.get_next_sibling())
            widenClamp(c);
    };
    widenClamp(explorePage);

    const currentVisibleExploreItems = () => {
        const base = showingFavorites
            ? config.favorites.filter(f => {
                if (!policyAccepts(config.policy, f)) return false;
                const q = config.query.trim().toLowerCase();
                if (!q) return true;
                return (f.title || '').toLowerCase().includes(q) ||
                    (f.provider || '').toLowerCase().includes(q) ||
                    (f.tags || []).some(tg => tg.toLowerCase().includes(q));
            })
            : rawItems.filter(item => policyAccepts(config.policy, item));
        return sortWallpapers(base, config.gallery_order, randomSeed);
    };

    const renderExploreGrid = (resetScroll = false) => {
        const list = currentVisibleExploreItems();
        const count = list.length;
        exploreStore.splice(0, exploreStore.get_n_items(), list.map(item => new WallpaperRow(item)));
        exploreScroll.visible = count > 0;
        emptyExplore.visible = count === 0;
        if (count === 0)
            emptyExplore.title = showingFavorites ? t('explore.no_favorites') : t('explore.no_results');
        if (resetScroll)
            exploreScroll.get_vadjustment().value = 0;

        const activeCount = enabledSources(config).length;
        const anyLoading = [...cursors.values()].some(c => c.loading);
        const anyMore = !showingFavorites && [...cursors.values()].some(c => !c.exhausted && !c.failed);
        const stateText = anyLoading ? t('common.downloading') : anyMore ? t('explore.load_more') : t('explore.all_loaded');
        statusLabel.label = t('explore.status_line', {count, state: stateText, sources: activeCount});
        loadMoreBtn.visible = anyMore && !anyLoading && count > 0;
    };

    const fetchNextPages = (retryFailed = false) => {
        if (showingFavorites || destroyed) return;
        const sources = enabledSources(config);
        if (sources.length === 0) {
            renderExploreGrid();
            return;
        }
        const cancel = searchCancel;
        for (const src of sources) {
            let cur = cursors.get(src.id);
            if (!cur) {
                cur = {page: 0, loading: false, exhausted: false, failed: false};
                cursors.set(src.id, cur);
            }
            if (cur.loading || cur.exhausted) continue;
            if (cur.failed && !retryFailed) continue;
            cur.loading = true;
            cur.failed = false;
            const nextPage = cur.page + 1;
            engine.search(src.id, config, nextPage, state.wallhavenKey, cancel).then(batch => {
                if (destroyed || cancel !== searchCancel || cancel.is_cancelled()) return;
                cur.loading = false;
                cur.page = nextPage;
                cur.exhausted = !batch.hasMore;
                let added = false;
                for (const item of batch.items) {
                    if (!seenIds.has(item.id) && rawItems.length < 5000) {
                        seenIds.add(item.id);
                        rawItems.push(item);
                        added = true;
                    }
                }
                if (added || rawItems.length === 0) renderExploreGrid(false);
                else renderExploreGrid(false);
            }).catch(err => {
                if (destroyed || cancel !== searchCancel || cancel.is_cancelled()) return;
                cur.loading = false;
                cur.failed = true;
                logDiag('search', src.id, err?.message || err);
                renderExploreGrid(false);
            });
        }
        renderExploreGrid(false);
    };

    const startFreshSearch = () => {
        if (searchCancel) searchCancel.cancel();
        searchCancel = new Gio.Cancellable();
        rawItems.length = 0;
        seenIds.clear();
        cursors.clear();
        if (config.behavior.history_enabled && config.query.trim()) {
            const q = config.query.trim();
            config.behavior.search_history = [q, ...config.behavior.search_history.filter(x => x !== q)].slice(0, 20);
            rebuildHistoryMenu();
            scheduleSave();
        }
        if (showingFavorites) {
            renderExploreGrid(true);
            return;
        }
        renderExploreGrid(true);
        fetchNextPages(false);
    };

    const rebuildHistoryMenu = () => {
        let child;
        while ((child = historyListBox.get_first_child()) !== null) historyListBox.remove(child);
        if (!config.behavior.history_enabled || config.behavior.search_history.length === 0) return;
        historyListBox.append(new Gtk.Label({label: t('explore.recent_searches'), xalign: 0, css_classes: ['caption', 'dim-label']}));
        for (const q of config.behavior.search_history.slice(0, 8)) {
            const btn = new Gtk.Button({label: q, css_classes: ['flat']});
            btn.connect('clicked', () => {
                toolsPopover.popdown();
                searchEntry.text = q;
                config.query = q;
                startFreshSearch();
            });
            historyListBox.append(btn);
        }
    };
    rebuildHistoryMenu();

    // Infinite scroll at 85%
    const vadj = exploreScroll.get_vadjustment();
    vadj.connect('value-changed', () => {
        if (showingFavorites) return;
        const max = vadj.upper - vadj.page_size;
        if (max > 120 && vadj.value >= max * 0.85)
            fetchNextPages(false);
    });

    searchEntry.connect('search-changed', () => {
        if (searchTimer) GLib.Source.remove(searchTimer);
        searchTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 320, () => {
            searchTimer = 0;
            config.query = searchEntry.text.trim();
            scheduleSave();
            if (showingFavorites) renderExploreGrid(true);
            else startFreshSearch();
            return GLib.SOURCE_REMOVE;
        });
    });
    sortDrop.connect('notify::selected', () => {
        const entry = sortEntries[sortDrop.selected];
        if (!entry || config.gallery_order === entry[0]) return;
        config.gallery_order = entry[0];
        if (entry[0] === 'random') randomSeed = Math.floor(Math.random() * 1e9) || 1;
        saveConfig(config);
        syncCompatAndSummaries();
        renderExploreGrid(true);
    });
    categoriesBtn.connect('clicked', () => openTopicsDialog(window, state));
    favToggle.connect('toggled', () => {
        showingFavorites = favToggle.active;
        syncCompatAndSummaries();
        renderExploreGrid(true);
    });
    refreshKeepBtn.connect('clicked', () => { toolsPopover.popdown(); fetchNextPages(true); });
    refreshAllBtn.connect('clicked', () => { toolsPopover.popdown(); startFreshSearch(); });
    loadMoreBtn.connect('clicked', () => fetchNextPages(false));

    // =========================================================================
    // 2. DOWNLOADS TAB
    // =========================================================================
    const downloadsPage = new Adw.PreferencesPage({
        name: 'downloads',
        title: t('tabs.downloads'),
        icon_name: 'folder-download-symbolic',
    });
    const dlGroup = new Adw.PreferencesGroup({
        title: t('downloads.title'),
        description: t('downloads.subtitle'),
    });
    const dlSearchRow = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8, margin_bottom: 8});
    const dlSearch = new Gtk.SearchEntry({placeholder_text: t('explore.search_placeholder'), hexpand: true});
    const dlRefreshBtn = new Gtk.Button({
        icon_name: 'view-refresh-symbolic',
        tooltip_text: t('downloads.refresh_downloads'),
    });
    dlSearchRow.append(dlSearch);
    dlSearchRow.append(dlRefreshBtn);
    dlGroup.add(dlSearchRow);

    const dlListBox = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
    dlGroup.add(dlListBox);
    downloadsPage.add(dlGroup);

    const queueGroup = new Adw.PreferencesGroup({title: t('downloads.queue_title')});
    const queueActions = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
    const qClearBtn = new Gtk.Button({label: t('downloads.clear_completed'), css_classes: ['flat']});
    const qCancelBtn = new Gtk.Button({label: t('downloads.cancel_all'), css_classes: ['flat', 'destructive-action']});
    queueActions.append(qClearBtn);
    queueActions.append(qCancelBtn);
    queueGroup.set_header_suffix(queueActions);
    const queueListBox = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
    queueGroup.add(queueListBox);
    downloadsPage.add(queueGroup);

    const renderDownloads = () => {
        let child;
        while ((child = dlListBox.get_first_child()) !== null) dlListBox.remove(child);
        const q = dlSearch.text.trim().toLowerCase();
        const valid = downloads.filter(d => {
            if (!d?.path || !GLib.file_test(d.path, GLib.FileTest.IS_REGULAR)) return false;
            if (!policyAccepts(config.policy, d.item)) return false;
            if (!q) return true;
            return (d.item.title || '').toLowerCase().includes(q) ||
                (d.item.provider || '').toLowerCase().includes(q);
        });
        if (valid.length === 0) {
            dlListBox.append(new Adw.ActionRow({
                title: GLib.markup_escape_text(t('downloads.empty'), -1),
                sensitive: false,
            }));
            return;
        }
        const dlItems = valid.map(d => ({
            ...d.item,
            image: Gio.File.new_for_path(d.path).get_uri(),
            thumbnail: Gio.File.new_for_path(d.path).get_uri(),
            local: true,
        }));
        valid.forEach((rec, idx) => {
            const dims = rec.width > 0 && rec.height > 0 ? `${rec.width} × ${rec.height}` : '';
            const row = new Adw.ActionRow({
                title: GLib.markup_escape_text(rec.item.title || GLib.path_get_basename(rec.path), -1),
                subtitle: GLib.markup_escape_text([rec.item.provider, dims, formatBytes(rec.bytes || 0)].filter(Boolean).join(' · '), -1),
                activatable: true,
            });
            row.connect('activated', () => openLightbox(window, state, dlItems, idx));

            const suffix = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 4, valign: Gtk.Align.CENTER});
            const btnLight = new Gtk.Button({
                icon_name: 'weather-clear-symbolic',
                tooltip_text: t('common.apply_light'),
                css_classes: ['flat'],
            });
            const btnDark = new Gtk.Button({
                icon_name: 'weather-clear-night-symbolic',
                tooltip_text: t('common.apply_dark'),
                css_classes: ['flat'],
            });
            const btnTrash = new Gtk.Button({
                icon_name: 'user-trash-symbolic',
                tooltip_text: t('common.trash'),
                css_classes: ['flat'],
            });
            const uri = Gio.File.new_for_path(rec.path).get_uri();
            btnLight.connect('clicked', () => {
                applyWallpaper(uri, 'light');
                state.refreshUndoState();
                state.toast(t('lightbox.toast_light_set'));
            });
            btnDark.connect('clicked', () => {
                applyWallpaper(uri, 'dark');
                state.refreshUndoState();
                state.toast(t('lightbox.toast_dark_set'));
            });
            btnTrash.connect('clicked', () => {
                try {
                    const token = trashFile(rec.path);
                    state.removeDownloadRecord(rec.item.id);
                    const undoT = new Adw.Toast({
                        title: t('lightbox.toast_trashed'),
                        button_label: t('common.undo'),
                        timeout: 6,
                    });
                    undoT.connect('button-clicked', () => {
                        try {
                            restoreTrashedFile(token);
                            state.restoreDownloadRecord(rec);
                            state.toast(t('lightbox.toast_restored'));
                        } catch (e) { state.toast(e.message); }
                    });
                    window.add_toast(undoT);
                } catch (e) { state.toast(e.message); }
            });
            for (const b of [btnLight, btnDark, btnTrash]) suffix.append(b);
            row.add_suffix(suffix);
            dlListBox.append(row);
        });
    };

    const renderQueue = () => {
        let child;
        while ((child = queueListBox.get_first_child()) !== null) queueListBox.remove(child);
        if (queue.length === 0) {
            queueListBox.append(new Adw.ActionRow({title: '—', sensitive: false}));
            return;
        }
        for (const job of queue.slice(0, 16)) {
            const row = new Adw.ActionRow({
                title: GLib.markup_escape_text(job.item?.title || job.id, -1),
                subtitle: GLib.markup_escape_text(job.error ? `${job.status} · ${job.error}` : job.status, -1),
            });
            queueListBox.append(row);
        }
    };

    dlSearch.connect('search-changed', renderDownloads);
    dlRefreshBtn.connect('clicked', () => { downloads = loadDownloads(); renderDownloads(); });
    qClearBtn.connect('clicked', () => {
        queue = queue.filter(j => j.status === 'downloading');
        saveQueue(queue);
        renderQueue();
    });
    qCancelBtn.connect('clicked', () => {
        for (const cancel of activeDownloads.values()) cancel.cancel();
        activeDownloads.clear();
        renderQueue();
    });
    renderDownloads();
    renderQueue();

    // =========================================================================
    // 3. FILTERS TAB
    // =========================================================================
    const filtersPage = new Adw.PreferencesPage({
        name: 'filters',
        title: t('tabs.filters'),
        icon_name: 'funnel-symbolic',
    });

    const compatGroup = new Adw.PreferencesGroup({title: t('filters.source_compat')});
    const compatRowsBox = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
    compatGroup.add(compatRowsBox);
    filtersPage.add(compatGroup);

    const permGroup = new Adw.PreferencesGroup({
        title: t('filters.permissions_title'),
        description: t('filters.permissions_desc'),
    });
    const mkPolicySwitch = (titleKey, descKey, field) => {
        const row = new Adw.SwitchRow({
            title: t(titleKey),
            subtitle: t(descKey),
            active: Boolean(config.policy[field]),
        });
        row.connect('notify::active', () => {
            config.policy[field] = row.active;
            state.onConfigChanged(true);
            renderDownloads();
        });
        permGroup.add(row);
        return row;
    };
    const sfwRow = mkPolicySwitch('filters.sfw_title', 'filters.sfw_desc', 'safe');
    const sketchyRow = mkPolicySwitch('filters.questionable_title', 'filters.questionable_desc', 'sketchy');
    const explicitRow = mkPolicySwitch('filters.explicit_title', 'filters.explicit_desc', 'adult');
    const unknownRow = mkPolicySwitch('filters.unknown_title', 'filters.unknown_desc', 'unknown');
    const remSensRow = new Adw.SwitchRow({
        title: t('filters.remember_sensitive_title'),
        subtitle: t('filters.remember_sensitive_desc'),
        active: Boolean(config.remember_sensitive),
    });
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
    resRow.connect('notify::selected', () => {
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
    orientRow.connect('notify::selected', () => {
        const p = orientPresets[orientRow.selected];
        if (!p) return;
        config.policy.orientation = p[0];
        state.onConfigChanged(true);
    });
    specsGroup.add(orientRow);

    const fmtToggles = [];
    for (const fmt of ['jpg', 'png', 'webp']) {
        const r = new Adw.SwitchRow({
            title: `${t('filters.formats')} · ${fmt.toUpperCase()}`,
            active: config.policy.formats.includes(fmt),
        });
        r.connect('notify::active', () => {
            const set = new Set(config.policy.formats);
            if (r.active) set.add(fmt);
            else set.delete(fmt);
            config.policy.formats = [...set].sort();
            state.onConfigChanged(true);
        });
        specsGroup.add(r);
        fmtToggles.push([fmt, r]);
    }
    filtersPage.add(specsGroup);

    const tagsGroup = new Adw.PreferencesGroup({title: t('filters.tag_rules')});
    const incEntry = new Adw.EntryRow({title: t('filters.include_tags_label'), text: config.policy.include_tags || ''});
    incEntry.connect('changed', () => {
        config.policy.include_tags = incEntry.text;
        config.policy.include_enabled = incEntry.text.trim().length > 0;
        state.onConfigChanged(true);
    });
    const excEntry = new Adw.EntryRow({title: t('filters.exclude_tags_label'), text: config.policy.exclude_tags || ''});
    excEntry.connect('changed', () => {
        config.policy.exclude_tags = excEntry.text;
        config.policy.exclude_enabled = excEntry.text.trim().length > 0;
        state.onConfigChanged(true);
    });
    const resetSafeBtn = new Adw.ButtonRow({
        title: t('filters.reset_safe'),
        start_icon_name: 'edit-undo-symbolic',
    });
    resetSafeBtn.connect('activated', () => {
        config.policy = defaultPolicy();
        sfwRow.active = true;
        sketchyRow.active = false;
        explicitRow.active = false;
        unknownRow.active = false;
        resRow.selected = 0;
        orientRow.selected = 0;
        incEntry.text = '';
        excEntry.text = '';
        for (const [, r] of fmtToggles) r.active = false;
        state.onConfigChanged(true);
        renderDownloads();
    });
    tagsGroup.add(incEntry);
    tagsGroup.add(excEntry);
    tagsGroup.add(resetSafeBtn);
    filtersPage.add(tagsGroup);

    // =========================================================================
    // 4. SETTINGS TAB
    // =========================================================================
    const settingsPage = new Adw.PreferencesPage({
        name: 'settings',
        title: t('tabs.settings'),
        icon_name: 'emblem-system-symbolic',
    });

    // Collections
    const colGroup = new Adw.PreferencesGroup({title: t('settings.group_collections')});
    const sourcesRow = new Adw.ActionRow({title: t('settings.sources_row')});
    const openSourcesBtn = new Gtk.Button({label: t('settings.sources_row'), valign: Gtk.Align.CENTER});
    openSourcesBtn.connect('clicked', () => openSourcesDialog(window, state));
    sourcesRow.add_suffix(openSourcesBtn);
    colGroup.add(sourcesRow);
    settingsPage.add(colGroup);

    // Files & Wallpaper
    const filesGroup = new Adw.PreferencesGroup({title: t('settings.group_files')});
    const addFolderRow = (titleKey, field, fallbackPath) => {
        const row = new Adw.ActionRow({
            title: t(titleKey),
            subtitle: GLib.markup_escape_text(config[field] || fallbackPath || t('settings.not_set'), -1),
        });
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
                        state.onConfigChanged(field === 'local_directory');
                    }
                } catch {}
            });
        });
        row.add_suffix(pickBtn);
        filesGroup.add(row);
    };
    addFolderRow('settings.download_dir', 'download_directory', defaultDownloadDir());
    addFolderRow('settings.local_dir', 'local_directory', '');

    const undoRow = new Adw.ActionRow({
        title: t('settings.undo_last'),
        subtitle: t('settings.undo_last_desc'),
    });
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

    // Appearance & Privacy (Language + Checkerboard + History)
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
    histRow.connect('notify::active', () => {
        config.behavior.history_enabled = histRow.active;
        if (!histRow.active) config.behavior.search_history = [];
        rebuildHistoryMenu();
        state.onConfigChanged(false);
    });
    appGroup.add(histRow);
    settingsPage.add(appGroup);

    // Cache & Maintenance
    const cacheGroup = new Adw.PreferencesGroup({
        title: t('settings.group_cache'),
        description: t('settings.cache_desc'),
    });
    const cacheExp = new Adw.ExpanderRow({title: t('settings.cache_manage')});
    const updateCacheSubtitle = () => {
        const st = cacheStats();
        cacheExp.subtitle = `${formatBytes(st.bytes)} · ${st.thumbnails} / ${st.originals}`;
    };
    updateCacheSubtitle();

    const clearThumbsRow = new Adw.ButtonRow({title: t('settings.clear_thumbs')});
    clearThumbsRow.connect('activated', () => {
        clearThumbnailCache();
        updateCacheSubtitle();
        state.toast(t('common.done'));
    });
    const clearSensRow = new Adw.ButtonRow({title: t('settings.clear_sensitive')});
    clearSensRow.connect('activated', () => {
        clearSensitiveCache();
        updateCacheSubtitle();
        state.toast(t('common.done'));
    });
    const exportDiagRow = new Adw.ActionRow({
        title: t('settings.export_diag'),
        subtitle: t('settings.export_diag_desc'),
        activatable: true,
    });
    exportDiagRow.add_suffix(new Gtk.Image({icon_name: 'document-save-symbolic'}));
    exportDiagRow.connect('activated', () => {
        const dest = GLib.build_filenamev([GLib.get_home_dir(), `duvar-diagnostics-${Date.now()}.json`]);
        try {
            exportDiagnostics(dest);
            state.toast(dest);
        } catch (e) { state.toast(e.message); }
    });
    const shortcutsRow = new Adw.ActionRow({
        title: t('settings.shortcuts_title'),
        subtitle: GLib.markup_escape_text(t('settings.shortcuts_desc'), -1),
    });
    for (const r of [clearThumbsRow, clearSensRow, exportDiagRow, shortcutsRow]) cacheExp.add_row(r);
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

    // =========================================================================
    // Compatibility & Summaries sync
    // =========================================================================
    const syncCompatAndSummaries = () => {
        const notes = compatibilityNotes(config, t);
        compatBar.visible = !showingFavorites && notes.length > 0;
        compatLabel.label = notes.join(' · ');

        let child;
        while ((child = compatRowsBox.get_first_child()) !== null) compatRowsBox.remove(child);
        compatGroup.visible = notes.length > 0;
        for (const note of notes) {
            const r = new Adw.ActionRow({title: GLib.markup_escape_text(note, -1)});
            r.add_prefix(new Gtk.Image({icon_name: 'dialog-information-symbolic'}));
            compatRowsBox.append(r);
        }

        const active = enabledSources(config).map(s => sourceLabel(s, t));
        sourcesRow.subtitle = GLib.markup_escape_text(
            active.length === 0 ? t('explore.no_sources') : `${active.length} · ${active.join(', ')}`,
            -1
        );
    };

    // Add all 4 gallery pages to PreferencesWindow
    window.add(explorePage);
    window.add(downloadsPage);
    window.add(filtersPage);
    window.add(settingsPage);

    // Keyboard shortcuts: Ctrl+F search, Ctrl+1..5 tabs
    const winKeys = new Gtk.EventControllerKey();
    winKeys.connect('key-pressed', (_c, keyval, _keycode, mod) => {
        if (!(mod & Gdk.ModifierType.CONTROL_MASK)) return false;
        if (keyval === Gdk.KEY_f || keyval === Gdk.KEY_F) {
            window.set_visible_page(explorePage);
            searchEntry.grab_focus();
            return true;
        }
        const pages = [explorePage, downloadsPage, filtersPage, settingsPage];
        const idx = keyval - Gdk.KEY_1;
        if (idx >= 0 && idx < pages.length) {
            window.set_visible_page(pages[idx]);
            return true;
        }
        return false;
    });
    window.add_controller(winKeys);

    const cleanup = () => {
        if (destroyed) return;
        destroyed = true;
        if (saveTimer) { GLib.Source.remove(saveTimer); saveTimer = 0; }
        if (searchTimer) { GLib.Source.remove(searchTimer); searchTimer = 0; }
        if (searchCancel) { searchCancel.cancel(); searchCancel = null; }
        for (const cancel of activeDownloads.values()) cancel.cancel();
        activeDownloads.clear();
        gridView.set_model(null);
        gridView.set_factory(null);
        exploreStore.remove_all();
        engine.destroy();
        if (display)
            Gtk.StyleContext.remove_provider_for_display(display, provider);
    };
    window.connect('close-request', () => { cleanup(); return false; });
    window.connect('destroy', cleanup);

    // If no sources enabled (e.g. showcase fixture with favorites), default to favorites view
    if (enabledSources(config).length === 0 && config.favorites.length > 0) {
        showingFavorites = true;
        favToggle.active = true;
        syncCompatAndSummaries();
        renderExploreGrid(true);
    } else {
        syncCompatAndSummaries();
        startFreshSearch();
    }
}
