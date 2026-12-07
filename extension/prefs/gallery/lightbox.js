import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {matchedTopics} from './catalog.js';
import {saveAndApplyCroppedWallpaper} from './cropper.js';
import {detectDisplayMetrics, formatAspectRatioLabel} from './discovery.js';
import {isPermanentDeadError} from './engine.js';
import {createLightboxUi} from './lightboxHud.js';
import {ratingLabel} from './model.js';
import {applyWallpaper, restoreTrashedFile, trashFile} from './store.js';

export function openLightbox(parent, state, initialItems, startIndex, options = {}) {
    if (!Array.isArray(initialItems) || initialItems.length === 0)
        return null;
    const {t, engine, config} = state;
    const items = initialItems.slice();
    const itemIdSet = new Set(items.map(it => it.id));
    let index = Math.max(0, Math.min(items.length - 1, startIndex));
    const dialogCancel = new Gio.Cancellable();
    let loadCancel = null;
    let prefetchCancel = null;
    let lastNavDir = 1;
    let consecutiveSkips = 0;
    let waitingForMore = false;
    let emptyPageRetries = 0;
    let loadedPixbuf = null;
    let pendingCropTarget = null;
    let pointerPx = null;
    let pulseId = 0;
    let updateStatusText = () => {};

    const ui = createLightboxUi(
        t,
        config,
        items[index],
        () => { if (state.onConfigChanged) state.onConfigChanged(false); },
        () => updateStatusText()
    );
    const {
        dialog, toasts, split, winTitle, zoomOutBtn, zoomToggle, zoomInBtn,
        fitBtn, cropToggle, checkerBtn, infoToggle, drawerBox,
        canvas, progress, hudPill, prevBtn, nextBtn, framingRevealer, framing,
        qualityLabel, lightBtn, darkBtn, bothBtn, uncroppedBtn, favBtn,
        dlBtn, trashBtn, openFolderBtn, sourceBtn,
    } = ui;
    const toast = msg => {
        if (!dialogCancel.is_cancelled()) toasts.add_toast(new Adw.Toast({title: String(msg), timeout: 3}));
    };
    if (options.onToastOverlay) options.onToastOverlay(toast);

    const currentItem = () => items[index];

    let syncingToggle = false;

    updateStatusText = () => {
        const nw = canvas.nativeWidth;
        const nh = canvas.nativeHeight;
        if (nw <= 0 || nh <= 0) return;

        const pct = Math.round(canvas.currentScale * 100);
        const isFree100 = canvas.fitMode === 'free' && Math.abs(canvas.currentScale - 1.0) < 0.03;
        syncingToggle = true;
        zoomToggle.active = isFree100;
        zoomToggle.label = isFree100 || canvas.fitMode === 'free' ? `${pct}%` : '100%';
        syncingToggle = false;

        if (canvas.fitMode === 'fit' && !canvas.cropEnabled) {
            qualityLabel.label = t('lightbox.status_fit', {width: nw, height: nh});
        } else if (canvas.cropEnabled) {
            const cr = canvas.cropRectPx;
            qualityLabel.label = `${nw} × ${nh} → ${cr.width} × ${cr.height} · ${pct}%`;
        } else {
            qualityLabel.label = t('lightbox.status_100', {width: nw, height: nh})
                .replace('100%', `${pct}%`)
                .replace('%100', `%${pct}`);
        }

        const hudParts = [`${pct}%`];
        if (canvas.cropEnabled) {
            const cr = canvas.cropRectPx;
            hudParts.push(`${cr.width}×${cr.height}`);
        } else if (pointerPx) {
            hudParts.push(`(${pointerPx.x}, ${pointerPx.y})`);
        } else {
            hudParts.push(`${nw}×${nh}`);
        }
        hudPill.label = hudParts.join(' · ');
        hudPill.visible = true;
        framing.updateTelemetry();
    };

    canvas.onViewChanged = updateStatusText;
    canvas.onCropChanged = updateStatusText;
    canvas.onPointerPixel = pt => {
        pointerPx = pt;
        if (canvas.nativeWidth > 0) updateStatusText();
    };

    zoomToggle.connect('toggled', () => {
        if (syncingToggle) return;
        if (zoomToggle.active) canvas.setZoom(1.0);
        else canvas.setFit(true);
    });
    zoomInBtn.connect('clicked', () => canvas.zoomBy(1.25));
    zoomOutBtn.connect('clicked', () => canvas.zoomBy(1 / 1.25));
    fitBtn.connect('clicked', () => canvas.setFit(true));

    const setCropMode = active => {
        const next = Boolean(active);
        if (cropToggle.active !== next) cropToggle.active = next;
        canvas.setCropEnabled(next);
        framingRevealer.reveal_child = next;
        uncroppedBtn.visible = next;
        if (!next) pendingCropTarget = null;
        updateNavButtons();
        updateStatusText();
    };

    cropToggle.connect('toggled', () => {
        setCropMode(cropToggle.active);
    });

    // Right-click context popover
    canvas.onRightClick = (x, y) => {
        if (!currentItem()) return;
        const pop = new Gtk.Popover({has_arrow: false});
        pop.set_parent(canvas);
        pop.set_pointing_to(new Gdk.Rectangle({x: Math.round(x), y: Math.round(y), width: 1, height: 1}));
        const menuBox = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 2, margin_top: 4, margin_bottom: 4, margin_start: 4, margin_end: 4});
        const addItem = (label, icon, fn) => {
            const btn = new Gtk.Button({css_classes: ['flat']});
            const row = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8});
            row.append(new Gtk.Image({icon_name: icon}));
            row.append(new Gtk.Label({label, xalign: 0, hexpand: true}));
            btn.set_child(row);
            btn.connect('clicked', () => { pop.popdown(); fn(); });
            menuBox.append(btn);
        };
        addItem(t('lightbox.fit_window'), 'zoom-fit-best-symbolic', () => canvas.setFit(true));
        addItem(t('lightbox.zoom_100'), 'zoom-original-symbolic', () => canvas.setZoom(1.0));
        addItem(t('lightbox.crop_mode'), 'duvar-crop-symbolic', () => setCropMode(!canvas.cropEnabled));
        addItem(t('lightbox.info_drawer'), 'dialog-information-symbolic', () => { split.show_sidebar = !split.show_sidebar; });
        menuBox.append(new Gtk.Separator());
        addItem(t('common.apply_light'), 'weather-clear-symbolic', () => handleApplyAction('light'));
        addItem(t('common.apply_dark'), 'weather-clear-night-symbolic', () => handleApplyAction('dark'));
        addItem(t('common.apply_both'), 'preferences-desktop-wallpaper-symbolic', () => handleApplyAction('both'));
        const cur = currentItem();
        if (cur && !cur.local && !resolveLocalRecord(cur) && !state.isDownloading?.(cur.id)) {
            menuBox.append(new Gtk.Separator());
            addItem(t('common.download'), 'folder-download-symbolic', () => {
                state.enqueueDownload(cur, null);
                toast(t('common.downloading'));
            });
        }
        pop.set_child(menuBox);
        pop.connect('closed', () => pop.unparent());
        pop.popup();
    };

    const populateDrawer = item => {
        let child;
        while ((child = drawerBox.get_first_child()) !== null) drawerBox.remove(child);
        drawerBox.append(new Gtk.Label({label: t('lightbox.info_title'), xalign: 0, css_classes: ['title-4']}));

        const infoGroup = new Adw.PreferencesGroup();
        const addMeta = (k, v) => {
            if (!v) return;
            infoGroup.add(new Adw.ActionRow({
                title: GLib.markup_escape_text(k, -1),
                subtitle: GLib.markup_escape_text(String(v), -1),
                subtitle_selectable: true,
            }));
        };
        addMeta(t('common.source'), item.provider);
        const dispW = canvas.nativeWidth || item.width;
        const dispH = canvas.nativeHeight || item.height;
        if (dispW > 0 && dispH > 0) {
            addMeta(t('lightbox.meta_resolution'), `${dispW} × ${dispH}`);
            addMeta(t('lightbox.meta_aspect'), formatAspectRatioLabel(dispW, dispH));
            const dm = detectDisplayMetrics();
            const ratioDiff = Math.abs((dispW / dispH) - dm.ratio);
            const compatText = ratioDiff <= 0.04 && dispW >= dm.width
                ? t('lightbox.monitor_match_exact', {width: dm.width, height: dm.height})
                : t('lightbox.monitor_match_crop', {width: dm.width, height: dm.height});
            addMeta(t('cropper.monitor_template', {index: 1}), compatText);
        }
        addMeta(t('lightbox.meta_rating'), ratingLabel(item.rating, t));
        addMeta(t('lightbox.meta_author'), item.author);
        addMeta(t('lightbox.meta_license'), item.license);
        drawerBox.append(infoGroup);

        const topics = matchedTopics(item);
        if (topics.length > 0) {
            drawerBox.append(new Gtk.Label({label: t('common.categories'), xalign: 0, css_classes: ['heading']}));
            const tf = new Gtk.FlowBox({
                selection_mode: Gtk.SelectionMode.NONE,
                activate_on_single_click: false,
                column_spacing: 4,
                row_spacing: 4,
                css_classes: ['duvar-clean-flow'],
            });
            for (const tp of topics.slice(0, 12)) {
                const badge = new Gtk.Label({label: tp.title, css_classes: ['duvar-card-badge', 'osd']});
                tf.append(badge);
                const fc = badge.get_parent();
                if (fc) fc.focusable = false;
            }
            drawerBox.append(tf);
        }

        if (Array.isArray(item.tags) && item.tags.length > 0) {
            drawerBox.append(new Gtk.Label({label: t('filters.tag_rules'), xalign: 0, css_classes: ['heading']}));
            const flow = new Gtk.FlowBox({
                selection_mode: Gtk.SelectionMode.NONE,
                activate_on_single_click: false,
                column_spacing: 4,
                row_spacing: 4,
                css_classes: ['duvar-clean-flow'],
            });
            for (const tag of item.tags.slice(0, 32)) {
                const chip = new Gtk.Button({label: tag, css_classes: ['pill', 'flat']});
                chip.connect('clicked', () => {
                    dialog.close();
                    state.searchByTag(tag);
                });
                flow.append(chip);
                const fc = chip.get_parent();
                if (fc) fc.focusable = false;
            }
            drawerBox.append(flow);
        }
    };

    const maybeLoadLazyTags = () => {
        const item = currentItem();
        if (!split.show_sidebar || !item || !item.id?.startsWith('wh:') || Array.isArray(item.tags))
            return;
        engine.fetchWallhavenTags(item, state.wallhavenKey, loadCancel).then(() => {
            if (!dialogCancel.is_cancelled() && currentItem()?.id === item.id)
                populateDrawer(item);
        }).catch(() => {});
    };

    infoToggle.connect('toggled', () => {
        split.show_sidebar = infoToggle.active;
    });
    split.connect('notify::show-sidebar', () => {
        if (infoToggle.active !== split.show_sidebar)
            infoToggle.active = split.show_sidebar;
        if (split.show_sidebar) maybeLoadLazyTags();
    });

    let favSyncing = false;

    const syncFavoriteBtn = item => {
        const isFav = Boolean(item && state.isFavorite(item.id));
        favSyncing = true;
        try {
            if (favBtn.active !== isFav) favBtn.active = isFav;
            favBtn.icon_name = isFav ? 'starred-symbolic' : 'non-starred-symbolic';
            if (isFav) favBtn.add_css_class('duvar-fav-active');
            else favBtn.remove_css_class('duvar-fav-active');
        } finally {
            favSyncing = false;
        }
    };

    const resolveLocalRecord = item => {
        if (!item) return null;
        const dl = state.findDownloaded(item.id);
        if (dl) return dl;
        const ownedPath = typeof item._ownedLocal === 'string' ? item._ownedLocal : item._ownedLocal?.path;
        if (ownedPath && GLib.file_test(ownedPath, GLib.FileTest.IS_REGULAR))
            return {path: ownedPath, item, synthetic: true, ownedLocal: item._ownedLocal};
        if (item.local && item.id?.startsWith('dl_local:') && item.image?.startsWith('file://')) {
            try {
                const p = Gio.File.new_for_uri(item.image).get_path();
                if (p && GLib.file_test(p, GLib.FileTest.IS_REGULAR))
                    return {path: p, item, synthetic: true, manualDrop: true};
            } catch (error) {
                console.error('Duvar lightbox:', error);
            }
        }
        return null;
    };

    const syncLocalButtons = () => {
        const item = currentItem();
        if (!item) {
            lightBtn.sensitive = false;
            darkBtn.sensitive = false;
            bothBtn.sensitive = false;
            cropToggle.sensitive = false;
            favBtn.sensitive = false;
            dlBtn.visible = false;
            trashBtn.visible = false;
            openFolderBtn.visible = false;
            sourceBtn.visible = false;
            return;
        }
        lightBtn.sensitive = true;
        darkBtn.sensitive = true;
        bothBtn.sensitive = true;
        cropToggle.sensitive = true;
        favBtn.sensitive = true;
        const dl = resolveLocalRecord(item);
        const downloading = Boolean(state.isDownloading?.(item.id));
        dlBtn.visible = !item.local && !dl;
        dlBtn.sensitive = !downloading;
        trashBtn.visible = Boolean(dl);
        openFolderBtn.visible = Boolean(dl) || Boolean(item.local);
        sourceBtn.visible = Boolean(item.landing && item.landing.startsWith('https://'));
    };

    const applyUncroppedCurrent = target => {
        const item = currentItem();
        if (!item) return;
        const dl = resolveLocalRecord(item);
        const localUri = item.local ? item.image : dl ? Gio.File.new_for_path(dl.path).get_uri() : null;
        if (localUri) {
            applyWallpaper(localUri, target);
            state.refreshUndoState();
            const key = target === 'light' ? 'lightbox.toast_light_set'
                : target === 'dark' ? 'lightbox.toast_dark_set' : 'lightbox.toast_both_set';
            toast(t(key));
        } else {
            if (state.isDownloading?.(item.id)) return;
            state.enqueueDownload(item, target);
            toast(t('common.downloading'));
        }
    };

    const applyCroppedCurrent = async target => {
        const item = currentItem();
        if (!item || !loadedPixbuf) {
            toast(t('lightbox.loading_original'));
            return;
        }
        try {
            const rawExt = (String(item.image || '').split('?')[0].split('.').pop() || 'jpg').toLowerCase();
            const sourceExt = rawExt === 'png' ? 'png' : 'jpg';
            const res = await saveAndApplyCroppedWallpaper({
                pixbuf: loadedPixbuf,
                itemId: item.id,
                sourceExt,
                cropState: framing.getCropState(),
                targetTheme: target,
            });
            if (dialogCancel.is_cancelled()) return;
            state.refreshUndoState();
            if (!item.local && state.enqueueDownload && !resolveLocalRecord(item) && !state.isDownloading?.(item.id))
                state.enqueueDownload(item, null);
            toast(t('cropper.toast_cropped_applied', {width: res.width, height: res.height}));
            setCropMode(false);
        } catch (err) {
            if (!dialogCancel.is_cancelled()) toast(`${t('common.failed')}: ${err?.message || err}`);
        }
    };

    const handleApplyAction = target => {
        const item = currentItem();
        if (!item) return;
        if (canvas.cropEnabled) {
            applyCroppedCurrent(target).catch(() => {});
            return;
        }
        if (config.behavior?.crop_on_apply) {
            pendingCropTarget = target;
            setCropMode(true);
            return;
        }
        applyUncroppedCurrent(target);
    };

    lightBtn.connect('clicked', () => handleApplyAction('light'));
    darkBtn.connect('clicked', () => handleApplyAction('dark'));
    bothBtn.connect('clicked', () => handleApplyAction('both'));
    uncroppedBtn.connect('clicked', () => {
        const tgt = pendingCropTarget || 'both';
        applyUncroppedCurrent(tgt);
        setCropMode(false);
    });

    favBtn.connect('toggled', () => {
        if (favSyncing) return;
        const item = currentItem();
        if (!item) return;
        const added = state.toggleFavorite(item);
        syncFavoriteBtn(item);
        toast(t(added ? 'lightbox.toast_fav_added' : 'lightbox.toast_fav_removed'));
    });

    dlBtn.connect('clicked', () => {
        const item = currentItem();
        if (!item || state.isDownloading?.(item.id)) return;
        state.enqueueDownload(item, null);
        toast(t('common.downloading'));
    });

    trashBtn.connect('clicked', () => {
        const item = currentItem();
        if (!item) return;
        const dl = resolveLocalRecord(item);
        if (!dl) return;
        const prevOwned = item._ownedLocal;
        try {
            const token = trashFile(dl.path);
            engine.localInventory?.removePath?.(dl.path);
            engine.invalidateLocalIndex?.();
            delete item._ownedLocal;
            if (!dl.synthetic)
                state.removeDownloadRecord(dl.item.id, dl.path);
            else
                state.notifyFileTrashed?.(item.id, dl.path);
            const undoToast = new Adw.Toast({
                title: t('lightbox.toast_trashed'),
                button_label: t('common.undo'),
                timeout: 6,
            });
            undoToast.connect('button-clicked', () => {
                try {
                    restoreTrashedFile(token);
                    engine.invalidateLocalIndex?.();
                    if (!dl.synthetic)
                        state.restoreDownloadRecord(dl);
                    else if (prevOwned)
                        item._ownedLocal = prevOwned;
                    state.syncDirectoryWatchers?.();
                    state.notifyFileRestored?.(item.id);
                    toast(t('lightbox.toast_restored'));
                    if (!dialogCancel.is_cancelled()) {
                        syncLocalButtons();
                        if (currentItem()?.id === item.id && !canvas.texture)
                            loadCurrent();
                    }
                } catch (e) {
                    toast(e.message);
                }
            });
            toasts.add_toast(undoToast);
            syncLocalButtons();
        } catch (e) {
            toast(e.message);
        }
    });

    openFolderBtn.connect('clicked', () => {
        const item = currentItem();
        if (!item) return;
        const dl = resolveLocalRecord(item);
        const path = dl?.path || (item.local ? Gio.File.new_for_uri(item.image).get_path() : null);
        if (!path) return;
        const dirUri = Gio.File.new_for_path(GLib.path_get_dirname(path)).get_uri();
        Gtk.show_uri(parent, dirUri, Gdk.CURRENT_TIME);
    });

    sourceBtn.connect('clicked', () => {
        const url = currentItem()?.landing;
        if (url && url.startsWith('https://'))
            Gtk.show_uri(parent, url, Gdk.CURRENT_TIME);
    });

    const updateNavButtons = () => {
        const canFetchMore = Boolean(options.hasMore?.());
        const hideForCrop = canvas.cropEnabled;
        prevBtn.visible = !hideForCrop && items.length > 1 && index > 0;
        nextBtn.visible = !hideForCrop && ((items.length > 1 && index < items.length - 1) || canFetchMore);
    };

    const maybeRequestMore = () => {
        if (dialogCancel.is_cancelled() || !options.requestMore || !options.hasMore?.()) return;
        if (items.length - 1 - index <= 5)
            options.requestMore();
    };

    const syncLiveItems = () => {
        if (dialogCancel.is_cancelled() || !options.getLiveItems) return;
        const fresh = options.getLiveItems() || [];
        const wasEmpty = items.length === 0;
        let added = 0;
        for (const it of fresh) {
            if (!it?.id || itemIdSet.has(it.id) || engine.isDeadThumb(it.id)) continue;
            itemIdSet.add(it.id);
            items.push(it);
            added++;
        }
        updateNavButtons();
        if (waitingForMore) {
            if (added > 0 && (wasEmpty || index < items.length - 1)) {
                waitingForMore = false;
                emptyPageRetries = 0;
                index = wasEmpty ? 0 : index + 1;
                loadCurrent();
            } else if (!options.isLoading?.()) {
                if (options.hasMore?.() && emptyPageRetries < 3) {
                    emptyPageRetries++;
                    options.requestMore?.();
                } else {
                    waitingForMore = false;
                    emptyPageRetries = 0;
                    progress.visible = false;
                    if (items.length === 0)
                        qualityLabel.label = t('explore.no_results');
                    else
                        updateStatusText();
                    updateNavButtons();
                }
            }
        }
    };

    const unsubItems = options.subscribeItems ? options.subscribeItems(() => syncLiveItems()) : null;

    const unsubUiState = state.subscribeUiState
        ? state.subscribeUiState(() => {
            if (dialogCancel.is_cancelled()) return;
            syncFavoriteBtn(currentItem());
            syncLocalButtons();
        })
        : null;

    const prefetchAhead = () => {
        if (prefetchCancel) {
            prefetchCancel.cancel();
            prefetchCancel = null;
        }
        if (dialogCancel.is_cancelled() || items.length <= 1) return;
        const cancel = prefetchCancel = new Gio.Cancellable();
        for (const offset of [1, 2]) {
            const target = items[index + offset];
            if (!target || target.local || engine.isDeadThumb(target.id) || engine.getCachedTexture(target.id)) continue;
            engine.loadThumbnail(target, cancel).catch(() => {
                if (!dialogCancel.is_cancelled() && !cancel.is_cancelled() && engine.isDeadThumb(target.id))
                    if (options.onDeadItem) options.onDeadItem(target.id);
            });
        }
    };

    const stopPulse = () => {
        if (pulseId) {
            GLib.Source.remove(pulseId);
            pulseId = 0;
        }
        progress.visible = false;
    };

    const startPulse = () => {
        progress.visible = true;
        if (pulseId) return;
        pulseId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
            if (dialogCancel.is_cancelled() || !progress.visible) {
                pulseId = 0;
                return GLib.SOURCE_REMOVE;
            }
            progress.pulse();
            return GLib.SOURCE_CONTINUE;
        });
    };

    const loadCurrent = () => {
        if (loadCancel) {
            loadCancel.cancel();
            loadCancel = null;
        }
        syncLiveItems();
        if (items.length === 0) {
            dialog.title = 'Duvar';
            winTitle.title = 'Duvar';
            winTitle.subtitle = '';
            stopPulse();
            canvas.clear();
            loadedPixbuf = null;
            qualityLabel.label = t('explore.no_results');
            hudPill.visible = false;
            syncFavoriteBtn(null);
            syncLocalButtons();
            updateNavButtons();
            return;
        }
        index = Math.max(0, Math.min(items.length - 1, index));
        const item = currentItem();
        options.onViewed?.(item);
        dialog.title = item.title || 'Duvar';
        winTitle.title = item.title || 'Duvar';
        winTitle.subtitle = `${item.provider || 'Duvar'} · ${index + 1}/${items.length}`;
        updateNavButtons();
        maybeRequestMore();

        syncFavoriteBtn(item);
        syncLocalButtons();

        loadedPixbuf = null;
        pointerPx = null;
        populateDrawer(item);
        zoomToggle.sensitive = false;
        hudPill.visible = false;

        // Stage 1: Show cached thumbnail immediately as placeholder
        const cachedThumb = engine.getCachedTexture(item.id);
        if (cachedThumb) canvas.setPlaceholderTexture(cachedThumb);
        else canvas.clear();

        qualityLabel.label = t('lightbox.loading_original');
        startPulse();

        const cancel = loadCancel = new Gio.Cancellable();
        let originalLoaded = false;

        // Stage 2: Fast progressive preview for large remote images
        if (!item.local && item.preview_url && item.preview_url !== item.image) {
            engine.loadPreview(item, cancel).then(prevTex => {
                if (dialogCancel.is_cancelled() || cancel.is_cancelled() || originalLoaded || !prevTex) return;
                canvas.setPlaceholderTexture(prevTex);
            }).catch(() => {});
        }

        // Stage 3: Full-resolution native pixels + pixbuf (for zero-decode cropping)
        engine.loadOriginalWithPixbuf(item, cancel).then(res => {
            if (dialogCancel.is_cancelled() || cancel.is_cancelled()) return;
            originalLoaded = true;
            consecutiveSkips = 0;
            stopPulse();
            loadedPixbuf = res.pixbuf;
            canvas.setImage(res.texture, res.pixbuf, {resetView: !canvas.cropEnabled, crossfade: true});
            zoomToggle.sensitive = res.width > 0 && res.height > 0;
            updateStatusText();
            populateDrawer(item);
            options.onLoaded?.(item, res.width, res.height);
            prefetchAhead();
        }).catch(err => {
            if (dialogCancel.is_cancelled() || cancel.is_cancelled()) return;
            const isDead = !item.local && (engine.isDeadThumb(item.id) || isPermanentDeadError(err));
            if (isDead) {
                engine._markDeadThumb?.(item.id);
                options.onDeadItem?.(item.id);
                items.splice(index, 1);
                if (lastNavDir > 0 && index >= items.length && options.hasMore?.()) {
                    index = Math.max(0, items.length - 1);
                    waitingForMore = true;
                    qualityLabel.label = t('common.downloading');
                    options.requestMore?.();
                    return;
                }
                if (items.length > 0 && consecutiveSkips < 8) {
                    consecutiveSkips++;
                    if (lastNavDir < 0)
                        index = Math.max(0, Math.min(index - 1, items.length - 1));
                    else
                        index = Math.min(index, items.length - 1);
                    maybeRequestMore();
                    loadCurrent();
                    return;
                }
                if (items.length === 0) {
                    if (options.hasMore?.()) {
                        waitingForMore = true;
                        emptyPageRetries = 0;
                        canvas.clear();
                        qualityLabel.label = t('common.downloading');
                        options.requestMore?.();
                        return;
                    }
                    dialog.title = 'Duvar';
                    winTitle.title = 'Duvar';
                    winTitle.subtitle = '';
                    canvas.clear();
                    stopPulse();
                    qualityLabel.label = t('explore.no_results');
                    syncFavoriteBtn(null);
                    syncLocalButtons();
                    updateNavButtons();
                    return;
                }
                index = Math.max(0, Math.min(index, items.length - 1));
                canvas.clear();
            }
            stopPulse();
            qualityLabel.label = `${t('common.failed')}: ${err.message || err}`;
            updateNavButtons();
        });

        maybeLoadLazyTags();
    };

    const navigate = dir => {
        if (dialogCancel.is_cancelled()) return;
        lastNavDir = dir < 0 ? -1 : 1;
        consecutiveSkips = 0;
        waitingForMore = false;
        emptyPageRetries = 0;
        syncLiveItems();
        let next = index + lastNavDir;
        while (next >= 0 && next < items.length && engine.isDeadThumb(items[next].id)) {
            options.onDeadItem?.(items[next].id);
            items.splice(next, 1);
            if (next < index) index--;
            if (lastNavDir < 0) next--;
        }
        if (next >= 0 && next < items.length) {
            index = next;
            loadCurrent();
            return;
        }
        stopPulse();
        updateNavButtons();
        if (lastNavDir > 0 && options.hasMore?.()) {
            waitingForMore = true;
            startPulse();
            qualityLabel.label = t('common.downloading');
            options.requestMore?.();
        }
    };

    prevBtn.connect('clicked', () => navigate(-1));
    nextBtn.connect('clicked', () => navigate(1));

    // Photoshop-grade keyboard shortcuts (CAPTURE phase)
    const keys = new Gtk.EventControllerKey({propagation_phase: Gtk.PropagationPhase.CAPTURE});
    keys.connect('key-pressed', (_c, keyval, _keycode, mod) => {
        const shift = Boolean(mod & Gdk.ModifierType.SHIFT_MASK);
        if (keyval === Gdk.KEY_space) { canvas.setSpacePan(true); return true; }
        if (keyval === Gdk.KEY_Escape && canvas.cropEnabled) { setCropMode(false); return true; }
        if (keyval === Gdk.KEY_Return || keyval === Gdk.KEY_KP_Enter) {
            if (canvas.cropEnabled) {
                applyCroppedCurrent(pendingCropTarget || 'both').catch(() => {});
                return true;
            }
        }
        if (keyval === Gdk.KEY_Page_Up) { navigate(-1); return true; }
        if (keyval === Gdk.KEY_Page_Down) { navigate(1); return true; }
        if (keyval === Gdk.KEY_Left || keyval === Gdk.KEY_Right || keyval === Gdk.KEY_Up || keyval === Gdk.KEY_Down) {
            if (canvas.cropEnabled) {
                const step = shift ? 1 : 10;
                const dx = keyval === Gdk.KEY_Left ? -step : keyval === Gdk.KEY_Right ? step : 0;
                const dy = keyval === Gdk.KEY_Up ? -step : keyval === Gdk.KEY_Down ? step : 0;
                canvas.nudgeCrop(dx, dy);
                return true;
            }
            if (canvas.fitMode === 'free') {
                const panStep = shift ? 24 : 96;
                const dx = keyval === Gdk.KEY_Left ? panStep : keyval === Gdk.KEY_Right ? -panStep : 0;
                const dy = keyval === Gdk.KEY_Up ? panStep : keyval === Gdk.KEY_Down ? -panStep : 0;
                canvas.panBy(dx, dy, true);
                return true;
            }
            if (keyval === Gdk.KEY_Left) { navigate(-1); return true; }
            if (keyval === Gdk.KEY_Right) { navigate(1); return true; }
        }
        if (keyval === Gdk.KEY_0) { canvas.setFit(true); return true; }
        if (keyval === Gdk.KEY_1) { canvas.setZoom(1.0); return true; }
        if (keyval === Gdk.KEY_2) { canvas.setZoom(2.0); return true; }
        if (keyval === Gdk.KEY_f || keyval === Gdk.KEY_F) { canvas.setFill(true); return true; }
        if (keyval === Gdk.KEY_c || keyval === Gdk.KEY_C) { setCropMode(!canvas.cropEnabled); return true; }
        if (keyval === Gdk.KEY_g || keyval === Gdk.KEY_G) { if (canvas.cropEnabled) framing.cycleGrid(); return true; }
        if (keyval === Gdk.KEY_p || keyval === Gdk.KEY_P) { if (canvas.cropEnabled) framing.toggleDesktopOverlay(); return true; }
        if (keyval === Gdk.KEY_r) { canvas.rotate(90); return true; }
        if (keyval === Gdk.KEY_R) { canvas.rotate(-90); return true; }
        if (keyval === Gdk.KEY_h || keyval === Gdk.KEY_H) { canvas.toggleFlipH(); return true; }
        if (keyval === Gdk.KEY_v || keyval === Gdk.KEY_V) { canvas.toggleFlipV(); return true; }
        if (keyval === Gdk.KEY_t || keyval === Gdk.KEY_T) { checkerBtn.active = !checkerBtn.active; return true; }
        if (keyval === Gdk.KEY_i || keyval === Gdk.KEY_I) { split.show_sidebar = !split.show_sidebar; return true; }
        if (keyval === Gdk.KEY_plus || keyval === Gdk.KEY_equal) { canvas.zoomBy(1.25); return true; }
        if (keyval === Gdk.KEY_minus) { canvas.zoomBy(1 / 1.25); return true; }
        return false;
    });
    keys.connect('key-released', (_c, keyval) => {
        if (keyval === Gdk.KEY_space) canvas.setSpacePan(false);
    });
    dialog.add_controller(keys);

    dialog.connect('closed', () => {
        dialogCancel.cancel();
        stopPulse();
        if (options.onToastOverlay) options.onToastOverlay(null);
        if (unsubItems)
            unsubItems();
        if (unsubUiState)
            unsubUiState();
        if (loadCancel) {
            loadCancel.cancel();
            loadCancel = null;
        }
        if (prefetchCancel) {
            prefetchCancel.cancel();
            prefetchCancel = null;
        }
        canvas.clear();
    });

    loadCurrent();
    dialog.present(parent);
    return dialog;
}
