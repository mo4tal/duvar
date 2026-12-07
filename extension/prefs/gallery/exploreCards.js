import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {openWallpaperCropper} from './cropper.js';
import {SeenFlag} from './discovery.js';
import {Rating, ratingLabel} from './model.js';
import {applyWallpaper} from './store.js';
import {makeIconButton} from './styles.js';

export function createExploreFactory(ctx) {
    const {window, t, config, engine, memory, state} = ctx;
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
        const lightBtn = makeIconButton('weather-clear-symbolic', t('common.apply_light_short'), ['duvar-card-apply-btn', 'duvar-apply-light']);
        lightBtn.tooltip_text = t('common.apply_light');
        const darkBtn = makeIconButton('weather-clear-night-symbolic', t('common.apply_dark_short'), ['duvar-card-apply-btn', 'duvar-apply-dark']);
        darkBtn.tooltip_text = t('common.apply_dark');
        const bothBtn = makeIconButton('preferences-desktop-wallpaper-symbolic', t('common.apply_both_short'), ['duvar-card-apply-btn', 'duvar-apply-both']);
        bothBtn.tooltip_text = t('common.apply_both');
        btnBar.append(lightBtn);
        btnBar.append(darkBtn);
        btnBar.append(bothBtn);

        card.append(ov);
        card.append(titleLbl);
        card.append(subLbl);
        card.append(btnBar);
        listItem.set_child(card);

        listItem._refs = {pic, failedIcon, badge, ownedBadge, fav, titleLbl, subLbl, lightBtn, darkBtn, bothBtn, cancel: null, item: null, syncingFav: false};

        fav.connect('toggled', () => {
            const refs = listItem._refs;
            if (refs.syncingFav || !refs.item) return;
            // toggleFavorite synchronously syncs all bound cards (safe even when ctx.showingFavorites splices/recycles this listItem)
            state.toggleFavorite(refs.item);
        });
        const applyTarget = target => {
            const item = listItem._refs.item;
            if (!item) return;
            if (config.behavior?.crop_on_apply) {
                openWallpaperCropper(window, state, item, target, {
                    onApplied: () => memory.recordEngagement(item, SeenFlag.APPLIED, 8),
                });
                return;
            }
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
                const key = target === 'light' ? 'lightbox.toast_light_set'
                    : target === 'dark' ? 'lightbox.toast_dark_set' : 'lightbox.toast_both_set';
                state.toast(t(key));
            } else {
                state.enqueueDownload(item, target);
                state.toast(t('common.downloading'));
            }
        };
        lightBtn.connect('clicked', () => applyTarget('light'));
        darkBtn.connect('clicked', () => applyTarget('dark'));
        bothBtn.connect('clicked', () => applyTarget('both'));
    }));

    const schedulePaint = (refs, itemId, tex) => {
        if (ctx.destroyed || refs.item?.id !== itemId) return;
        ctx.paintQueue.push({refs, itemId, tex});
        if (ctx.paintIdleId) return;
        ctx.paintIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            if (ctx.destroyed) {
                ctx.paintIdleId = 0;
                ctx.paintQueue.length = 0;
                return GLib.SOURCE_REMOVE;
            }
            // Frame-budgeted reveal: paint up to 4 textures per idle tick when settled (2 while scrolling)
            const budget = ctx.isUserScrolling ? 2 : 4;
            let painted = 0;
            while (ctx.paintQueue.length > 0 && painted < budget) {
                const job = ctx.paintQueue.shift();
                if (job.refs.item?.id === job.itemId) {
                    job.refs.failedIcon.visible = false;
                    job.refs.pic.set_paintable(job.tex);
                    job.refs.pic.remove_css_class('duvar-img-loading');
                    painted++;
                }
            }
            if (ctx.paintQueue.length > 0)
                return GLib.SOURCE_CONTINUE;
            ctx.paintIdleId = 0;
            return GLib.SOURCE_REMOVE;
        });
    };

    ctx.flushDeadCardPrune = () => {
        if (ctx.deadPruneTimer) {
            GLib.Source.remove(ctx.deadPruneTimer);
            ctx.deadPruneTimer = 0;
        }
        if (ctx.destroyed || ctx.showingFavorites || ctx.isUserScrolling || ctx.pendingDeadPruneIds.size === 0) return;
        const deadSet = new Set(ctx.pendingDeadPruneIds);
        ctx.pendingDeadPruneIds.clear();
        // Remove dead items from ctx.rawItems (keep in seenIds so pagination never re-adds them)
        for (let i = ctx.rawItems.length - 1; i >= 0; i--) {
            if (deadSet.has(ctx.rawItems[i].id))
                ctx.rawItems.splice(i, 1);
        }
        // Remove dead cards from ctx.exploreStore in reverse order while preserving scroll position
        const vadjCur = ctx.exploreScroll.get_vadjustment();
        const savedScroll = vadjCur.value;
        let removedAny = false;
        ctx.suppressScrollUntilMs = Math.max(ctx.suppressScrollUntilMs, Date.now() + 200);
        for (let i = ctx.exploreStore.get_n_items() - 1; i >= 0; i--) {
            const it = ctx.exploreStore.get_item(i)?.item;
            if (it && deadSet.has(it.id)) {
                ctx.exploreStore.remove(i);
                ctx.displayedIdSet.delete(it.id);
                removedAny = true;
            }
        }
        if (removedAny) {
            ctx.displayedIds = ctx.displayedIds.filter(id => !deadSet.has(id));
            if (savedScroll > 0 && vadjCur.value !== savedScroll)
                vadjCur.value = Math.min(savedScroll, Math.max(0, vadjCur.upper - vadjCur.page_size));
            const remaining = ctx.exploreStore.get_n_items();
            ctx.exploreScroll.visible = remaining > 0;
            ctx.emptyExplore.visible = remaining === 0;
            ctx.updateFooterOnly(remaining);
        }
    };

    ctx.schedulePruneDeadCard = itemId => {
        if (ctx.destroyed || ctx.showingFavorites || !itemId) return;
        ctx.pendingDeadPruneIds.add(itemId);
        if (ctx.isUserScrolling || ctx.deadPruneTimer) return;
        ctx.deadPruneTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 220, () => {
            ctx.deadPruneTimer = 0;
            ctx.flushDeadCardPrune();
            return GLib.SOURCE_REMOVE;
        });
    };

    const startThumbLoad = (refs, item) => {
        if (ctx.destroyed || !item || refs.item?.id !== item.id) return;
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
            if (!item.local) ctx.schedulePruneDeadCard(item.id);
            return;
        }
        if (refs.cancel) {
            refs.cancel.cancel();
            refs.cancel = null;
        }
        const cancel = refs.cancel = new Gio.Cancellable();
        engine.loadThumbnail(item, cancel).then(tex => {
            if (ctx.destroyed || cancel.is_cancelled() || refs.item?.id !== item.id) return;
            // Live dHash match discovered after thumbnail decode: immediately show "On disk" badge!
            if (!item.local && item._ownedLocal && refs.ownedBadge)
                refs.ownedBadge.visible = true;
            schedulePaint(refs, item.id, tex);
        }).catch(() => {
            if (ctx.destroyed || cancel.is_cancelled() || refs.item?.id !== item.id) return;
            refs.pic.remove_css_class('duvar-img-loading');
            refs.failedIcon.visible = true;
            if (!item.local && engine.isDeadThumb(item.id))
                ctx.schedulePruneDeadCard(item.id);
        });
    };

    ctx.prefetchBelowViewport = () => {
        if (ctx.destroyed || ctx.isUserScrolling) return;
        if (ctx.prefetchCancel) {
            ctx.prefetchCancel.cancel();
            ctx.prefetchCancel = null;
        }
        const n = ctx.exploreStore.get_n_items();
        if (n === 0) return;
        const adj = ctx.exploreScroll.get_vadjustment();
        const totalH = Math.max(1, adj.upper);
        const visibleEndFrac = Math.min(1, (adj.value + adj.page_size) / totalH);
        const approxStart = Math.min(n - 1, Math.floor(visibleEndFrac * n));
        const cancel = ctx.prefetchCancel = new Gio.Cancellable();
        let queued = 0;
        for (let i = approxStart; i < n && queued < 8; i++) {
            const it = ctx.exploreStore.get_item(i)?.item;
            if (!it || engine.getCachedTexture(it.id) || engine.isDeadThumb(it.id)) continue;
            queued++;
            engine.loadThumbnail(it, cancel).catch(() => {
                if (!ctx.destroyed && !cancel.is_cancelled() && !it.local && engine.isDeadThumb(it.id))
                    ctx.schedulePruneDeadCard(it.id);
            });
        }
    };

    ctx.flushDeferredThumbBinds = () => {
        if (ctx.destroyed || ctx.deferredThumbBinds.size === 0) return;
        const entries = [...ctx.deferredThumbBinds.values()].reverse();
        ctx.deferredThumbBinds.clear();
        for (const {item, refs} of entries) {
            if (refs.item?.id === item.id)
                startThumbLoad(refs, item);
        }
    };

    factorySignals.push(factory.connect('bind', (_f, listItem) => {
        if (ctx.destroyed) return;
        const refs = listItem._refs;
        ctx.deferredThumbBinds.delete(listItem);
        if (refs.cancel) {
            refs.cancel.cancel();
            refs.cancel = null;
        }
        const rowObj = listItem.get_item();
        const item = rowObj?.item;
        refs.item = item;
        if (!item) {
            ctx.boundListItems.delete(listItem);
            return;
        }
        ctx.boundListItems.add(listItem);
        if (!ctx.showingFavorites)
            memory.recordSeen(item);

        refs.titleLbl.label = item.title || item.provider || 'Duvar';
        ctx.syncCardSubtitle(refs, item);
        ctx.syncCardOwned(refs, item);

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

        ctx.syncCardFavorite(refs, item);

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
            if (ctx.isUserScrolling)
                ctx.deferredThumbBinds.set(listItem, {item, refs});
            else
                startThumbLoad(refs, item);
        }
    }));

    factorySignals.push(factory.connect('unbind', (_f, listItem) => {
        if (ctx.destroyed) return;
        ctx.boundListItems.delete(listItem);
        ctx.deferredThumbBinds.delete(listItem);
        const refs = listItem._refs;
        if (refs?.cancel) {
            refs.cancel.cancel();
            refs.cancel = null;
        }
        if (refs) refs.item = null;
    }));

    return {factory, factorySignals};
}
