// Pro Lightbox preview dialog: progressive thumb -> preview -> native pixels,
// cursor-anchored wheel zoom, drag-to-pan, touch pinch zoom, right-click popover,
// <-/-> browsing, lazy Wallhaven tag fetch, and OverlaySplitView drawer.
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {matchedTopics} from './catalog.js';
import {ratingLabel} from './model.js';
import {isPermanentDeadError} from './providers.js';
import {applyWallpaper, restoreTrashedFile, trashFile} from './store.js';

export function openLightbox(parent, state, initialItems, startIndex, options = {}) {
    if (!Array.isArray(initialItems) || initialItems.length === 0) return null;
    const {t, engine, config} = state;
    const items = initialItems.slice();
    const itemIdSet = new Set(items.map(it => it.id));
    let index = Math.max(0, Math.min(items.length - 1, startIndex));
    let loadCancel = null;
    let prefetchCancel = null;
    let closed = false;
    let lastNavDir = 1;
    let consecutiveSkips = 0;
    let waitingForMore = false;
    let emptyPageRetries = 0;
    let zoomFactor = 0; // 0 = fit to window, >0 = explicit zoom factor
    let nativeW = 0;
    let nativeH = 0;
    let lastMouseX = 0;
    let lastMouseY = 0;
    let dragStartX = 0;
    let dragStartY = 0;
    let pinchBase = 1.0;

    const dialog = new Adw.Dialog({
        title: items[index].title || 'Duvar',
        content_width: 1100,
        content_height: 780,
    });
    const toasts = new Adw.ToastOverlay();
    const toolbar = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    const winTitle = new Adw.WindowTitle({
        title: items[index].title || 'Duvar',
        subtitle: items[index].provider || '',
    });
    header.set_title_widget(winTitle);

    // Linked zoom pill controls: [-] [100%] [+] [Fit]
    const zoomBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, css_classes: ['linked']});
    const zoomOutBtn = new Gtk.Button({
        icon_name: 'zoom-out-symbolic',
        tooltip_text: t('lightbox.zoom_out'),
    });
    const zoomToggle = new Gtk.ToggleButton({
        label: '100%',
        sensitive: false,
        tooltip_text: t('lightbox.zoom_100'),
    });
    const zoomInBtn = new Gtk.Button({
        icon_name: 'zoom-in-symbolic',
        tooltip_text: t('lightbox.zoom_in'),
    });
    const fitBtn = new Gtk.Button({
        icon_name: 'zoom-fit-best-symbolic',
        tooltip_text: t('lightbox.fit_window'),
    });
    for (const b of [zoomOutBtn, zoomToggle, zoomInBtn, fitBtn]) zoomBox.append(b);
    header.pack_start(zoomBox);

    const infoToggle = new Gtk.ToggleButton({
        icon_name: 'dialog-information-symbolic',
        tooltip_text: t('lightbox.info_drawer'),
    });
    header.pack_end(infoToggle);
    toolbar.add_top_bar(header);

    // Collapsible right-hand metadata/tags drawer
    const split = new Adw.OverlaySplitView({
        sidebar_position: Gtk.PackType.END,
        show_sidebar: false,
        min_sidebar_width: 280,
        max_sidebar_width: 360,
    });

    const drawerScroll = new Gtk.ScrolledWindow({hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true});
    const drawerBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 12,
        margin_top: 14,
        margin_bottom: 14,
        margin_start: 14,
        margin_end: 14,
    });
    drawerScroll.set_child(drawerBox);
    split.set_sidebar(drawerScroll);

    // Main canvas overlay (image + floating prev/next + spinner)
    const overlay = new Gtk.Overlay({hexpand: true, vexpand: true, css_classes: ['duvar-lightbox-canvas']});
    const scroll = new Gtk.ScrolledWindow({
        hexpand: true,
        vexpand: true,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
        vscrollbar_policy: Gtk.PolicyType.NEVER,
    });
    const picture = new Gtk.Picture({
        can_shrink: true,
        content_fit: Gtk.ContentFit.CONTAIN,
        hexpand: true,
        vexpand: true,
    });
    if (config.behavior.checkerboard)
        picture.add_css_class('duvar-checkerboard');
    scroll.set_child(picture);
    overlay.set_child(scroll);

    const spinner = new Gtk.Spinner({
        spinning: false,
        visible: false,
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
        width_request: 36,
        height_request: 36,
    });
    overlay.add_overlay(spinner);

    const prevBtn = new Gtk.Button({
        icon_name: 'go-previous-symbolic',
        tooltip_text: t('lightbox.prev_image'),
        halign: Gtk.Align.START,
        valign: Gtk.Align.CENTER,
        margin_start: 12,
        css_classes: ['osd', 'circular', 'duvar-nav-btn'],
    });
    const nextBtn = new Gtk.Button({
        icon_name: 'go-next-symbolic',
        tooltip_text: t('lightbox.next_image'),
        halign: Gtk.Align.END,
        valign: Gtk.Align.CENTER,
        margin_end: 12,
        css_classes: ['osd', 'circular', 'duvar-nav-btn'],
    });
    overlay.add_overlay(prevBtn);
    overlay.add_overlay(nextBtn);

    // Bottom status + action bar
    const mainCol = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 0});
    mainCol.append(overlay);

    const bottom = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        css_classes: ['duvar-lightbox-bottom'],
    });
    const statusRow = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 12});
    const qualityLabel = new Gtk.Label({
        xalign: 0,
        hexpand: true,
        css_classes: ['caption', 'dim-label'],
    });
    const hintLabel = new Gtk.Label({
        label: t('lightbox.controls_hint'),
        xalign: 1,
        css_classes: ['caption', 'dim-label'],
    });
    statusRow.append(qualityLabel);
    statusRow.append(hintLabel);

    const actions = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        halign: Gtk.Align.CENTER,
    });
    const lightBtn = new Gtk.Button({
        css_classes: ['duvar-action-btn'],
    });
    const lightBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
    lightBox.append(new Gtk.Image({icon_name: 'weather-clear-symbolic'}));
    lightBox.append(new Gtk.Label({label: t('common.apply_light')}));
    lightBtn.set_child(lightBox);
    lightBtn.tooltip_text = t('common.apply_light');

    const darkBtn = new Gtk.Button({
        css_classes: ['suggested-action', 'duvar-action-btn'],
    });
    const darkBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
    darkBox.append(new Gtk.Image({icon_name: 'weather-clear-night-symbolic'}));
    darkBox.append(new Gtk.Label({label: t('common.apply_dark')}));
    darkBtn.set_child(darkBox);
    darkBtn.tooltip_text = t('common.apply_dark');

    const sep = new Gtk.Separator({orientation: Gtk.Orientation.VERTICAL});
    const favBtn = new Gtk.ToggleButton({
        icon_name: 'non-starred-symbolic',
        tooltip_text: t('explore.favorites_tooltip'),
        css_classes: ['circular', 'duvar-icon-btn'],
    });
    const dlBtn = new Gtk.Button({
        icon_name: 'folder-download-symbolic',
        tooltip_text: t('common.download'),
        css_classes: ['circular', 'duvar-icon-btn'],
    });
    const trashBtn = new Gtk.Button({
        icon_name: 'user-trash-symbolic',
        tooltip_text: t('common.trash'),
        css_classes: ['circular', 'destructive-action', 'duvar-icon-btn'],
        visible: false,
    });
    const openFolderBtn = new Gtk.Button({
        icon_name: 'folder-open-symbolic',
        tooltip_text: t('common.open_folder'),
        css_classes: ['circular', 'duvar-icon-btn'],
        visible: false,
    });
    const sourceBtn = new Gtk.Button({
        icon_name: 'web-browser-symbolic',
        tooltip_text: t('common.open_source'),
        css_classes: ['circular', 'duvar-icon-btn'],
    });

    for (const w of [lightBtn, darkBtn, sep, favBtn, dlBtn, trashBtn, openFolderBtn, sourceBtn])
        actions.append(w);

    bottom.append(statusRow);
    bottom.append(actions);
    mainCol.append(bottom);
    split.set_content(mainCol);
    toolbar.set_content(split);
    toasts.set_child(toolbar);
    dialog.set_child(toasts);

    const toast = msg => {
        if (!closed) toasts.add_toast(new Adw.Toast({title: String(msg), timeout: 3}));
    };
    options.onToastOverlay?.(toast);

    const currentItem = () => items[index];

    const updateZoomStatus = () => {
        if (nativeW <= 0 || nativeH <= 0) return;
        if (zoomFactor <= 0) {
            zoomToggle.label = '100%';
            qualityLabel.label = t('lightbox.status_fit', {width: nativeW, height: nativeH});
        } else {
            const pct = Math.round(zoomFactor * 100);
            zoomToggle.label = `${pct}%`;
            qualityLabel.label = t('lightbox.status_100', {width: nativeW, height: nativeH})
                .replace('100%', `${pct}%`)
                .replace('%100', `%${pct}`);
        }
    };

    let syncingToggle = false;

    const resetFit = () => {
        zoomFactor = 0;
        syncingToggle = true;
        zoomToggle.active = false;
        zoomToggle.label = '100%';
        syncingToggle = false;
        picture.set_size_request(-1, -1);
        picture.can_shrink = true;
        scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.NEVER);
        scroll.set_cursor_from_name(null);
        updateZoomStatus();
    };

    const setZoom = (factor, anchor = null) => {
        if (nativeW <= 0 || nativeH <= 0) return;
        const clamped = Math.max(0.25, Math.min(6.0, factor));
        const hadj = scroll.get_hadjustment();
        const vadj = scroll.get_vadjustment();
        const vw = Math.max(1, scroll.get_width());
        const vh = Math.max(1, scroll.get_height());
        const ax = anchor ? anchor[0] : vw / 2;
        const ay = anchor ? anchor[1] : vh / 2;
        const oldW = zoomFactor > 0 ? Math.max(1, Math.round(nativeW * zoomFactor)) : vw;
        const oldH = zoomFactor > 0 ? Math.max(1, Math.round(nativeH * zoomFactor)) : vh;
        const normX = (hadj.value + ax) / oldW;
        const normY = (vadj.value + ay) / oldH;

        zoomFactor = clamped;
        const newW = Math.max(1, Math.round(nativeW * clamped));
        const newH = Math.max(1, Math.round(nativeH * clamped));
        syncingToggle = true;
        zoomToggle.active = true;
        syncingToggle = false;
        picture.set_size_request(newW, newH);
        picture.can_shrink = false;
        scroll.set_policy(Gtk.PolicyType.AUTOMATIC, Gtk.PolicyType.AUTOMATIC);
        scroll.set_cursor_from_name('grab');
        updateZoomStatus();

        const targetX = Math.max(0, normX * newW - ax);
        const targetY = Math.max(0, normY * newH - ay);
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            if (closed) return GLib.SOURCE_REMOVE;
            hadj.value = Math.max(0, Math.min(targetX, Math.max(0, hadj.upper - hadj.page_size)));
            vadj.value = Math.max(0, Math.min(targetY, Math.max(0, vadj.upper - vadj.page_size)));
            return GLib.SOURCE_REMOVE;
        });
    };

    zoomToggle.connect('toggled', () => {
        if (syncingToggle) return;
        if (zoomToggle.active) setZoom(1.0);
        else resetFit();
    });
    zoomInBtn.connect('clicked', () => setZoom((zoomFactor > 0 ? zoomFactor : 1.0) * 1.25));
    zoomOutBtn.connect('clicked', () => {
        const next = (zoomFactor > 0 ? zoomFactor : 1.0) / 1.25;
        if (next <= 0.35) resetFit();
        else setZoom(next);
    });
    fitBtn.connect('clicked', resetFit);

    // Track pointer for cursor-anchored wheel zoom
    const motion = new Gtk.EventControllerMotion();
    motion.connect('motion', (_c, x, y) => { lastMouseX = x; lastMouseY = y; });
    scroll.add_controller(motion);

    const wheel = new Gtk.EventControllerScroll({flags: Gtk.EventControllerScrollFlags.VERTICAL});
    wheel.connect('scroll', (_c, _dx, dy) => {
        if (nativeW <= 0 || nativeH <= 0) return false;
        const base = zoomFactor > 0 ? zoomFactor : Math.min(scroll.get_width() / nativeW, scroll.get_height() / nativeH, 1.0);
        const next = dy < 0 ? base * 1.18 : base / 1.18;
        if (dy > 0 && next < 0.35) resetFit();
        else setZoom(next, [lastMouseX, lastMouseY]);
        return true;
    });
    scroll.add_controller(wheel);

    // Left-click drag-to-pan
    const drag = new Gtk.GestureDrag({button: 1});
    drag.connect('drag-begin', () => {
        if (zoomFactor <= 0) return;
        dragStartX = scroll.get_hadjustment().value;
        dragStartY = scroll.get_vadjustment().value;
        scroll.set_cursor_from_name('grabbing');
    });
    drag.connect('drag-update', (_g, ox, oy) => {
        if (zoomFactor <= 0) return;
        const hadj = scroll.get_hadjustment();
        const vadj = scroll.get_vadjustment();
        hadj.value = Math.max(0, Math.min(dragStartX - ox, Math.max(0, hadj.upper - hadj.page_size)));
        vadj.value = Math.max(0, Math.min(dragStartY - oy, Math.max(0, vadj.upper - vadj.page_size)));
    });
    drag.connect('drag-end', () => {
        if (zoomFactor > 0) scroll.set_cursor_from_name('grab');
    });
    scroll.add_controller(drag);

    // Touch pinch zoom
    const pinch = new Gtk.GestureZoom();
    pinch.connect('begin', () => { pinchBase = zoomFactor > 0 ? zoomFactor : 1.0; });
    pinch.connect('scale-changed', (_g, scale) => { setZoom(pinchBase * scale); });
    scroll.add_controller(pinch);

    // Right-click context popover
    const rightClick = new Gtk.GestureClick({button: 3});
    rightClick.connect('pressed', (_g, _n, x, y) => {
        if (!currentItem()) return;
        const pop = new Gtk.Popover({has_arrow: false});
        pop.set_parent(scroll);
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
        addItem(t('lightbox.fit_window'), 'zoom-fit-best-symbolic', resetFit);
        addItem(t('lightbox.zoom_100'), 'zoom-original-symbolic', () => setZoom(1.0));
        addItem(t('lightbox.info_drawer'), 'dialog-information-symbolic', () => { split.show_sidebar = !split.show_sidebar; });
        menuBox.append(new Gtk.Separator());
        addItem(t('common.apply_light'), 'weather-clear-symbolic', () => applyCurrent('light'));
        addItem(t('common.apply_dark'), 'weather-clear-night-symbolic', () => applyCurrent('dark'));
        addItem(t('common.apply'), 'preferences-desktop-wallpaper-symbolic', () => applyCurrent('both'));
        const cur = currentItem();
        if (cur && !cur.local && !resolveLocalRecord(cur) && !state.isDownloading?.(cur.id)) {
            addItem(t('common.download'), 'folder-download-symbolic', () => {
                state.enqueueDownload(cur, null);
                toast(t('common.downloading'));
            });
        }
        pop.set_child(menuBox);
        pop.connect('closed', () => pop.unparent());
        pop.popup();
    });
    scroll.add_controller(rightClick);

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
        const dispW = nativeW || item.width;
        const dispH = nativeH || item.height;
        if (dispW > 0 && dispH > 0)
            addMeta(t('lightbox.meta_resolution'), `${dispW} × ${dispH}`);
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
            if (!closed && currentItem()?.id === item.id)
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
            } catch {}
        }
        return null;
    };

    const syncLocalButtons = () => {
        const item = currentItem();
        if (!item) {
            lightBtn.sensitive = false;
            darkBtn.sensitive = false;
            favBtn.sensitive = false;
            dlBtn.visible = false;
            trashBtn.visible = false;
            openFolderBtn.visible = false;
            sourceBtn.visible = false;
            return;
        }
        lightBtn.sensitive = true;
        darkBtn.sensitive = true;
        favBtn.sensitive = true;
        const dl = resolveLocalRecord(item);
        const downloading = Boolean(state.isDownloading?.(item.id));
        dlBtn.visible = !item.local && !dl;
        dlBtn.sensitive = !downloading;
        trashBtn.visible = Boolean(dl);
        openFolderBtn.visible = Boolean(dl) || Boolean(item.local);
        sourceBtn.visible = Boolean(item.landing && item.landing.startsWith('https://'));
    };

    const applyCurrent = target => {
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

    lightBtn.connect('clicked', () => applyCurrent('light'));
    darkBtn.connect('clicked', () => applyCurrent('dark'));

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
                    if (!closed) {
                        syncLocalButtons();
                        if (currentItem()?.id === item.id && !picture.get_paintable())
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
        prevBtn.visible = items.length > 1 && index > 0;
        nextBtn.visible = (items.length > 1 && index < items.length - 1) || canFetchMore;
    };

    const maybeRequestMore = () => {
        if (closed || !options.requestMore || !options.hasMore?.()) return;
        if (items.length - 1 - index <= 5)
            options.requestMore();
    };

    const syncLiveItems = () => {
        if (closed || typeof options.getLiveItems !== 'function') return;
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
                    spinner.spinning = false;
                    spinner.visible = false;
                    if (items.length === 0)
                        qualityLabel.label = t('explore.no_results');
                    else
                        updateZoomStatus();
                    updateNavButtons();
                }
            }
        }
    };

    const unsubItems = typeof options.subscribeItems === 'function'
        ? options.subscribeItems(() => syncLiveItems())
        : null;

    const unsubUiState = typeof state.subscribeUiState === 'function'
        ? state.subscribeUiState(() => {
            if (closed) return;
            syncFavoriteBtn(currentItem());
            syncLocalButtons();
        })
        : null;

    const prefetchAhead = () => {
        if (prefetchCancel) {
            prefetchCancel.cancel();
            prefetchCancel = null;
        }
        if (closed || items.length <= 1) return;
        const cancel = prefetchCancel = new Gio.Cancellable();
        for (const offset of [1, 2]) {
            const target = items[index + offset];
            if (!target || target.local || engine.isDeadThumb(target.id) || engine.getCachedTexture(target.id)) continue;
            engine.loadThumbnail(target, cancel).catch(() => {
                if (!closed && !cancel.is_cancelled() && engine.isDeadThumb(target.id))
                    options.onDeadItem?.(target.id);
            });
        }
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
            spinner.spinning = false;
            spinner.visible = false;
            picture.set_paintable(null);
            qualityLabel.label = t('explore.no_results');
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
        winTitle.subtitle = item.provider || '';
        updateNavButtons();
        maybeRequestMore();

        syncFavoriteBtn(item);
        syncLocalButtons();

        nativeW = 0;
        nativeH = 0;
        populateDrawer(item);
        resetFit();
        zoomToggle.sensitive = false;

        // Stage 1: Show cached thumbnail immediately
        const cachedThumb = engine.getCachedTexture(item.id);
        if (cachedThumb) picture.set_paintable(cachedThumb);
        else picture.set_paintable(null);

        qualityLabel.label = t('lightbox.loading_original');
        spinner.visible = true;
        spinner.spinning = true;

        const cancel = loadCancel = new Gio.Cancellable();
        let originalLoaded = false;

        // Stage 2: Fast progressive preview for large remote images
        if (!item.local && item.preview_url && item.preview_url !== item.image) {
            engine.loadPreview(item, cancel).then(prevTex => {
                if (closed || cancel.is_cancelled() || originalLoaded || !prevTex) return;
                picture.set_paintable(prevTex);
            }).catch(() => {});
        }

        // Stage 3: Full-resolution native pixels
        engine.loadOriginal(item, cancel).then(tex => {
            if (closed || cancel.is_cancelled()) return;
            originalLoaded = true;
            consecutiveSkips = 0;
            spinner.spinning = false;
            spinner.visible = false;
            picture.set_paintable(tex);
            nativeW = tex.get_intrinsic_width();
            nativeH = tex.get_intrinsic_height();
            zoomToggle.sensitive = nativeW > 0 && nativeH > 0;
            updateZoomStatus();
            populateDrawer(item);
            options.onLoaded?.(item, nativeW, nativeH);
            prefetchAhead();
        }).catch(err => {
            if (closed || cancel.is_cancelled()) return;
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
                        picture.set_paintable(null);
                        qualityLabel.label = t('common.downloading');
                        options.requestMore?.();
                        return;
                    }
                    dialog.title = 'Duvar';
                    winTitle.title = 'Duvar';
                    winTitle.subtitle = '';
                    picture.set_paintable(null);
                    spinner.spinning = false;
                    spinner.visible = false;
                    qualityLabel.label = t('explore.no_results');
                    syncFavoriteBtn(null);
                    syncLocalButtons();
                    updateNavButtons();
                    return;
                }
                index = Math.max(0, Math.min(index, items.length - 1));
                picture.set_paintable(null);
            }
            spinner.spinning = false;
            spinner.visible = false;
            qualityLabel.label = `${t('common.failed')}: ${err.message || err}`;
            updateNavButtons();
        });

        maybeLoadLazyTags();
    };

    const navigate = dir => {
        if (closed) return;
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
        spinner.spinning = false;
        spinner.visible = false;
        updateNavButtons();
        if (lastNavDir > 0 && options.hasMore?.()) {
            waitingForMore = true;
            spinner.visible = true;
            spinner.spinning = true;
            qualityLabel.label = t('common.downloading');
            options.requestMore?.();
        }
    };

    prevBtn.connect('clicked', () => navigate(-1));
    nextBtn.connect('clicked', () => navigate(1));

    // Keyboard shortcuts inside Lightbox (CAPTURE phase so Left/Right arrows always work regardless of button focus!)
    const keys = new Gtk.EventControllerKey({propagation_phase: Gtk.PropagationPhase.CAPTURE});
    keys.connect('key-pressed', (_c, keyval) => {
        if (keyval === Gdk.KEY_Left) { navigate(-1); return true; }
        if (keyval === Gdk.KEY_Right) { navigate(1); return true; }
        if (keyval === Gdk.KEY_0) { resetFit(); return true; }
        if (keyval === Gdk.KEY_1) { setZoom(1.0); return true; }
        if (keyval === Gdk.KEY_i || keyval === Gdk.KEY_I) { split.show_sidebar = !split.show_sidebar; return true; }
        if (keyval === Gdk.KEY_plus || keyval === Gdk.KEY_equal) { setZoom((zoomFactor > 0 ? zoomFactor : 1.0) * 1.25); return true; }
        if (keyval === Gdk.KEY_minus) { setZoom((zoomFactor > 0 ? zoomFactor : 1.0) / 1.25); return true; }
        return false;
    });
    dialog.add_controller(keys);

    dialog.connect('closed', () => {
        closed = true;
        options.onToastOverlay?.(null);
        if (typeof unsubItems === 'function') {
            try { unsubItems(); } catch {}
        }
        if (typeof unsubUiState === 'function') {
            try { unsubUiState(); } catch {}
        }
        if (loadCancel) {
            loadCancel.cancel();
            loadCancel = null;
        }
        if (prefetchCancel) {
            prefetchCancel.cancel();
            prefetchCancel = null;
        }
    });

    loadCurrent();
    dialog.present(parent);
    return dialog;
}
