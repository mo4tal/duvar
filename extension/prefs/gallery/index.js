import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {createI18n} from '../i18n.js';
import {
    canonicalImageFingerprint, contentHashFingerprint, detectDisplayMetrics,
    DiscoveryMemory, SeenFlag,
} from './discovery.js';
import {createDownloadsSection} from './downloadsSection.js';
import {GalleryEngine} from './engine.js';
import {createExploreSection} from './exploreSection.js';
import {createFiltersSection} from './filtersSection.js';
import {
    compatibilityNotes, enabledSources, Rating, ratingLabel,
} from './model.js';
import {loadRedditAuth} from './redditAuth.js';
import {createSettingsSection} from './settingsSection.js';
import {
    applyWallpaper, cleanupStoreTimers, defaultDownloadDir, flushSensitiveCache,
    loadConfig, loadDownloads, loadQueue, loadWallhavenKey, saveConfig,
    saveConfigAsync, saveDownloads, saveQueue,
} from './store.js';
import {GALLERY_CSS} from './styles.js';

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

    const uiStateListeners = new Set();
    let saveTimer = 0;

    const ctx = {
        window,
        settings,
        extPath,
        i18n,
        t,
        config,
        engine,
        memory,
        displayMetrics,
        destroyed: false,
        searchCancel: null,
        prefetchCancel: null,
        dlThumbCancel: null,
        searchTimer: 0,
        batchFlushTimer: 0,
        deadPruneTimer: 0,
        scrollIdleTimer: 0,
        scrollResetIdleId: 0,
        paintIdleId: 0,
        pendingDeadPruneIds: new Set(),
        randomSeed: Math.floor(Math.random() * 1e9) || 1,
        showingFavorites: false,
        exploreDirtyWhileFav: false,
        suppressScrollUntilMs: 0,
        lastScrollValue: 0,
        lastAutoFetchMs: 0,
        isUserScrolling: false,
        autoSkipRounds: 0,
        MAX_AUTO_SKIP_ROUNDS: 5,
        searchFetchOrder: config.gallery_order || 'source',
        activeSearchWorkers: 0,
        searchPendingQueue: [],
        searchHostActive: new Map(),
        displayedIds: [],
        displayedIdSet: new Set(),
        displayedUrlSet: new Set(),
        displayedHashSet: new Set(),
        pendingBatchItems: [],
        boundListItems: new Set(),
        deferredThumbBinds: new Map(),
        paintQueue: [],
        wallhavenKeyNotice: false,
        providerErrors: new Map(),
        rawItems: [],
        seenIds: new Set(),
        cursors: new Map(),
        downloads: loadDownloads(),
        downloadedById: new Map(),
        queue: loadQueue().map(j => (
            j && j.status === 'downloading'
                ? {...j, status: 'failed', error: j.error || 'Interrupted'}
                : j
        )),
        activeDownloads: new Map(),
        lastInternalDownloadMs: 0,
        suppressSearchChanged: false,
        suppressFavToggle: false,
        syncingWhCats: false,
        searchGen: 0,
        activeLightboxDialog: null,
        activeLightboxToast: null,
        activeLightboxSync: null,
        exploreStore: null,
        exploreScroll: null,
        filtersPage: null,
        topicsSummaryRow: null,
        renderDownloads: () => {},
        renderQueue: () => {},
        renderExploreGrid: () => {},
        startFreshSearch: () => {},
        rebuildHistoryMenu: () => {},
        syncDirectoryWatchers: () => {},
        syncSettingsSummaries: () => {},
        updateAlertBar: () => {},
        emptyExplore: () => {},
        updateFooterOnly: () => {},
        prefetchBelowViewport: () => {},
        flushDeferredThumbBinds: () => {},
        schedulePruneDeadCard: () => {},
        flushDeadCardPrune: () => {},
    };

    ctx.trackDisplayedItem = it => {
        if (!it?.id)
            return;
        ctx.displayedIdSet.add(it.id);
        if (!it.local) {
            const fp = canonicalImageFingerprint(it);
            if (fp)
                ctx.displayedUrlSet.add(fp);
            const ch = contentHashFingerprint(it);
            if (ch)
                ctx.displayedHashSet.add(ch);
        }
    };

    ctx.isAlreadyDisplayed = it => {
        if (!it?.id)
            return true;
        if (ctx.displayedIdSet.has(it.id))
            return true;
        if (!it.local) {
            const fp = canonicalImageFingerprint(it);
            if (fp && ctx.displayedUrlSet.has(fp))
                return true;
            const ch = contentHashFingerprint(it);
            if (ch && ctx.displayedHashSet.has(ch))
                return true;
        }
        return false;
    };

    ctx.resetDisplayedTracking = () => {
        ctx.displayedIds = [];
        ctx.displayedIdSet.clear();
        ctx.displayedUrlSet.clear();
        ctx.displayedHashSet.clear();
    };

    ctx.rebuildDownloadIndex = () => {
        ctx.downloadedById = new Map();
        for (const d of ctx.downloads) {
            if (d?.item?.id && d.path && GLib.file_test(d.path, GLib.FileTest.IS_REGULAR))
                ctx.downloadedById.set(d.item.id, d);
        }
    };
    ctx.rebuildDownloadIndex();

    const notifyUiState = event => {
        if (ctx.destroyed)
            return;
        for (const cb of [...uiStateListeners]) {
            try {
                cb(event);
            } catch (error) {
                console.error('Duvar uiState listener:', error);
            }
        }
    };

    const isItemOwned = item => {
        if (!item || item.local)
            return false;
        if (ctx.downloadedById.has(item.id))
            return true;
        const ownedPath = typeof item._ownedLocal === 'string'
            ? item._ownedLocal
            : item._ownedLocal?.path;
        if (ownedPath) {
            if (GLib.file_test(ownedPath, GLib.FileTest.IS_REGULAR))
                return true;
            item._ownedLocal = null;
        }
        return false;
    };

    ctx.syncCardFavorite = (refs, item) => {
        if (!refs || !item)
            return;
        const isFav = state.isFavorite(item.id);
        refs.syncingFav = true;
        try {
            if (refs.fav.active !== isFav)
                refs.fav.active = isFav;
            refs.fav.icon_name = isFav ? 'starred-symbolic' : 'non-starred-symbolic';
            if (isFav)
                refs.fav.add_css_class('duvar-fav-active');
            else
                refs.fav.remove_css_class('duvar-fav-active');
        } finally {
            refs.syncingFav = false;
        }
    };

    ctx.syncCardOwned = (refs, item) => {
        if (refs && item)
            refs.ownedBadge.visible = isItemOwned(item);
    };

    ctx.syncCardSubtitle = (refs, item) => {
        if (!refs || !item)
            return;
        const dims = item.width > 0 && item.height > 0 ? `${item.width} × ${item.height}` : '';
        refs.subLbl.label = dims ? `${item.provider} · ${dims}` : item.provider;
    };

    ctx.syncBoundCards = ({favorites = false, owned = false, dims = false, itemId = null} = {}) => {
        if (ctx.destroyed)
            return;
        for (const listItem of ctx.boundListItems) {
            const refs = listItem._refs;
            const item = refs?.item;
            if (!item || (itemId && item.id !== itemId))
                continue;
            if (favorites)
                ctx.syncCardFavorite(refs, item);
            if (owned)
                ctx.syncCardOwned(refs, item);
            if (dims)
                ctx.syncCardSubtitle(refs, item);
        }
    };

    const clearOwnedRef = (itemId, trashedPath = null) => {
        const shouldClear = it => {
            if (!it || !it._ownedLocal)
                return false;
            if (itemId && it.id === itemId)
                return true;
            const p = typeof it._ownedLocal === 'string' ? it._ownedLocal : it._ownedLocal?.path;
            return Boolean(trashedPath && p === trashedPath);
        };
        for (const it of ctx.rawItems) {
            if (shouldClear(it))
                it._ownedLocal = null;
        }
        for (const it of config.favorites) {
            if (shouldClear(it))
                it._ownedLocal = null;
        }
        for (const listItem of ctx.boundListItems) {
            const it = listItem._refs?.item;
            if (shouldClear(it))
                it._ownedLocal = null;
        }
    };

    ctx.scheduleSave = () => {
        if (saveTimer) {
            GLib.Source.remove(saveTimer);
            saveTimer = 0;
        }
        saveTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            saveTimer = 0;
            saveConfigAsync(config).catch(() => {});
            return GLib.SOURCE_REMOVE;
        });
    };

    let explorePageRef = null;
    let searchEntryRef = null;
    let favToggleRef = null;

    const state = ctx.state = {
        t,
        i18n,
        config,
        settings,
        engine,
        wallhavenKey: '',
        redditAuth: null,
        toast: msg => {
            if (ctx.destroyed)
                return;
            if (ctx.activeLightboxToast) {
                ctx.activeLightboxToast(String(msg));
                return;
            }
            window.add_toast(new Adw.Toast({title: String(msg), timeout: 3}));
        },
        subscribeUiState: cb => {
            if (!cb)
                return () => {};
            uiStateListeners.add(cb);
            return () => uiStateListeners.delete(cb);
        },
        isDownloading: id => ctx.activeDownloads.has(id),
        isFavorite: id => config.favorites.some(f => f.id === id),
        findDownloaded: id => {
            const hit = ctx.downloadedById.get(id);
            if (hit)
                return hit;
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
                if (config.favorites.length > 128)
                    config.favorites.length = 128;
                added = true;
                memory.recordEngagement(item, SeenFlag.FAVORITED, 5);
            }
            ctx.scheduleSave();
            if (ctx.showingFavorites)
                ctx.renderExploreGrid(false);
            ctx.syncBoundCards({favorites: true});
            notifyUiState({type: 'favorite', itemId: item.id, added});
            return added;
        },
        removeDownloadRecord(itemId, trashedPath = null) {
            const existing = ctx.downloadedById.get(itemId);
            clearOwnedRef(itemId, trashedPath || existing?.path || null);
            ctx.downloads = ctx.downloads.filter(d => d.item?.id !== itemId);
            ctx.rebuildDownloadIndex();
            saveDownloads(ctx.downloads);
            ctx.renderDownloads();
            ctx.syncBoundCards({owned: true});
            notifyUiState({type: 'download-removed', itemId});
        },
        restoreDownloadRecord(rec) {
            if (!ctx.downloads.some(d => d.item?.id === rec.item?.id)) {
                ctx.downloads.unshift(rec);
                ctx.rebuildDownloadIndex();
                saveDownloads(ctx.downloads);
                ctx.renderDownloads();
            }
            ctx.syncBoundCards({owned: true});
            notifyUiState({type: 'download-restored', itemId: rec?.item?.id});
        },
        notifyFileTrashed(itemId, trashedPath = null) {
            clearOwnedRef(itemId, trashedPath);
            ctx.rebuildDownloadIndex();
            ctx.renderDownloads();
            ctx.syncBoundCards({owned: true});
            notifyUiState({type: 'file-trashed', itemId});
        },
        notifyFileRestored(itemId = null) {
            ctx.rebuildDownloadIndex();
            ctx.renderDownloads();
            ctx.syncBoundCards({owned: true});
            notifyUiState({type: 'file-restored', itemId});
        },
        enqueueDownload(item, applyTarget) {
            if (ctx.activeDownloads.has(item.id))
                return;
            const job = {
                id: `${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
                item,
                target: applyTarget,
                status: 'downloading',
                error: '',
                created_at: Math.floor(Date.now() / 1000),
            };
            ctx.queue.unshift(job);
            if (ctx.queue.length > 64)
                ctx.queue.length = 64;
            saveQueue(ctx.queue);
            ctx.renderQueue();

            const cancel = new Gio.Cancellable();
            ctx.activeDownloads.set(item.id, cancel);
            notifyUiState({type: 'download-start', itemId: item.id});
            const destDir = config.download_directory || defaultDownloadDir();
            engine.downloadWallpaper(item, destDir, cancel).then(res => {
                ctx.lastInternalDownloadMs = Date.now();
                ctx.activeDownloads.delete(item.id);
                job.status = 'done';
                job.path = res.path;
                saveQueue(ctx.queue);
                if (ctx.destroyed)
                    return;
                const enriched = {
                    ...item,
                    width: res.width || item.width,
                    height: res.height || item.height,
                };
                if (res.width > 0 && res.height > 0 && (!item.width || !item.height)) {
                    item.width = res.width;
                    item.height = res.height;
                }
                memory.recordEngagement(
                    enriched,
                    applyTarget ? (SeenFlag.DOWNLOADED | SeenFlag.APPLIED) : SeenFlag.DOWNLOADED,
                    applyTarget ? 8 : 4
                );
                ctx.downloads = ctx.downloads.filter(d => d.item?.id !== item.id);
                ctx.downloads.unshift({
                    item: enriched,
                    path: res.path,
                    width: res.width,
                    height: res.height,
                    bytes: res.bytes,
                    downloaded_at: Math.floor(Date.now() / 1000),
                });
                ctx.rebuildDownloadIndex();
                saveDownloads(ctx.downloads);
                ctx.renderDownloads();
                ctx.renderQueue();
                ctx.syncBoundCards({owned: true, dims: true, itemId: item.id});
                notifyUiState({type: 'download-done', itemId: item.id});
                if (applyTarget) {
                    applyWallpaper(res.uri, applyTarget);
                    state.refreshUndoState();
                    const key = applyTarget === 'light'
                        ? 'lightbox.toast_light_set'
                        : applyTarget === 'dark' ? 'lightbox.toast_dark_set' : 'lightbox.toast_both_set';
                    state.toast(t(key));
                }
            }).catch(err => {
                ctx.activeDownloads.delete(item.id);
                job.status = cancel.is_cancelled() ? 'cancelled' : 'failed';
                job.error = String(err?.message || err);
                if (ctx.destroyed)
                    return;
                saveQueue(ctx.queue);
                ctx.renderQueue();
                notifyUiState({type: 'download-end', itemId: item.id});
                if (!cancel.is_cancelled())
                    state.toast(`${t('common.failed')}: ${job.error}`);
            });
        },
        onConfigChanged(reloadExplore = false) {
            memory.setOptions(config.memory_mib || 1024, config.remember_sensitive);
            ctx.scheduleSave();
            ctx.syncCompatAndSummaries();
            if (reloadExplore) {
                if (ctx.showingFavorites) {
                    ctx.exploreDirtyWhileFav = true;
                    ctx.renderExploreGrid(false);
                } else {
                    ctx.exploreDirtyWhileFav = false;
                    ctx.startFreshSearch();
                }
            }
        },
        searchByTag(tag) {
            ctx.suppressSearchChanged = true;
            searchEntryRef.text = tag;
            ctx.suppressSearchChanged = false;
            config.query = tag;
            ctx.scheduleSave();
            ctx.showingFavorites = false;
            ctx.exploreDirtyWhileFav = false;
            ctx.suppressFavToggle = true;
            if (favToggleRef.active)
                favToggleRef.active = false;
            ctx.suppressFavToggle = false;
            ctx.syncCompatAndSummaries();
            window.set_visible_page(explorePageRef);
            ctx.startFreshSearch();
        },
        syncDirectoryWatchers: () => {},
        refreshUndoState: () => {},
    };

    const explore = createExploreSection(ctx);
    explorePageRef = explore.explorePage;
    searchEntryRef = explore.searchEntry;
    favToggleRef = explore.favToggle;

    const {downloadsPage} = createDownloadsSection(ctx);
    const {filtersPage, cleanupFilters} = createFiltersSection(ctx);
    ctx.filtersPage = filtersPage;
    const {settingsPage} = createSettingsSection(ctx);

    ctx.syncCompatAndSummaries = () => {
        const notes = compatibilityNotes(config, t, {hasWallhavenKey: Boolean(state.wallhavenKey)});
        explore.compatBar.visible = !ctx.showingFavorites && notes.length > 0;
        explore.compatLabel.label = notes.join(' · ');
        const activeNames = enabledSources(config);
        explore.sourcesBtn._labelWidget.label = activeNames.length
            ? `${t('common.manage_sources')} (${activeNames.length})`
            : t('common.manage_sources');
        const topicCount = (config.policy.general_topics?.length ?? 0) +
            (config.policy.sensitive_topics?.length ?? 0);
        explore.categoriesBtn._labelWidget.label = topicCount
            ? `${t('common.categories')} (${topicCount})`
            : t('common.categories');
        explore.whCatBox.visible = !ctx.showingFavorites &&
            activeNames.some(s => s.adapter === 'wallhaven');
        ctx.syncingWhCats = true;
        for (let i = 0; i < 3; i++) {
            if (explore.whCatToggles[i].active !== Boolean(config.categories[i]))
                explore.whCatToggles[i].active = Boolean(config.categories[i]);
        }
        ctx.syncingWhCats = false;
        const allowedLabels = [ratingLabel(Rating.SAFE, t)];
        if (config.policy.sketchy)
            allowedLabels.push(ratingLabel(Rating.SKETCHY, t));
        if (config.policy.adult)
            allowedLabels.push(ratingLabel(Rating.ADULT, t));
        if (config.policy.unknown)
            allowedLabels.push(ratingLabel(Rating.UNKNOWN, t));
        explore.ratingSummaryBtn.label = allowedLabels.join(' + ');
        explore.contextRow.visible = !ctx.showingFavorites;
        explore.updateAlertBar();
        ctx.syncSettingsSummaries();
    };

    window.add(explorePageRef);
    window.add(downloadsPage);
    window.add(filtersPage);
    window.add(settingsPage);

    const winKeys = new Gtk.EventControllerKey();
    winKeys.connect('key-pressed', (_c, keyval, _keycode, mod) => {
        if (window.get_visible_dialog())
            return false;
        if (!(mod & Gdk.ModifierType.CONTROL_MASK))
            return false;
        if (keyval === Gdk.KEY_f || keyval === Gdk.KEY_F) {
            window.set_visible_page(explorePageRef);
            searchEntryRef.grab_focus();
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
        if (ctx.destroyed)
            return;
        ctx.destroyed = true;
        if (saveTimer) {
            GLib.Source.remove(saveTimer);
            saveTimer = 0;
            saveConfig(config);
        }
        if (ctx.searchTimer) { GLib.Source.remove(ctx.searchTimer); ctx.searchTimer = 0; }
        if (ctx.batchFlushTimer) { GLib.Source.remove(ctx.batchFlushTimer); ctx.batchFlushTimer = 0; }
        if (ctx.deadPruneTimer) { GLib.Source.remove(ctx.deadPruneTimer); ctx.deadPruneTimer = 0; }
        if (ctx.scrollIdleTimer) { GLib.Source.remove(ctx.scrollIdleTimer); ctx.scrollIdleTimer = 0; }
        if (ctx.scrollResetIdleId) { GLib.Source.remove(ctx.scrollResetIdleId); ctx.scrollResetIdleId = 0; }
        if (ctx.paintIdleId) { GLib.Source.remove(ctx.paintIdleId); ctx.paintIdleId = 0; }
        cleanupFilters();
        cleanupStoreTimers();
        ctx.pendingDeadPruneIds.clear();
        ctx.paintQueue.length = 0;
        ctx.boundListItems.clear();
        uiStateListeners.clear();
        ctx.deferredThumbBinds.clear();
        ctx.searchPendingQueue.length = 0;
        ctx.searchHostActive.clear();
        ctx.activeSearchWorkers = 0;
        ctx.displayedUrlSet.clear();
        ctx.displayedHashSet.clear();
        if (ctx.searchCancel) { ctx.searchCancel.cancel(); ctx.searchCancel = null; }
        if (ctx.prefetchCancel) { ctx.prefetchCancel.cancel(); ctx.prefetchCancel = null; }
        if (ctx.dlThumbCancel) { ctx.dlThumbCancel.cancel(); ctx.dlThumbCancel = null; }
        for (const cancel of ctx.activeDownloads.values())
            cancel.cancel();
        ctx.activeDownloads.clear();
        flushSensitiveCache();
        memory.destroy();
        for (const sid of explore.factorySignals)
            explore.factory.disconnect(sid);
        explore.factorySignals.length = 0;
        if (ctx.activeLightboxDialog) {
            ctx.activeLightboxDialog.close();
            ctx.activeLightboxDialog = null;
        }
        ctx.activeLightboxToast = null;
        ctx.activeLightboxSync = null;
        explore.gridView.set_model(null);
        explore.gridView.set_factory(null);
        explore.exploreStore.remove_all();
        engine.destroy();
        if (display)
            Gtk.StyleContext.remove_provider_for_display(display, provider);
    };
    window.connect('close-request', () => {
        cleanup();
        return false;
    });
    window.connect('destroy', cleanup);

    const refreshOwnedMatches = () => {
        if (ctx.destroyed)
            return;
        const inv = engine.localInventory;
        const updateList = list => {
            for (const item of list) {
                if (!item || item.local)
                    continue;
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
        updateList(ctx.rawItems);
        updateList(config.favorites);
        ctx.syncBoundCards({owned: true});
    };

    const syncDirectoryWatchers = () => {
        if (ctx.destroyed)
            return;
        const dlDir = config.download_directory || defaultDownloadDir();
        const dirs = [dlDir];
        if (config.local_directory && config.local_directory !== dlDir)
            dirs.push(config.local_directory);
        engine.refreshLocalInventoryAsync(config.local_directory, dlDir, ctx.downloads).then(() => {
            if (ctx.destroyed)
                return;
            ctx.renderDownloads();
            refreshOwnedMatches();
            notifyUiState({type: 'inventory'});
        }).catch(() => {});
        engine.watchDirectories(dirs, () => {
            if (ctx.destroyed)
                return;
            const isRecentOwnDownload = (Date.now() - ctx.lastInternalDownloadMs) < 3500;
            engine.refreshLocalInventoryAsync(config.local_directory, dlDir, ctx.downloads).then(() => {
                if (ctx.destroyed)
                    return;
                ctx.renderDownloads();
                if (!isRecentOwnDownload && !ctx.showingFavorites && config.local &&
                    config.local_directory && config.local_directory !== dlDir) {
                    const cur = ctx.cursors.get('Yerel');
                    if (cur) {
                        cur.page = 0;
                        cur.exhausted = false;
                        cur.failed = false;
                    }
                    ctx.startFreshSearch();
                } else {
                    refreshOwnedMatches();
                }
                notifyUiState({type: 'inventory'});
            }).catch(() => {});
        });
    };
    ctx.syncDirectoryWatchers = syncDirectoryWatchers;
    state.syncDirectoryWatchers = syncDirectoryWatchers;

    loadRedditAuth().catch(() => null).then(auth => {
        if (ctx.destroyed || !auth)
            return;
        state.redditAuth = auth;
        engine.setRedditAuth(auth);
    });
    syncDirectoryWatchers();

    ctx.syncCompatAndSummaries();
    if (enabledSources(config).length === 0 && config.favorites.length > 0) {
        ctx.showingFavorites = true;
        favToggleRef.active = true;
        loadWallhavenKey().catch(() => '').then(k => {
            if (!ctx.destroyed)
                state.wallhavenKey = k || '';
        });
    } else if (config.wallhaven && config.policy.adult) {
        const bootGen = ctx.searchGen;
        loadWallhavenKey().catch(() => '').then(k => {
            if (ctx.destroyed)
                return;
            state.wallhavenKey = k || '';
            ctx.syncCompatAndSummaries();
            if (ctx.searchGen === bootGen)
                ctx.startFreshSearch();
        });
    } else {
        ctx.startFreshSearch();
        loadWallhavenKey().catch(() => '').then(k => {
            if (ctx.destroyed)
                return;
            state.wallhavenKey = k || '';
            ctx.syncCompatAndSummaries();
        });
    }
}
