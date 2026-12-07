import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {openWallpaperCropper} from './cropper.js';
import {openLightbox} from './lightbox.js';
import {policyAccepts, Rating} from './model.js';
import {
    applyWallpaper, loadDownloads, restoreTrashedFile, saveQueue, trashFile,
} from './store.js';
import {formatBytes, makeIconButton} from './styles.js';

export function createDownloadsSection(ctx) {
    const {window, t, config, engine, state} = ctx;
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
        // Merge Duvar-tracked ctx.downloads with manually dropped wallpapers sitting inside download_directory
        const trackedPaths = new Set();
        const combined = [];
        for (const d of ctx.downloads) {
            if (!d?.path || !ctx.downloadedById.has(d.item?.id)) continue;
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
                    onToastOverlay: fn => { ctx.activeLightboxToast = fn; },
                });
                ctx.activeLightboxDialog = dlg;
                dlg?.connect('closed', () => {
                    if (ctx.activeLightboxDialog === dlg) {
                        ctx.activeLightboxDialog = null;
                        ctx.activeLightboxToast = null;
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
                    if (!ctx.destroyed && !cancel.is_cancelled())
                        thumbPic.set_paintable(tex);
                }).catch(() => {});
            }
            row.add_prefix(thumbPic);

            const suffix = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6, valign: Gtk.Align.CENTER});
            const btnFolder = new Gtk.Button({
                icon_name: 'folder-open-symbolic',
                tooltip_text: t('common.open_folder'),
                css_classes: ['flat', 'circular'],
            });
            const applyPill = new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                css_classes: ['linked', 'duvar-dl-apply-pill'],
                valign: Gtk.Align.CENTER,
            });
            const btnLight = new Gtk.Button({
                icon_name: 'weather-clear-symbolic',
                tooltip_text: t('common.apply_light'),
                css_classes: ['duvar-apply-light'],
            });
            const btnDark = new Gtk.Button({
                icon_name: 'weather-clear-night-symbolic',
                tooltip_text: t('common.apply_dark'),
                css_classes: ['duvar-apply-dark'],
            });
            const btnBoth = new Gtk.Button({
                icon_name: 'preferences-desktop-wallpaper-symbolic',
                tooltip_text: t('common.apply_both'),
                css_classes: ['duvar-apply-both'],
            });
            applyPill.append(btnLight);
            applyPill.append(btnDark);
            applyPill.append(btnBoth);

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
            const applyDlTarget = tgt => {
                if (config.behavior?.crop_on_apply) {
                    openWallpaperCropper(window, state, dlItem, tgt);
                    return;
                }
                applyWallpaper(uri, tgt);
                state.refreshUndoState();
                const key = tgt === 'light' ? 'lightbox.toast_light_set'
                    : tgt === 'dark' ? 'lightbox.toast_dark_set' : 'lightbox.toast_both_set';
                state.toast(t(key));
            };
            btnLight.connect('clicked', () => applyDlTarget('light'));
            btnDark.connect('clicked', () => applyDlTarget('dark'));
            btnBoth.connect('clicked', () => applyDlTarget('both'));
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
                            ctx.syncDirectoryWatchers();
                            state.toast(t('lightbox.toast_restored'));
                        } catch (e) { state.toast(e.message); }
                    });
                    window.add_toast(undoT);
                } catch (e) { state.toast(e.message); }
            });
            for (const b of [btnFolder, applyPill, btnTrash]) suffix.append(b);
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
        const hasFailed = ctx.queue.some(j => j.status === 'failed');
        const hasActive = ctx.queue.some(j => j.status === 'downloading');
        qRetryBtn.visible = hasFailed;
        qCancelBtn.visible = hasActive;
        qClearBtn.visible = ctx.queue.some(j => j.status !== 'downloading');

        if (ctx.queue.length === 0) {
            const emptyQ = new Adw.ActionRow({
                title: GLib.markup_escape_text(t('downloads.queue_empty'), -1),
                sensitive: false,
            });
            emptyQ.add_prefix(new Gtk.Image({icon_name: 'object-select-symbolic', css_classes: ['dim-label']}));
            queueListBox.append(emptyQ);
            return;
        }
        for (const job of ctx.queue.slice(0, 16)) {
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
        ctx.downloads = loadDownloads();
        ctx.rebuildDownloadIndex();
        renderDownloads();
        ctx.syncBoundCards({owned: true});
        ctx.syncDirectoryWatchers();
    });
    qRetryBtn.connect('clicked', () => {
        const failedJobs = ctx.queue.filter(j => j.status === 'failed' && j.item);
        ctx.queue = ctx.queue.filter(j => j.status !== 'failed');
        saveQueue(ctx.queue);
        for (const j of failedJobs) state.enqueueDownload(j.item, j.target ?? null);
        renderQueue();
    });
    qClearBtn.connect('clicked', () => {
        ctx.queue = ctx.queue.filter(j => j.status === 'downloading');
        saveQueue(ctx.queue);
        renderQueue();
    });
    qCancelBtn.connect('clicked', () => {
        for (const cancel of ctx.activeDownloads.values()) cancel.cancel();
        ctx.activeDownloads.clear();
        renderQueue();
    });
    renderDownloads();
    renderQueue();

    ctx.renderDownloads = renderDownloads;
    return {downloadsPage, renderDownloads};
}
