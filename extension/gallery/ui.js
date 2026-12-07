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
    canonicalImageFingerprint, contentHashFingerprint, detectDisplayMetrics,
    DiscoveryMemory, SeenFlag,
} from './discovery.js';
import {
    allSources, compatibilityNotes, defaultPolicy, enabledSources, policyAccepts,
    Rating, ratingLabel, sortWallpapers, sourceLabel, summarizeSourceNames,
} from './model.js';
import {GalleryEngine} from './providers.js';
import {loadRedditAuth} from './reddit-auth.js';
import {
    applyWallpaper, cacheStatsAsync, canUndoWallpaper, clearSensitiveCacheAsync,
    clearThumbnailCacheAsync, defaultDownloadDir, exportDiagnosticsAsync,
    flushSensitiveCache, loadConfig, loadDownloads, loadQueue, loadWallhavenKey,
    logDiag, restoreTrashedFile, saveConfig, saveConfigAsync, saveDownloads,
    saveQueue, trashFile, trimCacheAsync, undoWallpaper,
} from './store.js';
import {APP_VERSION, openAboutDialog, openSourcesDialog, openTopicsDialog} from './dialogs.js';
import {openLightbox} from './lightbox.js';

const GALLERY_CSS = `
.duvar-explore-page scrolledwindow > viewport > clamp > box {
    margin: 10px 14px 10px 14px;
    border-spacing: 0;
}
.duvar-gallery-grid { background-color: transparent; }
.duvar-gallery-grid > child,
.duvar-gallery-grid > child:hover,
.duvar-gallery-grid > child:active,
.duvar-gallery-grid > child:hover:active,
.duvar-gallery-grid > child:focus,
.duvar-gallery-grid > child:focus-visible,
.duvar-gallery-grid > child:selected {
    padding: 5px;
    border-radius: 14px;
    background: transparent;
    background-color: transparent;
    background-image: none;
    border: none;
    outline: none;
    box-shadow: none;
}
flowbox.duvar-clean-flow > flowboxchild,
flowbox.duvar-clean-flow > flowboxchild:hover,
flowbox.duvar-clean-flow > flowboxchild:active,
flowbox.duvar-clean-flow > flowboxchild:hover:active,
flowbox.duvar-clean-flow > flowboxchild:focus,
flowbox.duvar-clean-flow > flowboxchild:focus-visible,
flowbox.duvar-clean-flow > flowboxchild:selected,
flowbox.duvar-clean-flow > flowboxchild:drop(active) {
    background: transparent;
    background-color: transparent;
    background-image: none;
    border: none;
    border-radius: 0;
    box-shadow: none;
    outline: none;
    padding: 0;
    margin: 0;
    min-width: 0;
    min-height: 0;
}
.duvar-card {
    border-radius: 13px;
    background-color: var(--card-bg-color, alpha(currentColor, 0.05));
    border: 1px solid alpha(currentColor, 0.09);
    padding: 6px;
    transition: border-color 150ms ease, background-color 150ms ease;
}
.duvar-card:hover {
    border-color: alpha(var(--accent-bg-color, currentColor), 0.42);
    background-color: var(--card-bg-color, alpha(currentColor, 0.08));
}
.duvar-thumb-frame {
    border-radius: 9px;
    background-color: alpha(currentColor, 0.07);
}
.duvar-card-img {
    opacity: 1.0;
    transition: opacity 150ms ease-out;
}
.duvar-card-img.duvar-img-loading {
    opacity: 0.0;
}
.duvar-card-badge {
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 0.74em;
    font-weight: 700;
}
.duvar-badge-sketchy {
    background-color: rgba(229, 165, 10, 0.88);
    color: #1c1708;
}
.duvar-badge-adult {
    background-color: rgba(224, 27, 36, 0.88);
    color: #ffffff;
}
.duvar-badge-owned {
    background-color: rgba(46, 194, 126, 0.90);
    color: #072214;
}
.duvar-card-osd-btn {
    min-width: 30px;
    min-height: 30px;
    padding: 0;
}
.duvar-fav-active { color: #f6d32d; }
.duvar-card-title { font-weight: 600; font-size: 0.90em; }
.duvar-card-sub { font-size: 0.77em; }
.duvar-card-apply-btn {
    min-height: 29px;
    padding: 2px 6px;
    font-size: 0.78em;
    font-weight: 600;
}
.duvar-toolbar-row { margin-bottom: 2px; }
.duvar-toolbar-row > button,
.duvar-toolbar-row > togglebutton,
.duvar-toolbar-row > menubutton > togglebutton,
.duvar-toolbar-row > dropdown > button { min-height: 34px; }
.duvar-context-bar {
    padding: 4px 0;
}
.duvar-chip-btn {
    min-height: 28px;
    padding: 2px 10px;
    font-size: 0.82em;
    font-weight: 600;
}
.duvar-compat-note {
    border-radius: 10px;
    padding: 7px 12px;
    background-color: alpha(currentColor, 0.06);
}
.duvar-error-note {
    border-radius: 10px;
    padding: 7px 12px;
    background-color: alpha(@warning_color, 0.14);
    border: 1px solid alpha(@warning_color, 0.28);
}
.duvar-dl-thumb {
    border-radius: 7px;
    background-color: alpha(currentColor, 0.08);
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

function makeIconButton(iconName, label, cssClasses = []) {
    const btn = new Gtk.Button({css_classes: cssClasses});
    const box = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 5, halign: Gtk.Align.CENTER});
    const img = new Gtk.Image({icon_name: iconName});
    const lbl = new Gtk.Label({label, ellipsize: 3});
    box.append(img);
    box.append(lbl);
    btn.set_child(box);
    btn._iconWidget = img;
    btn._labelWidget = lbl;
    return btn;
}

function makeIconToggle(iconName, label, active = false, cssClasses = []) {
    const btn = new Gtk.ToggleButton({active, css_classes: cssClasses});
    const box = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 5, halign: Gtk.Align.CENTER});
    box.append(new Gtk.Image({icon_name: iconName}));
    box.append(new Gtk.Label({label}));
    btn.set_child(box);
    return btn;
}

export function populateGallery(window, settings, extPath) {
    const i18n = createI18n(extPath, settings);
    const t = (key, vars) => i18n.t(key, vars);
    window.search_enabled = false;
    const config = loadConfig();
    const engine = new GalleryEngine(config.cache_mib);
    const memory = new DiscoveryMemory(config.memory_mib || 1024, config.remember_sensitive);
    const displayMetrics = detectDisplayMetrics();

    const provider = new Gtk.CssProvider();
    provider.load_from_string(GALLERY_CSS);
    const display = window.get_display() ?? Gdk.Display.get_default();
    if (display)
        Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    let destroyed = false;
    let searchCancel = null;
    let prefetchCancel = null;
    let saveTimer = 0;
    let searchTimer = 0;
    let tagFilterTimer = 0;
    let batchFlushTimer = 0;
    let deadPruneTimer = 0;
    let scrollIdleTimer = 0;
    let paintIdleId = 0;
    const pendingDeadPruneIds = new Set();
    let randomSeed = Math.floor(Math.random() * 1e9) || 1;
    let showingFavorites = false;
    let exploreDirtyWhileFav = false;

    // Scroll & pagination stability state machine (prevents infinite auto-scroll lockup & stutter)
    let suppressScrollUntilMs = 0;
    let lastScrollValue = 0;
    let lastAutoFetchMs = 0;
    let isUserScrolling = false;
    let autoSkipRounds = 0;
    const MAX_AUTO_SKIP_ROUNDS = 5;
    let searchFetchOrder = config.gallery_order || 'source';
    let activeSearchWorkers = 0;
    const searchPendingQueue = [];
    const searchHostActive = new Map();
    let displayedIds = [];
    const displayedIdSet = new Set();
    const displayedUrlSet = new Set();
    const displayedHashSet = new Set();
    const trackDisplayedItem = it => {
        if (!it?.id) return;
        displayedIdSet.add(it.id);
        if (!it.local) {
            const fp = canonicalImageFingerprint(it);
            if (fp) displayedUrlSet.add(fp);
            const ch = contentHashFingerprint(it);
            if (ch) displayedHashSet.add(ch);
        }
    };
    const isAlreadyDisplayed = it => {
        if (!it?.id) return true;
        if (displayedIdSet.has(it.id)) return true;
        if (!it.local) {
            const fp = canonicalImageFingerprint(it);
            if (fp && displayedUrlSet.has(fp)) return true;
            const ch = contentHashFingerprint(it);
            if (ch && displayedHashSet.has(ch)) return true;
        }
        return false;
    };
    const pendingBatchItems = [];
    const boundListItems = new Set(); // active bound Gtk.ListItem widgets for live in-place visual sync
    const uiStateListeners = new Set(); // live subscribers (e.g. open Lightbox) for fav/download/trash changes
    const deferredThumbBinds = new Map(); // listItem -> {item, refs}
    const paintQueue = []; // {refs, itemId, tex}
    let wallhavenKeyNotice = false;
    const providerErrors = new Map(); // providerId -> error message

    const rawItems = [];
    const seenIds = new Set();
    const cursors = new Map();
    let downloads = loadDownloads();
    let downloadedById = new Map();
    const rebuildDownloadIndex = () => {
        downloadedById = new Map();
        for (const d of downloads) {
            if (d?.item?.id && d.path && GLib.file_test(d.path, GLib.FileTest.IS_REGULAR))
                downloadedById.set(d.item.id, d);
        }
    };
    rebuildDownloadIndex();

    let queue = loadQueue().map(j => (j && j.status === 'downloading' ? {...j, status: 'failed', error: j.error || 'Interrupted'} : j));
    const activeDownloads = new Map(); // id -> Gio.Cancellable
    let lastInternalDownloadMs = 0;
    let suppressSearchChanged = false;
    let suppressFavToggle = false;
    let searchGen = 0;
    let activeLightboxDialog = null;
    let activeLightboxToast = null;

    const notifyUiState = event => {
        if (destroyed) return;
        for (const cb of [...uiStateListeners]) {
            try { cb(event); } catch {}
        }
    };

    const isItemOwned = item => {
        if (!item || item.local) return false;
        if (downloadedById.has(item.id)) return true;
        const ownedPath = typeof item._ownedLocal === 'string' ? item._ownedLocal : item._ownedLocal?.path;
        if (ownedPath) {
            if (GLib.file_test(ownedPath, GLib.FileTest.IS_REGULAR))
                return true;
            item._ownedLocal = null;
        }
        return false;
    };

    const syncCardFavorite = (refs, item) => {
        if (!refs || !item) return;
        const isFav = state.isFavorite(item.id);
        refs.syncingFav = true;
        try {
            if (refs.fav.active !== isFav) refs.fav.active = isFav;
            refs.fav.icon_name = isFav ? 'starred-symbolic' : 'non-starred-symbolic';
            if (isFav) refs.fav.add_css_class('duvar-fav-active');
            else refs.fav.remove_css_class('duvar-fav-active');
        } finally {
            refs.syncingFav = false;
        }
    };

    const syncCardOwned = (refs, item) => {
        if (!refs || !item) return;
        refs.ownedBadge.visible = isItemOwned(item);
    };

    const syncCardSubtitle = (refs, item) => {
        if (!refs || !item) return;
        const dims = item.width > 0 && item.height > 0 ? `${item.width} × ${item.height}` : '';
        refs.subLbl.label = dims ? `${item.provider} · ${dims}` : item.provider;
    };

    const syncBoundCards = ({favorites = false, owned = false, dims = false, itemId = null} = {}) => {
        if (destroyed) return;
        for (const listItem of boundListItems) {
            const refs = listItem._refs;
            const item = refs?.item;
            if (!item) continue;
            if (itemId && item.id !== itemId) continue;
            if (favorites) syncCardFavorite(refs, item);
            if (owned) syncCardOwned(refs, item);
            if (dims) syncCardSubtitle(refs, item);
        }
    };

    const clearOwnedRef = (itemId, trashedPath = null) => {
        const shouldClear = it => {
            if (!it || !it._ownedLocal) return false;
            if (itemId && it.id === itemId) return true;
            const p = typeof it._ownedLocal === 'string' ? it._ownedLocal : it._ownedLocal?.path;
            return Boolean(trashedPath && p === trashedPath);
        };
        for (const it of rawItems) {
            if (shouldClear(it)) it._ownedLocal = null;
        }
        for (const it of config.favorites) {
            if (shouldClear(it)) it._ownedLocal = null;
        }
        for (const listItem of boundListItems) {
            const it = listItem._refs?.item;
            if (shouldClear(it)) it._ownedLocal = null;
        }
    };

    const state = {
        t,
        i18n,
        config,
        settings,
        engine,
        wallhavenKey: '',
        redditAuth: null,
        toast: msg => {
            if (destroyed) return;
            if (activeLightboxToast) {
                activeLightboxToast(String(msg));
                return;
            }
            window.add_toast(new Adw.Toast({title: String(msg), timeout: 3}));
        },
        subscribeUiState: cb => {
            if (typeof cb !== 'function') return () => {};
            uiStateListeners.add(cb);
            return () => uiStateListeners.delete(cb);
        },
        isDownloading: id => activeDownloads.has(id),
        isFavorite: id => config.favorites.some(f => f.id === id),
        findDownloaded: id => {
            const hit = downloadedById.get(id);
            if (hit) return hit;
            if (engine.localInventory.size > 0) {
                const invHit = engine.localInventory.matchRemoteItem({id});
                if (invHit?.entry?.path && GLib.file_test(invHit.entry.path, GLib.FileTest.IS_REGULAR))
                    return {path: invHit.entry.path, item: {id}, synthetic: true};
            }
            return null;
        },
        toggleFavorite(item) {
            const idx = config.favorites.findIndex(f => f.id === item.id);
            let added = false;
            if (idx >= 0) {
                config.favorites.splice(idx, 1);
            } else {
                config.favorites.unshift(item);
                if (config.favorites.length > 128) config.favorites.length = 128;
                added = true;
                memory.recordEngagement(item, SeenFlag.FAVORITED, 5);
            }
            scheduleSave();
            if (showingFavorites) renderExploreGrid(false);
            syncBoundCards({favorites: true});
            notifyUiState({type: 'favorite', itemId: item.id, added});
            return added;
        },
        removeDownloadRecord(itemId, trashedPath = null) {
            const existing = downloadedById.get(itemId);
            clearOwnedRef(itemId, trashedPath || existing?.path || null);
            downloads = downloads.filter(d => d.item?.id !== itemId);
            rebuildDownloadIndex();
            saveDownloads(downloads);
            renderDownloads();
            syncBoundCards({owned: true});
            notifyUiState({type: 'download-removed', itemId});
        },
        restoreDownloadRecord(rec) {
            if (!downloads.some(d => d.item?.id === rec.item?.id)) {
                downloads.unshift(rec);
                rebuildDownloadIndex();
                saveDownloads(downloads);
                renderDownloads();
            }
            syncBoundCards({owned: true});
            notifyUiState({type: 'download-restored', itemId: rec?.item?.id});
        },
        notifyFileTrashed(itemId, trashedPath = null) {
            clearOwnedRef(itemId, trashedPath);
            rebuildDownloadIndex();
            renderDownloads();
            syncBoundCards({owned: true});
            notifyUiState({type: 'file-trashed', itemId});
        },
        notifyFileRestored(itemId = null) {
            rebuildDownloadIndex();
            renderDownloads();
            syncBoundCards({owned: true});
            notifyUiState({type: 'file-restored', itemId});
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
            notifyUiState({type: 'download-start', itemId: item.id});
            const destDir = config.download_directory || defaultDownloadDir();
            engine.downloadWallpaper(item, destDir, cancel).then(res => {
                lastInternalDownloadMs = Date.now();
                activeDownloads.delete(item.id);
                job.status = 'done';
                job.path = res.path;
                saveQueue(queue);
                if (destroyed) return;
                const enriched = {
                    ...item,
                    width: res.width || item.width,
                    height: res.height || item.height,
                };
                if (res.width > 0 && res.height > 0 && (!item.width || !item.height)) {
                    item.width = res.width;
                    item.height = res.height;
                }
                memory.recordEngagement(enriched, applyTarget ? (SeenFlag.DOWNLOADED | SeenFlag.APPLIED) : SeenFlag.DOWNLOADED, applyTarget ? 8 : 4);
                downloads = downloads.filter(d => d.item?.id !== item.id);
                downloads.unshift({
                    item: enriched,
                    path: res.path,
                    width: res.width,
                    height: res.height,
                    bytes: res.bytes,
                    downloaded_at: Math.floor(Date.now() / 1000),
                });
                rebuildDownloadIndex();
                saveDownloads(downloads);
                renderDownloads();
                renderQueue();
                syncBoundCards({owned: true, dims: true, itemId: item.id});
                notifyUiState({type: 'download-done', itemId: item.id});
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
                if (destroyed) return;
                saveQueue(queue);
                renderQueue();
                notifyUiState({type: 'download-end', itemId: item.id});
                if (!cancel.is_cancelled())
                    state.toast(`${t('common.failed')}: ${job.error}`);
            });
        },
        onConfigChanged(reloadExplore = false) {
            memory.setOptions(config.memory_mib || 1024, config.remember_sensitive);
            scheduleSave();
            syncCompatAndSummaries();
            if (reloadExplore) {
                if (showingFavorites) {
                    exploreDirtyWhileFav = true;
                    renderExploreGrid(false);
                } else {
                    exploreDirtyWhileFav = false;
                    startFreshSearch();
                }
            }
        },
        searchByTag(tag) {
            suppressSearchChanged = true;
            searchEntry.text = tag;
            suppressSearchChanged = false;
            config.query = tag;
            scheduleSave();
            showingFavorites = false;
            exploreDirtyWhileFav = false;
            suppressFavToggle = true;
            if (favToggle.active) favToggle.active = false;
            suppressFavToggle = false;
            syncCompatAndSummaries();
            window.set_visible_page(explorePage);
            startFreshSearch();
        },
        syncDirectoryWatchers: () => {},
        refreshUndoState: () => {},
    };

    const scheduleSave = () => {
        if (saveTimer) GLib.Source.remove(saveTimer);
        saveTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            saveTimer = 0;
            saveConfigAsync(config).catch(() => {});
            return GLib.SOURCE_REMOVE;
        });
    };

    // =========================================================================
    // 1. EXPLORE TAB (Single scroll viewport + incremental ListStore)
    // =========================================================================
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
        scheduleSave();
        if (hideSeenCheck.active) {
            memory.beginBrowseSession();
            memory.flush(false);
        }
        autoSkipRounds = 0;
        renderExploreGrid(true);
        if (hideSeenCheck.active && !showingFavorites)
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
    let syncingWhCats = false;
    for (const tb of whCatToggles) {
        tb.connect('toggled', () => {
            if (syncingWhCats) return;
            config.categories[tb._catIdx] = tb.active;
            if (!config.categories.some(Boolean)) {
                syncingWhCats = true;
                tb.active = true;
                config.categories[tb._catIdx] = true;
                syncingWhCats = false;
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
    ratingSummaryBtn.connect('clicked', () => window.set_visible_page(filtersPage));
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
    const exploreStore = new Gio.ListStore({item_type: WallpaperRow.$gtype});
    const selectionModel = new Gtk.NoSelection({model: exploreStore});
    const factory = new Gtk.SignalListItemFactory();

    const factorySignals = [];
    factorySignals.push(factory.connect('setup', (_f, listItem) => {
        listItem.selectable = false;
        listItem.focusable = false;
        const card = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 5,
            css_classes: ['duvar-card'],
        });
        const ov = new Gtk.Overlay({
            hexpand: true,
            overflow: Gtk.Overflow.HIDDEN,
            css_classes: ['duvar-thumb-frame'],
        });
        const pic = new Gtk.Picture({
            content_fit: Gtk.ContentFit.COVER,
            can_shrink: true,
            hexpand: true,
            vexpand: true,
            height_request: 158,
        });
        ov.set_child(pic);

        const failedIcon = new Gtk.Image({
            icon_name: 'image-missing-symbolic',
            pixel_size: 28,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
            visible: false,
            css_classes: ['dim-label'],
        });
        ov.add_overlay(failedIcon);

        const badge = new Gtk.Label({
            halign: Gtk.Align.START,
            valign: Gtk.Align.START,
            margin_top: 7,
            margin_start: 7,
            css_classes: ['osd', 'duvar-card-badge'],
        });
        ov.add_overlay(badge);

        const ownedBadge = new Gtk.Label({
            label: t('explore.owned_local'),
            halign: Gtk.Align.START,
            valign: Gtk.Align.END,
            margin_bottom: 7,
            margin_start: 7,
            visible: false,
            css_classes: ['osd', 'duvar-card-badge', 'duvar-badge-owned'],
        });
        ov.add_overlay(ownedBadge);

        const fav = new Gtk.ToggleButton({
            icon_name: 'non-starred-symbolic',
            tooltip_text: t('explore.favorites_tooltip'),
            halign: Gtk.Align.END,
            valign: Gtk.Align.START,
            margin_top: 6,
            margin_end: 6,
            css_classes: ['osd', 'circular', 'duvar-card-osd-btn'],
        });
        ov.add_overlay(fav);

        const titleLbl = new Gtk.Label({
            xalign: 0,
            ellipsize: 3,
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
        const lightBtn = makeIconButton('weather-clear-symbolic', t('common.apply_light_short'), ['duvar-card-apply-btn']);
        lightBtn.tooltip_text = t('common.apply_light');
        const darkBtn = makeIconButton('weather-clear-night-symbolic', t('common.apply_dark_short'), ['duvar-card-apply-btn']);
        darkBtn.tooltip_text = t('common.apply_dark');
        btnBar.append(lightBtn);
        btnBar.append(darkBtn);

        card.append(ov);
        card.append(titleLbl);
        card.append(subLbl);
        card.append(btnBar);
        listItem.set_child(card);

        listItem._refs = {pic, failedIcon, badge, ownedBadge, fav, titleLbl, subLbl, lightBtn, darkBtn, cancel: null, item: null, syncingFav: false};

        fav.connect('toggled', () => {
            const refs = listItem._refs;
            if (refs.syncingFav || !refs.item) return;
            // toggleFavorite synchronously syncs all bound cards (safe even when showingFavorites splices/recycles this listItem)
            state.toggleFavorite(refs.item);
        });
        const applyTarget = target => {
            const item = listItem._refs.item;
            if (!item) return;
            const dl = state.findDownloaded(item.id);
            const ownedUri = item._ownedLocal?.path && GLib.file_test(item._ownedLocal.path, GLib.FileTest.IS_REGULAR)
                ? (item._ownedLocal.uri || Gio.File.new_for_path(item._ownedLocal.path).get_uri())
                : null;
            const localUri = item.local
                ? item.image
                : ownedUri || (dl ? Gio.File.new_for_path(dl.path).get_uri() : null);
            if (localUri) {
                applyWallpaper(localUri, target);
                memory.recordEngagement(item, SeenFlag.APPLIED, 8);
                state.refreshUndoState();
                state.toast(t(target === 'light' ? 'lightbox.toast_light_set' : 'lightbox.toast_dark_set'));
            } else {
                state.enqueueDownload(item, target);
                state.toast(t('common.downloading'));
            }
        };
        lightBtn.connect('clicked', () => applyTarget('light'));
        darkBtn.connect('clicked', () => applyTarget('dark'));
    }));

    const schedulePaint = (refs, itemId, tex) => {
        if (destroyed || refs.item?.id !== itemId) return;
        paintQueue.push({refs, itemId, tex});
        if (paintIdleId) return;
        paintIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            if (destroyed) {
                paintIdleId = 0;
                paintQueue.length = 0;
                return GLib.SOURCE_REMOVE;
            }
            // Frame-budgeted reveal: paint up to 4 textures per idle tick when settled (2 while scrolling)
            const budget = isUserScrolling ? 2 : 4;
            let painted = 0;
            while (paintQueue.length > 0 && painted < budget) {
                const job = paintQueue.shift();
                if (job.refs.item?.id === job.itemId) {
                    job.refs.failedIcon.visible = false;
                    job.refs.pic.set_paintable(job.tex);
                    job.refs.pic.remove_css_class('duvar-img-loading');
                    painted++;
                }
            }
            if (paintQueue.length > 0)
                return GLib.SOURCE_CONTINUE;
            paintIdleId = 0;
            return GLib.SOURCE_REMOVE;
        });
    };

    const flushDeadCardPrune = () => {
        if (deadPruneTimer) {
            GLib.Source.remove(deadPruneTimer);
            deadPruneTimer = 0;
        }
        if (destroyed || showingFavorites || isUserScrolling || pendingDeadPruneIds.size === 0) return;
        const deadSet = new Set(pendingDeadPruneIds);
        pendingDeadPruneIds.clear();
        // Remove dead items from rawItems (keep in seenIds so pagination never re-adds them)
        for (let i = rawItems.length - 1; i >= 0; i--) {
            if (deadSet.has(rawItems[i].id))
                rawItems.splice(i, 1);
        }
        // Remove dead cards from exploreStore in reverse order while preserving scroll position
        const vadjCur = exploreScroll.get_vadjustment();
        const savedScroll = vadjCur.value;
        let removedAny = false;
        suppressScrollUntilMs = Math.max(suppressScrollUntilMs, Date.now() + 200);
        for (let i = exploreStore.get_n_items() - 1; i >= 0; i--) {
            const it = exploreStore.get_item(i)?.item;
            if (it && deadSet.has(it.id)) {
                exploreStore.remove(i);
                displayedIdSet.delete(it.id);
                removedAny = true;
            }
        }
        if (removedAny) {
            displayedIds = displayedIds.filter(id => !deadSet.has(id));
            if (savedScroll > 0 && vadjCur.value !== savedScroll)
                vadjCur.value = Math.min(savedScroll, Math.max(0, vadjCur.upper - vadjCur.page_size));
            const remaining = exploreStore.get_n_items();
            exploreScroll.visible = remaining > 0;
            emptyExplore.visible = remaining === 0;
            updateFooterOnly(remaining);
        }
    };

    const schedulePruneDeadCard = itemId => {
        if (destroyed || showingFavorites || !itemId) return;
        pendingDeadPruneIds.add(itemId);
        if (isUserScrolling || deadPruneTimer) return;
        deadPruneTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 220, () => {
            deadPruneTimer = 0;
            flushDeadCardPrune();
            return GLib.SOURCE_REMOVE;
        });
    };

    const startThumbLoad = (refs, item) => {
        if (destroyed || !item || refs.item?.id !== item.id) return;
        const cached = engine.getCachedTexture(item.id);
        if (cached) {
            refs.failedIcon.visible = false;
            refs.pic.set_paintable(cached);
            refs.pic.remove_css_class('duvar-img-loading');
            return;
        }
        if (engine.isDeadThumb(item.id)) {
            refs.pic.set_paintable(null);
            refs.pic.remove_css_class('duvar-img-loading');
            refs.failedIcon.visible = true;
            if (!item.local) schedulePruneDeadCard(item.id);
            return;
        }
        if (refs.cancel) {
            refs.cancel.cancel();
            refs.cancel = null;
        }
        const cancel = refs.cancel = new Gio.Cancellable();
        engine.loadThumbnail(item, cancel).then(tex => {
            if (destroyed || cancel.is_cancelled() || refs.item?.id !== item.id) return;
            // Live dHash match discovered after thumbnail decode: immediately show "On disk" badge!
            if (!item.local && item._ownedLocal && refs.ownedBadge)
                refs.ownedBadge.visible = true;
            schedulePaint(refs, item.id, tex);
        }).catch(() => {
            if (destroyed || cancel.is_cancelled() || refs.item?.id !== item.id) return;
            refs.pic.remove_css_class('duvar-img-loading');
            refs.failedIcon.visible = true;
            if (!item.local && engine.isDeadThumb(item.id))
                schedulePruneDeadCard(item.id);
        });
    };

    const prefetchBelowViewport = () => {
        if (destroyed || isUserScrolling) return;
        if (prefetchCancel) {
            prefetchCancel.cancel();
            prefetchCancel = null;
        }
        const n = exploreStore.get_n_items();
        if (n === 0) return;
        const adj = exploreScroll.get_vadjustment();
        const totalH = Math.max(1, adj.upper);
        const visibleEndFrac = Math.min(1, (adj.value + adj.page_size) / totalH);
        const approxStart = Math.min(n - 1, Math.floor(visibleEndFrac * n));
        const cancel = prefetchCancel = new Gio.Cancellable();
        let queued = 0;
        for (let i = approxStart; i < n && queued < 8; i++) {
            const it = exploreStore.get_item(i)?.item;
            if (!it || engine.getCachedTexture(it.id) || engine.isDeadThumb(it.id)) continue;
            queued++;
            engine.loadThumbnail(it, cancel).catch(() => {
                if (!destroyed && !cancel.is_cancelled() && !it.local && engine.isDeadThumb(it.id))
                    schedulePruneDeadCard(it.id);
            });
        }
    };

    const flushDeferredThumbBinds = () => {
        if (destroyed || deferredThumbBinds.size === 0) return;
        const entries = [...deferredThumbBinds.values()].reverse();
        deferredThumbBinds.clear();
        for (const {item, refs} of entries) {
            if (refs.item?.id === item.id)
                startThumbLoad(refs, item);
        }
    };

    factorySignals.push(factory.connect('bind', (_f, listItem) => {
        if (destroyed) return;
        const refs = listItem._refs;
        deferredThumbBinds.delete(listItem);
        if (refs.cancel) {
            refs.cancel.cancel();
            refs.cancel = null;
        }
        const rowObj = listItem.get_item();
        const item = rowObj?.item;
        refs.item = item;
        if (!item) {
            boundListItems.delete(listItem);
            return;
        }
        boundListItems.add(listItem);
        if (!showingFavorites)
            memory.recordSeen(item);

        refs.titleLbl.label = item.title || item.provider || 'Duvar';
        syncCardSubtitle(refs, item);
        syncCardOwned(refs, item);

        // Clean non-redundant rating badge with semantic colors
        refs.badge.remove_css_class('duvar-badge-sketchy');
        refs.badge.remove_css_class('duvar-badge-adult');
        if (item.local && item.provider === 'Yerel' && item.rating === Rating.UNKNOWN) {
            refs.badge.label = t('sources.local_folder');
        } else {
            refs.badge.label = ratingLabel(item.rating, t);
            if (item.rating === Rating.SKETCHY) refs.badge.add_css_class('duvar-badge-sketchy');
            else if (item.rating === Rating.ADULT) refs.badge.add_css_class('duvar-badge-adult');
        }

        syncCardFavorite(refs, item);

        refs.pic.add_css_class('duvar-card-img');
        refs.failedIcon.visible = false;
        const cached = engine.getCachedTexture(item.id);
        if (cached) {
            refs.pic.set_paintable(cached);
            refs.pic.remove_css_class('duvar-img-loading');
        } else if (engine.isDeadThumb(item.id)) {
            refs.pic.set_paintable(null);
            refs.pic.remove_css_class('duvar-img-loading');
            refs.failedIcon.visible = true;
        } else {
            refs.pic.add_css_class('duvar-img-loading');
            refs.pic.set_paintable(null);
            if (isUserScrolling)
                deferredThumbBinds.set(listItem, {item, refs});
            else
                startThumbLoad(refs, item);
        }
    }));

    factorySignals.push(factory.connect('unbind', (_f, listItem) => {
        if (destroyed) return;
        boundListItems.delete(listItem);
        deferredThumbBinds.delete(listItem);
        const refs = listItem._refs;
        if (refs?.cancel) {
            refs.cancel.cancel();
            refs.cancel = null;
        }
        if (refs) refs.item = null;
    }));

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
                hasMore: () => !showingFavorites && [...cursors.values()].some(c => !c.exhausted && !c.failed),
                isLoading: () => [...cursors.values()].some(c => c.loading),
                requestMore: () => {
                    if (!showingFavorites && !destroyed)
                        fetchNextPages(false);
                },
                subscribeItems: cb => {
                    activeLightboxSync = cb;
                    const sigId = exploreStore.connect('items-changed', () => cb());
                    return () => {
                        if (activeLightboxSync === cb) activeLightboxSync = null;
                        try { exploreStore.disconnect(sigId); } catch {}
                    };
                },
                onDeadItem: itemId => schedulePruneDeadCard(itemId),
                onViewed: it => {
                    if (!showingFavorites && it) memory.recordSeen(it);
                },
                onLoaded: (it, w, h) => {
                    if (w > 0 && h > 0 && (!it.width || !it.height)) {
                        it.width = w;
                        it.height = h;
                        syncBoundCards({dims: true, itemId: it.id});
                    }
                },
                onToastOverlay: fn => { activeLightboxToast = fn; },
            });
            activeLightboxDialog = dlg;
            dlg?.connect('closed', () => {
                if (activeLightboxDialog === dlg) {
                    activeLightboxDialog = null;
                    activeLightboxToast = null;
                }
            });
        }
    });

    const exploreScroll = new Gtk.ScrolledWindow({
        hexpand: true,
        vexpand: true,
        min_content_height: 260,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
        vscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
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
        const base = showingFavorites
            ? config.favorites.filter(f => {
                if (!policyAccepts(config.policy, f)) return false;
                const q = config.query.trim().toLowerCase();
                if (!q) return true;
                return (f.title || '').toLowerCase().includes(q) ||
                    (f.provider || '').toLowerCase().includes(q) ||
                    (f.tags || []).some(tg => tg.toLowerCase().includes(q));
            })
            : rawItems.filter(item => !engine.isDeadThumb(item.id) && policyAccepts(config.policy, item));
        return sortWallpapers(base, config.gallery_order, randomSeed, config.query, {
            memory: showingFavorites ? null : memory,
            display: displayMetrics,
            hideSeen: !showingFavorites && Boolean(config.behavior.hide_seen),
            localInventory: showingFavorites ? null : engine.localInventory,
            localActive: !showingFavorites && Boolean(config.local),
            visualCache: engine._visualCache,
        });
    };

    const updateAlertBar = () => {
        if (showingFavorites) {
            alertBar.visible = false;
            return;
        }
        if (wallhavenKeyNotice && config.wallhaven && config.policy.adult && !state.wallhavenKey) {
            alertLabel.label = t('compat.wh_adult_key_needed');
            alertActionBtn.label = t('sources.add_key_action');
            alertActionHandler = () => openSourcesDialog(window, state);
            alertBar.visible = true;
            return;
        }
        if (providerErrors.size > 0) {
            const entries = [...providerErrors.entries()];
            const anyLoading = [...cursors.values()].some(c => c.loading);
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
            const localMissing = providerErrors.has('Yerel') && !config.local_directory;
            alertActionBtn.label = localMissing ? t('settings.pick_folder') : t('common.retry');
            alertActionHandler = localMissing
                ? () => openSourcesDialog(window, state)
                : () => fetchNextPages(true);
            alertBar.visible = true;
            return;
        }
        alertBar.visible = false;
    };

    let activeLightboxSync = null;

    const updateFooterOnly = count => {
        const activeCount = enabledSources(config).length;
        const anyLoading = [...cursors.values()].some(c => c.loading);
        const anyFailed = !showingFavorites && [...cursors.values()].some(c => c.failed);
        const anyMore = !showingFavorites && [...cursors.values()].some(c => !c.exhausted && !c.failed);
        const anyReadyForMore = !showingFavorites && [...cursors.values()].some(c => !c.loading && !c.exhausted && !c.failed);
        footerSpinner.visible = anyLoading;
        footerSpinner.spinning = anyLoading;
        const stateText = anyLoading ? t('common.downloading')
            : anyMore ? t('explore.load_more')
            : t('explore.all_loaded');
        statusLabel.label = t('explore.status_line', {count, state: stateText, sources: activeCount});
        retryFailedBtn.visible = anyFailed;
        loadMoreBtn.visible = anyReadyForMore;
        updateAlertBar();
        if (activeLightboxSync) {
            try { activeLightboxSync(); } catch {}
        }
    };

    const resetExploreScrollTop = () => {
        suppressScrollUntilMs = Date.now() + 550;
        lastScrollValue = 0;
        const adj = exploreScroll.get_vadjustment();
        adj.value = 0;
        // Also reset after GTK4 finishes laying out the rebuilt GridView so focus/scroll anchor cannot drift down
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            if (destroyed) return GLib.SOURCE_REMOVE;
            suppressScrollUntilMs = Date.now() + 300;
            lastScrollValue = 0;
            adj.value = 0;
            return GLib.SOURCE_REMOVE;
        });
    };

    const renderExploreGrid = (resetScroll = false) => {
        const list = currentVisibleExploreItems();
        const count = list.length;

        // Check if this is a pure append to the tail (zero-splice fast path!)
        let isPureAppend = !resetScroll && list.length >= displayedIds.length;
        if (isPureAppend) {
            for (let i = 0; i < displayedIds.length; i++) {
                if (list[i].id !== displayedIds[i]) {
                    isPureAppend = false;
                    break;
                }
            }
        }

        if (isPureAppend) {
            if (list.length > displayedIds.length) {
                suppressScrollUntilMs = Math.max(suppressScrollUntilMs, Date.now() + 200);
                const newRows = [];
                for (let i = displayedIds.length; i < list.length; i++) {
                    newRows.push(new WallpaperRow(list[i]));
                    displayedIds.push(list[i].id);
                    trackDisplayedItem(list[i]);
                }
                exploreStore.splice(exploreStore.get_n_items(), 0, newRows);
            }
        } else {
            suppressScrollUntilMs = Date.now() + 450;
            // Only move focus off GridView on explicit resets so user scroll/focus is never disrupted
            if (resetScroll && (gridView.has_focus || gridView.get_focus_child()))
                searchEntry.grab_focus();
            exploreStore.splice(0, exploreStore.get_n_items(), list.map(item => new WallpaperRow(item)));
            displayedIds = list.map(item => item.id);
            displayedIdSet.clear();
            displayedUrlSet.clear();
            displayedHashSet.clear();
            for (const item of list) trackDisplayedItem(item);
        }

        exploreScroll.visible = count > 0;
        emptyExplore.visible = count === 0;
        if (count === 0)
            emptyExplore.title = showingFavorites ? t('explore.no_favorites') : t('explore.no_results');
        if (resetScroll)
            resetExploreScrollTop();

        updateFooterOnly(count);
    };

    const flushPendingBatches = () => {
        if (batchFlushTimer) {
            GLib.Source.remove(batchFlushTimer);
            batchFlushTimer = 0;
        }
        if (destroyed || showingFavorites || pendingBatchItems.length === 0) return;
        const incoming = pendingBatchItems.splice(0, pendingBatchItems.length);

        // Once the grid has items, NEVER splice/re-sort above existing cards (prevents top-spawning & scroll jumps).
        // Sort only the incoming batch and append cleanly to the tail.
        if (exploreStore.get_n_items() > 0) {
            const accepted = incoming.filter(item =>
                !isAlreadyDisplayed(item) && !engine.isDeadThumb(item.id) && policyAccepts(config.policy, item)
            );
            const newRows = [];
            if (accepted.length > 0) {
                const sortedTail = sortWallpapers(accepted, config.gallery_order, randomSeed, config.query, {
                    memory,
                    display: displayMetrics,
                    hideSeen: Boolean(config.behavior.hide_seen),
                    localInventory: engine.localInventory,
                    localActive: Boolean(config.local),
                    visualCache: engine._visualCache,
                });
                for (const it of sortedTail) {
                    if (isAlreadyDisplayed(it)) continue;
                    trackDisplayedItem(it);
                    displayedIds.push(it.id);
                    newRows.push(new WallpaperRow(it));
                }
                if (newRows.length > 0) {
                    autoSkipRounds = 0;
                    suppressScrollUntilMs = Math.max(suppressScrollUntilMs, Date.now() + 180);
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
            autoSkipRounds = 0;
        else
            maybeTriggerAutoLoad('underfill');
    };

    const scheduleBatchFlush = () => {
        if (batchFlushTimer || destroyed) return;
        // Coalesce first fast sources briefly (90ms) so initial cards settle cleanly; subsequent batches every 240ms
        const delayMs = exploreStore.get_n_items() === 0 ? 90 : 240;
        batchFlushTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, delayMs, () => {
            batchFlushTimer = 0;
            flushPendingBatches();
            return GLib.SOURCE_REMOVE;
        });
    };

    const MAX_CONCURRENT_SEARCHES = 12;

    const pickNextSearchTaskIndex = () => {
        for (let i = 0; i < searchPendingQueue.length; i++) {
            const task = searchPendingQueue[i];
            if (task.warm) return i;
            const inHost = searchHostActive.get(task.bucket.host) || 0;
            if (inHost < task.bucket.maxActive) return i;
        }
        return -1;
    };

    const pumpSearchQueue = () => {
        const cancel = searchCancel;
        const myGen = searchGen;
        while (!destroyed && cancel && !cancel.is_cancelled() &&
            activeSearchWorkers < MAX_CONCURRENT_SEARCHES && searchPendingQueue.length > 0) {
            const idx = pickNextSearchTaskIndex();
            if (idx < 0) break;
            const [task] = searchPendingQueue.splice(idx, 1);
            const {src, cur, nextPage, bucket, warm, fetchConfig} = task;
            activeSearchWorkers++;
            if (!warm)
                searchHostActive.set(bucket.host, (searchHostActive.get(bucket.host) || 0) + 1);
            engine.search(src.id, fetchConfig, nextPage, state.wallhavenKey, cancel).then(batch => {
                if (destroyed || myGen !== searchGen || cancel !== searchCancel || cancel.is_cancelled()) return;
                cur.loading = false;
                cur.page = nextPage;
                cur.exhausted = !batch.hasMore;
                if (batch.notice === 'wallhaven_key_needed')
                    wallhavenKeyNotice = true;
                let addedCount = 0;
                for (const item of batch.items) {
                    if (!seenIds.has(item.id) && rawItems.length < 5000) {
                        seenIds.add(item.id);
                        rawItems.push(item);
                        pendingBatchItems.push(item);
                        addedCount++;
                    }
                }
                if (addedCount > 0) {
                    autoSkipRounds = 0;
                    scheduleBatchFlush();
                } else {
                    updateFooterOnly(exploreStore.get_n_items());
                    maybeTriggerAutoLoad('underfill');
                }
            }).catch(err => {
                if (destroyed || myGen !== searchGen || cancel !== searchCancel || cancel.is_cancelled()) return;
                cur.loading = false;
                cur.failed = true;
                const msg = String(err?.message || err);
                providerErrors.set(src.id, msg);
                logDiag('search', src.id, msg);
                updateFooterOnly(exploreStore.get_n_items());
                maybeTriggerAutoLoad('underfill');
            }).finally(() => {
                if (myGen === searchGen) {
                    activeSearchWorkers = Math.max(0, activeSearchWorkers - 1);
                    if (!warm) {
                        const rem = (searchHostActive.get(bucket.host) || 1) - 1;
                        if (rem <= 0) searchHostActive.delete(bucket.host);
                        else searchHostActive.set(bucket.host, rem);
                    }
                    if (!destroyed && cancel === searchCancel && !cancel.is_cancelled())
                        pumpSearchQueue();
                }
            });
        }
    };

    const fetchNextPages = (retryFailed = false) => {
        if (showingFavorites || destroyed) return;
        const sources = enabledSources(config);
        if (sources.length === 0) {
            renderExploreGrid(false);
            return;
        }
        const hasQuery = config.query.trim().length > 0;
        const hasKey = Boolean(state.wallhavenKey && state.wallhavenKey.trim());
        const fetchConfig = {...config, gallery_order: searchFetchOrder, _randomSeed: randomSeed};
        let enqueued = 0;
        for (const src of sources) {
            let cur = cursors.get(src.id);
            if (!cur) {
                cur = {page: 0, loading: false, exhausted: false, failed: false};
                cursors.set(src.id, cur);
            }
            if (cur.loading || cur.exhausted) continue;
            if (cur.failed && !retryFailed) continue;
            const nextPage = cur.page + 1;
            const bucket = engine.sourceHostBucket(src);
            const warm = engine.hasWarmSearchCache(src.id, fetchConfig, nextPage, hasKey);
            cur.loading = true;
            cur.failed = false;
            providerErrors.delete(src.id);
            searchPendingQueue.push({src, cur, nextPage, bucket, warm, fetchConfig});
            enqueued++;
        }
        if (enqueued === 0) return;

        // Priority order: warm RAM/disk cache hits first (<10ms instant fill), then fast unthrottled CDNs
        // ahead of serial throttled hosts (Arctic Shift/DA), then search-capable when querying.
        searchPendingQueue.sort((a, b) => {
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
        if (destroyed || showingFavorites || rawItems.length >= 5000) return;
        const anyReadyForMore = [...cursors.values()].some(c => !c.loading && !c.exhausted && !c.failed);
        if (!anyReadyForMore) return;
        const now = Date.now();
        const vadjCur = exploreScroll.get_vadjustment();
        const max = Math.max(0, vadjCur.upper - vadjCur.page_size);
        const threshold = Math.max(0, max - Math.min(600, Math.max(260, vadjCur.page_size * 0.75)));
        if (reason === 'scroll') {
            if (now - lastAutoFetchMs < 650) return;
            if (max <= 0 || vadjCur.value < threshold) return;
        } else {
            if (autoSkipRounds >= MAX_AUTO_SKIP_ROUNDS) return;
            if (now - lastAutoFetchMs < 450) return;
            const underfilled = exploreStore.get_n_items() < 16;
            const nearBottom = max > 0 && vadjCur.value >= threshold && !isUserScrolling;
            if (!underfilled && !nearBottom) return;
            autoSkipRounds++;
        }
        lastAutoFetchMs = now;
        fetchNextPages(false);
    };

    const startFreshSearch = () => {
        searchGen++;
        searchFetchOrder = config.gallery_order || 'source';
        searchPendingQueue.length = 0;
        activeSearchWorkers = 0;
        searchHostActive.clear();
        if (searchTimer) {
            GLib.Source.remove(searchTimer);
            searchTimer = 0;
        }
        if (searchCancel) searchCancel.cancel();
        if (prefetchCancel) { prefetchCancel.cancel(); prefetchCancel = null; }
        if (batchFlushTimer) {
            GLib.Source.remove(batchFlushTimer);
            batchFlushTimer = 0;
        }
        if (deadPruneTimer) {
            GLib.Source.remove(deadPruneTimer);
            deadPruneTimer = 0;
        }
        pendingDeadPruneIds.clear();
        searchCancel = new Gio.Cancellable();
        memory.beginBrowseSession();
        rawItems.length = 0;
        pendingBatchItems.length = 0;
        seenIds.clear();
        displayedIds = [];
        displayedIdSet.clear();
        displayedUrlSet.clear();
        displayedHashSet.clear();
        cursors.clear();
        providerErrors.clear();
        wallhavenKeyNotice = false;
        autoSkipRounds = 0;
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
            const btn = makeIconButton('document-open-recent-symbolic', q, ['flat']);
            btn.connect('clicked', () => {
                toolsPopover.popdown();
                suppressSearchChanged = true;
                searchEntry.text = q;
                suppressSearchChanged = false;
                config.query = q;
                startFreshSearch();
            });
            historyListBox.append(btn);
        }
    };
    rebuildHistoryMenu();

    // Scroll-aware progressive loading & hardened infinite scroll (never fights up/down scroll!)
    const vadj = exploreScroll.get_vadjustment();
    vadj.connect('value-changed', () => {
        const val = vadj.value;
        const prev = lastScrollValue;
        lastScrollValue = val;
        if (destroyed) return;

        // Pause heavy background thumbnail encodes & defer offscreen binds during active flick-scrolling
        isUserScrolling = true;
        engine.setScrolling(true);
        if (prefetchCancel) { prefetchCancel.cancel(); prefetchCancel = null; }
        if (scrollIdleTimer) GLib.Source.remove(scrollIdleTimer);
        scrollIdleTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 75, () => {
            scrollIdleTimer = 0;
            isUserScrolling = false;
            engine.setScrolling(false);
            flushDeferredThumbBinds();
            flushDeadCardPrune();
            prefetchBelowViewport();
            maybeTriggerAutoLoad('scroll');
            return GLib.SOURCE_REMOVE;
        });

        if (showingFavorites) return;
        const now = Date.now();
        if (val <= prev + 1) return; // ONLY on genuine downward scroll
        autoSkipRounds = 0;
        if (now < suppressScrollUntilMs) return;
        maybeTriggerAutoLoad('scroll');
    });

    const runSearchImmediate = () => {
        if (searchTimer) {
            GLib.Source.remove(searchTimer);
            searchTimer = 0;
        }
        config.query = searchEntry.text.trim();
        scheduleSave();
        if (showingFavorites) {
            exploreDirtyWhileFav = true;
            renderExploreGrid(true);
        } else {
            startFreshSearch();
        }
    };
    searchEntry.connect('search-changed', () => {
        if (suppressSearchChanged) return;
        if (searchTimer) GLib.Source.remove(searchTimer);
        searchTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 220, () => {
            searchTimer = 0;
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
            randomSeed = Math.floor(Math.random() * 1e9) || 1;
        saveConfig(config);
        syncCompatAndSummaries();
        // Pure client-side reorder of already-loaded items (never wipes/re-fetches new wallpapers)
        renderExploreGrid(true);
    });
    categoriesBtn.connect('clicked', () => openTopicsDialog(window, state));
    sourcesBtn.connect('clicked', () => openSourcesDialog(window, state));
    favToggle.connect('toggled', () => {
        if (suppressFavToggle) return;
        showingFavorites = favToggle.active;
        syncCompatAndSummaries();
        if (!showingFavorites && (exploreDirtyWhileFav || (rawItems.length === 0 && enabledSources(config).length > 0))) {
            exploreDirtyWhileFav = false;
            startFreshSearch();
        } else {
            renderExploreGrid(true);
        }
    });
    refreshKeepBtn.connect('clicked', () => {
        toolsPopover.popdown();
        autoSkipRounds = 0;
        fetchNextPages(true);
    });
    refreshAllBtn.connect('clicked', () => {
        toolsPopover.popdown();
        engine.clearSearchCache();
        startFreshSearch();
    });
    retryFailedBtn.connect('clicked', () => {
        autoSkipRounds = 0;
        fetchNextPages(true);
    });
    loadMoreBtn.connect('clicked', () => {
        autoSkipRounds = 0;
        suppressScrollUntilMs = Date.now() + 500;
        fetchNextPages(false);
    });

    // =========================================================================
    // 2. DOWNLOADS TAB (With async thumbnails & localized queue controls)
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
    const qRetryBtn = makeIconButton('view-refresh-symbolic', t('downloads.retry_failed'), ['flat']);
    const qClearBtn = makeIconButton('edit-clear-all-symbolic', t('downloads.clear_completed'), ['flat']);
    const qCancelBtn = makeIconButton('process-stop-symbolic', t('downloads.cancel_all'), ['flat', 'destructive-action']);
    queueActions.append(qRetryBtn);
    queueActions.append(qClearBtn);
    queueActions.append(qCancelBtn);
    queueGroup.set_header_suffix(queueActions);
    const queueListBox = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
    queueGroup.add(queueListBox);
    downloadsPage.add(queueGroup);

    let dlThumbCancel = null;

    const renderDownloads = () => {
        if (dlThumbCancel) dlThumbCancel.cancel();
        dlThumbCancel = new Gio.Cancellable();
        const cancel = dlThumbCancel;

        let child;
        while ((child = dlListBox.get_first_child()) !== null) dlListBox.remove(child);
        const q = dlSearch.text.trim().toLowerCase();
        // Merge Duvar-tracked downloads with manually dropped wallpapers sitting inside download_directory
        const trackedPaths = new Set();
        const combined = [];
        for (const d of downloads) {
            if (!d?.path || !downloadedById.has(d.item?.id)) continue;
            trackedPaths.add(d.path);
            combined.push(d);
        }
        for (const f of engine.getDownloadFolderFiles()) {
            if (!f?.path || trackedPaths.has(f.path)) continue;
            if (!GLib.file_test(f.path, GLib.FileTest.IS_REGULAR)) continue;
            const uri = f.uri || Gio.File.new_for_path(f.path).get_uri();
            combined.push({
                item: {
                    id: `dl_local:${f.path}`,
                    provider: t('sources.local_folder'),
                    title: f.relPath || f.name,
                    thumbnail: uri,
                    preview_url: uri,
                    image: uri,
                    landing: uri,
                    rating: Rating.UNKNOWN,
                    tags: null,
                    width: f.width || 0,
                    height: f.height || 0,
                    bytes: f.size || 0,
                    author: f.folder || '',
                    license: 'Kişisel dosya',
                    local: true,
                    created_at: f.mtime || 0,
                },
                path: f.path,
                width: f.width || 0,
                height: f.height || 0,
                bytes: f.size || 0,
                downloaded_at: f.mtime || 0,
                manualDrop: true,
            });
        }
        const valid = combined.filter(d => {
            if (!d?.path) return false;
            if (!d.manualDrop && !policyAccepts(config.policy, d.item)) return false;
            if (!q) return true;
            return (d.item.title || '').toLowerCase().includes(q) ||
                (d.item.provider || '').toLowerCase().includes(q);
        });
        if (valid.length === 0) {
            const emptyRow = new Adw.ActionRow({
                title: GLib.markup_escape_text(t('downloads.empty'), -1),
                sensitive: false,
            });
            emptyRow.add_prefix(new Gtk.Image({icon_name: 'folder-download-symbolic', css_classes: ['dim-label']}));
            dlListBox.append(emptyRow);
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
            row.connect('activated', () => {
                const dlg = openLightbox(window, state, dlItems, idx, {
                    onToastOverlay: fn => { activeLightboxToast = fn; },
                });
                activeLightboxDialog = dlg;
                dlg?.connect('closed', () => {
                    if (activeLightboxDialog === dlg) {
                        activeLightboxDialog = null;
                        activeLightboxToast = null;
                    }
                });
            });

            // Crisp 64x40 async thumbnail preview
            const thumbPic = new Gtk.Picture({
                width_request: 64,
                height_request: 40,
                content_fit: Gtk.ContentFit.COVER,
                can_shrink: true,
                valign: Gtk.Align.CENTER,
                css_classes: ['duvar-dl-thumb'],
            });
            const dlItem = dlItems[idx];
            const cached = engine.getCachedTexture(dlItem.id);
            if (cached) {
                thumbPic.set_paintable(cached);
            } else {
                engine.loadThumbnail(dlItem, cancel).then(tex => {
                    if (!destroyed && !cancel.is_cancelled())
                        thumbPic.set_paintable(tex);
                }).catch(() => {});
            }
            row.add_prefix(thumbPic);

            const suffix = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 4, valign: Gtk.Align.CENTER});
            const btnFolder = new Gtk.Button({
                icon_name: 'folder-open-symbolic',
                tooltip_text: t('common.open_folder'),
                css_classes: ['flat', 'circular'],
            });
            const btnLight = new Gtk.Button({
                icon_name: 'weather-clear-symbolic',
                tooltip_text: t('common.apply_light'),
                css_classes: ['flat', 'circular'],
            });
            const btnDark = new Gtk.Button({
                icon_name: 'weather-clear-night-symbolic',
                tooltip_text: t('common.apply_dark'),
                css_classes: ['flat', 'circular'],
            });
            const btnTrash = new Gtk.Button({
                icon_name: 'user-trash-symbolic',
                tooltip_text: t('common.trash'),
                css_classes: ['flat', 'circular'],
            });
            const uri = Gio.File.new_for_path(rec.path).get_uri();
            btnFolder.connect('clicked', () => {
                const dirUri = Gio.File.new_for_path(GLib.path_get_dirname(rec.path)).get_uri();
                Gtk.show_uri(window, dirUri, Gdk.CURRENT_TIME);
            });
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
                    engine.localInventory.removePath(rec.path);
                    engine.invalidateLocalIndex();
                    if (!rec.manualDrop) state.removeDownloadRecord(rec.item.id, rec.path);
                    else state.notifyFileTrashed(rec.item.id, rec.path);
                    const undoT = new Adw.Toast({
                        title: t('lightbox.toast_trashed'),
                        button_label: t('common.undo'),
                        timeout: 6,
                    });
                    undoT.connect('button-clicked', () => {
                        try {
                            restoreTrashedFile(token);
                            engine.invalidateLocalIndex();
                            if (!rec.manualDrop) state.restoreDownloadRecord(rec);
                            syncDirectoryWatchers();
                            state.toast(t('lightbox.toast_restored'));
                        } catch (e) { state.toast(e.message); }
                    });
                    window.add_toast(undoT);
                } catch (e) { state.toast(e.message); }
            });
            for (const b of [btnFolder, btnLight, btnDark, btnTrash]) suffix.append(b);
            row.add_suffix(suffix);
            dlListBox.append(row);
        });
    };

    const queueStatusText = status => {
        switch (status) {
        case 'downloading': return t('common.downloading');
        case 'done': return t('common.done');
        case 'failed': return t('common.failed');
        case 'cancelled': return t('common.canceled');
        default: return t('common.queued');
        }
    };

    const queueStatusIcon = status => {
        switch (status) {
        case 'downloading': return 'folder-download-symbolic';
        case 'done': return 'object-select-symbolic';
        case 'failed': return 'dialog-error-symbolic';
        case 'cancelled': return 'process-stop-symbolic';
        default: return 'document-open-recent-symbolic';
        }
    };

    const renderQueue = () => {
        let child;
        while ((child = queueListBox.get_first_child()) !== null) queueListBox.remove(child);
        const hasFailed = queue.some(j => j.status === 'failed');
        const hasActive = queue.some(j => j.status === 'downloading');
        qRetryBtn.visible = hasFailed;
        qCancelBtn.visible = hasActive;
        qClearBtn.visible = queue.some(j => j.status !== 'downloading');

        if (queue.length === 0) {
            const emptyQ = new Adw.ActionRow({
                title: GLib.markup_escape_text(t('downloads.queue_empty'), -1),
                sensitive: false,
            });
            emptyQ.add_prefix(new Gtk.Image({icon_name: 'object-select-symbolic', css_classes: ['dim-label']}));
            queueListBox.append(emptyQ);
            return;
        }
        for (const job of queue.slice(0, 16)) {
            const label = queueStatusText(job.status);
            const sub = job.error ? `${label} · ${job.error}` : label;
            const row = new Adw.ActionRow({
                title: GLib.markup_escape_text(job.item?.title || job.id, -1),
                subtitle: GLib.markup_escape_text(sub, -1),
            });
            row.add_prefix(new Gtk.Image({icon_name: queueStatusIcon(job.status)}));
            queueListBox.append(row);
        }
    };

    dlSearch.connect('search-changed', renderDownloads);
    dlRefreshBtn.connect('clicked', () => {
        downloads = loadDownloads();
        rebuildDownloadIndex();
        renderDownloads();
        syncBoundCards({owned: true});
        syncDirectoryWatchers();
    });
    qRetryBtn.connect('clicked', () => {
        const failedJobs = queue.filter(j => j.status === 'failed' && j.item);
        queue = queue.filter(j => j.status !== 'failed');
        saveQueue(queue);
        for (const j of failedJobs) state.enqueueDownload(j.item, j.target ?? null);
        renderQueue();
    });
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
    // 3. FILTERS TAB (Verified icons, compact format row, debounced tags)
    // =========================================================================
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
            renderDownloads();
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
        if (tagFilterTimer) GLib.Source.remove(tagFilterTimer);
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
        renderDownloads();
    });
    tagsGroup.add(incEntry);
    tagsGroup.add(excEntry);
    tagsGroup.add(resetSafeBtn);
    filtersPage.add(tagsGroup);

    // =========================================================================
    // 4. SETTINGS TAB (Consistent icons, cache MiB control, lazy async stats)
    // =========================================================================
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
                        syncDirectoryWatchers();
                        state.onConfigChanged(field === 'local_directory');
                    }
                } catch {}
            });
        });
        row.add_suffix(pickBtn);
        filesGroup.add(row);
        return row;
    };
    addFolderRow('settings.download_dir', 'download_directory', defaultDownloadDir(), 'folder-download-symbolic');
    const localDirRow = addFolderRow('settings.local_dir', 'local_directory', '', 'folder-pictures-symbolic');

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
        rebuildHistoryMenu();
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
        scheduleSave();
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
        scheduleSave();
        refreshCacheStatsAsync();
    });
    cacheGroup.add(memoryLimitRow);

    const cacheExp = new Adw.ExpanderRow({
        title: t('settings.cache_manage'),
        subtitle: '…',
    });
    cacheExp.add_prefix(new Gtk.Image({icon_name: 'preferences-other-symbolic'}));
    const refreshCacheStatsAsync = () => {
        if (destroyed) return;
        const ms = memory.stats();
        const memText = t('settings.memory_stats', {
            count: String(ms.count),
            size: formatBytes(ms.bytes),
            limit: String(ms.limitMib),
        });
        cacheStatsAsync().then(st => {
            if (!destroyed)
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
        renderExploreGrid(false);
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
        try { fd.set_initial_folder(Gio.File.new_for_path(dlDir)); } catch {}
        fd.save(window, null, (_d, res) => {
            try {
                const file = fd.save_finish(res);
                const dest = file?.get_path();
                if (!dest) return;
                exportDiagnosticsAsync(dest)
                    .then(() => state.toast(dest))
                    .catch(e => state.toast(e.message));
            } catch {}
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

    // =========================================================================
    // Compatibility & Summaries sync
    // =========================================================================
    const syncCompatAndSummaries = () => {
        const notes = compatibilityNotes(config, t, {hasWallhavenKey: Boolean(state.wallhavenKey)});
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
        const totalAvail = allSources(config).length;
        sourcesRow.subtitle = GLib.markup_escape_text(
            active.length === 0
                ? t('explore.no_sources')
                : `${active.length} / ${totalAvail} · ${summarizeSourceNames(active, 3)}`,
            -1
        );
        sourcesBtn._labelWidget.label = `${t('common.source')} (${active.length})`;

        const topicCount = (config.policy.general_topics?.length ?? 0) + (config.policy.sensitive_topics?.length ?? 0);
        categoriesBtn._labelWidget.label = topicCount > 0 ? `${t('common.categories')} (${topicCount})` : t('common.categories');
        topicsSummaryRow.subtitle = topicCount > 0
            ? `${topicCount} / 200`
            : t('filters.no_limit');

        // Sync Wallhaven quick category pills & rating pill
        whCatBox.visible = !showingFavorites && Boolean(config.wallhaven);
        syncingWhCats = true;
        for (const tb of whCatToggles) tb.active = Boolean(config.categories[tb._catIdx]);
        syncingWhCats = false;

        const ratingsOn = [];
        if (config.policy.safe) ratingsOn.push(t('filters.sfw_title'));
        if (config.policy.sketchy) ratingsOn.push(t('filters.questionable_title'));
        if (config.policy.adult) ratingsOn.push(t('filters.explicit_title'));
        if (config.policy.unknown) ratingsOn.push(t('filters.unknown_title'));
        ratingSummaryBtn._labelWidget.label = ratingsOn.length > 0 ? ratingsOn.join(' · ') : t('common.off');
        contextRow.visible = !showingFavorites;

        localDirRow.subtitle = GLib.markup_escape_text(config.local_directory || t('settings.not_set'), -1);
        updateAlertBar();
    };

    // Add all 4 gallery pages to PreferencesWindow (5th Colors page added by palette-prefs.js)
    window.add(explorePage);
    window.add(downloadsPage);
    window.add(filtersPage);
    window.add(settingsPage);

    // Keyboard shortcuts: Ctrl+F search, Ctrl+1..5 tabs
    const winKeys = new Gtk.EventControllerKey();
    winKeys.connect('key-pressed', (_c, keyval, _keycode, mod) => {
        if (window.get_visible_dialog?.()) return false;
        if (!(mod & Gdk.ModifierType.CONTROL_MASK)) return false;
        if (keyval === Gdk.KEY_f || keyval === Gdk.KEY_F) {
            window.set_visible_page(explorePage);
            searchEntry.grab_focus();
            return true;
        }
        const idx = keyval - Gdk.KEY_1;
        if (idx >= 0 && idx <= 4) {
            const names = ['explore', 'downloads', 'filters', 'settings', 'colors'];
            window.set_visible_page_name(names[idx]);
            return true;
        }
        return false;
    });
    window.add_controller(winKeys);

    const cleanup = () => {
        if (destroyed) return;
        destroyed = true;
        if (saveTimer) {
            GLib.Source.remove(saveTimer);
            saveTimer = 0;
            saveConfig(config);
        }
        if (searchTimer) { GLib.Source.remove(searchTimer); searchTimer = 0; }
        if (tagFilterTimer) { GLib.Source.remove(tagFilterTimer); tagFilterTimer = 0; }
        if (batchFlushTimer) { GLib.Source.remove(batchFlushTimer); batchFlushTimer = 0; }
        if (deadPruneTimer) { GLib.Source.remove(deadPruneTimer); deadPruneTimer = 0; }
        if (scrollIdleTimer) { GLib.Source.remove(scrollIdleTimer); scrollIdleTimer = 0; }
        pendingDeadPruneIds.clear();
        if (paintIdleId) { GLib.Source.remove(paintIdleId); paintIdleId = 0; }
        paintQueue.length = 0;
        boundListItems.clear();
        uiStateListeners.clear();
        deferredThumbBinds.clear();
        searchPendingQueue.length = 0;
        searchHostActive.clear();
        activeSearchWorkers = 0;
        displayedUrlSet.clear();
        displayedHashSet.clear();
        if (searchCancel) { searchCancel.cancel(); searchCancel = null; }
        if (prefetchCancel) { prefetchCancel.cancel(); prefetchCancel = null; }
        if (dlThumbCancel) { dlThumbCancel.cancel(); dlThumbCancel = null; }
        for (const cancel of activeDownloads.values()) cancel.cancel();
        activeDownloads.clear();
        flushSensitiveCache();
        memory.destroy();
        for (const sid of factorySignals) {
            try { factory.disconnect(sid); } catch {}
        }
        factorySignals.length = 0;
        if (activeLightboxDialog) {
            try { activeLightboxDialog.close(); } catch {}
            activeLightboxDialog = null;
        }
        activeLightboxToast = null;
        activeLightboxSync = null;
        gridView.set_model(null);
        gridView.set_factory(null);
        exploreStore.remove_all();
        engine.destroy();
        if (display)
            Gtk.StyleContext.remove_provider_for_display(display, provider);
    };
    window.connect('close-request', () => { cleanup(); return false; });
    window.connect('destroy', cleanup);

    const refreshOwnedMatches = () => {
        if (destroyed) return;
        const inv = engine.localInventory;
        const updateList = list => {
            for (const item of list) {
                if (!item || item.local) continue;
                const match = inv && inv.size > 0
                    ? inv.matchRemoteItem(item, item._dhash64 || '')
                    : null;
                if (match?.entry) {
                    item._ownedLocal = {
                        path: match.entry.path,
                        uri: match.entry.uri,
                        reason: match.reason,
                        distance: match.distance,
                    };
                } else if (item._ownedLocal) {
                    item._ownedLocal = null;
                }
            }
        };
        updateList(rawItems);
        updateList(config.favorites);
        syncBoundCards({owned: true});
    };

    // Live directory inventory & Gio.FileMonitor watcher for local_directory + download_directory
    const syncDirectoryWatchers = () => {
        if (destroyed) return;
        const dlDir = config.download_directory || defaultDownloadDir();
        const dirs = [dlDir];
        if (config.local_directory && config.local_directory !== dlDir)
            dirs.push(config.local_directory);
        engine.refreshLocalInventoryAsync(config.local_directory, dlDir, downloads).then(() => {
            if (destroyed) return;
            renderDownloads();
            refreshOwnedMatches();
            notifyUiState({type: 'inventory'});
        }).catch(() => {});
        engine.watchDirectories(dirs, () => {
            if (destroyed) return;
            const isRecentOwnDownload = (Date.now() - lastInternalDownloadMs) < 3500;
            engine.refreshLocalInventoryAsync(config.local_directory, dlDir, downloads).then(() => {
                if (destroyed) return;
                renderDownloads();
                if (!isRecentOwnDownload && !showingFavorites && config.local &&
                    config.local_directory && config.local_directory !== dlDir) {
                    const cur = cursors.get('Yerel');
                    if (cur) {
                        cur.page = 0;
                        cur.exhausted = false;
                        cur.failed = false;
                    }
                    startFreshSearch();
                } else {
                    refreshOwnedMatches();
                }
                notifyUiState({type: 'inventory'});
            }).catch(() => {});
        });
    };
    state.syncDirectoryWatchers = syncDirectoryWatchers;

    // Load optional Reddit OAuth2 credentials from GNOME Keyring in background
    loadRedditAuth().catch(() => null).then(auth => {
        if (destroyed || !auth) return;
        state.redditAuth = auth;
        engine.setRedditAuth(auth);
    });
    syncDirectoryWatchers();

    // Startup: only wait briefly (<=1.5s) for keyring when Wallhaven Adult is active;
    // otherwise start searching immediately at 0ms while loading keyring in background.
    syncCompatAndSummaries();
    if (enabledSources(config).length === 0 && config.favorites.length > 0) {
        showingFavorites = true;
        favToggle.active = true;
        loadWallhavenKey().catch(() => '').then(k => {
            if (!destroyed) state.wallhavenKey = k || '';
        });
    } else if (config.wallhaven && config.policy.adult) {
        const bootGen = searchGen;
        loadWallhavenKey().catch(() => '').then(k => {
            if (destroyed) return;
            state.wallhavenKey = k || '';
            syncCompatAndSummaries();
            if (searchGen === bootGen)
                startFreshSearch();
        });
    } else {
        startFreshSearch();
        loadWallhavenKey().catch(() => '').then(k => {
            if (destroyed) return;
            state.wallhavenKey = k || '';
            syncCompatAndSummaries();
        });
    }
}
