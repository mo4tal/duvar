// Screen-Resolution Framing Studio & Lossless GdkPixbuf Crop/Transform Export Pipeline.
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {cropQualityTelemetry} from './canvasMath.js';
import {DuvarProCanvas} from './canvasWidget.js';
import {detectAllMonitors} from './discovery.js';
import {
    applyWallpaper, ensureDir, framedDir, pruneFramedWallpapers,
    sha256Hex, writeFileAsync,
} from './store.js';

function clampInt(v, min, max) {
    return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * Apply 90/180/270 rotation and horizontal/vertical flips to a GdkPixbuf.
 */
export function applyPixbufTransforms(pixbuf, {rotation = 0, flipH = false, flipV = false} = {}) {
    if (!pixbuf) throw new Error('Görsel pikseli bulunamadı');
    let cur = pixbuf;
    const rot = ((rotation % 360) + 360) % 360;
    if (rot === 90)
        cur = cur.rotate_simple(GdkPixbuf.PixbufRotation.CLOCKWISE);
    else if (rot === 180)
        cur = cur.rotate_simple(GdkPixbuf.PixbufRotation.UPSIDEDOWN);
    else if (rot === 270)
        cur = cur.rotate_simple(GdkPixbuf.PixbufRotation.COUNTERCLOCKWISE);
    if (flipH) cur = cur.flip(true);
    if (flipV) cur = cur.flip(false);
    return cur;
}

/**
 * Extract cropRect from transformed pixbuf and optionally scale to exact target monitor dimensions.
 */
export function renderCroppedPixbuf(pixbuf, {
    rotation = 0,
    flipH = false,
    flipV = false,
    cropRect = {x: 0, y: 0, w: 1, h: 1},
    targetW = 1920,
    targetH = 1080,
    outputMode = 'screen',
} = {}) {
    const xformed = applyPixbufTransforms(pixbuf, {rotation, flipH, flipV});
    const imgW = Math.max(1, xformed.get_width());
    const imgH = Math.max(1, xformed.get_height());

    const sx = clampInt((cropRect?.x ?? 0) * imgW, 0, Math.max(0, imgW - 1));
    const sy = clampInt((cropRect?.y ?? 0) * imgH, 0, Math.max(0, imgH - 1));
    const sw = clampInt((cropRect?.w ?? 1) * imgW, 1, imgW - sx);
    const sh = clampInt((cropRect?.h ?? 1) * imgH, 1, imgH - sy);

    let out = xformed.new_subpixbuf(sx, sy, sw, sh);
    if (outputMode === 'screen' && targetW > 0 && targetH > 0) {
        const tw = Math.max(1, Math.round(targetW));
        const th = Math.max(1, Math.round(targetH));
        if (sw !== tw || sh !== th)
            out = out.scale_simple(tw, th, GdkPixbuf.InterpType.HYPER);
    }
    return {
        pixbuf: out,
        width: out.get_width(),
        height: out.get_height(),
        srcW: sw,
        srcH: sh,
    };
}

/**
 * Render, encode, write atomically into ~/.local/share/duvar/framed/, and apply to GNOME desktop.
 */
export async function saveAndApplyCroppedWallpaper({
    pixbuf,
    itemId = 'local',
    sourceExt = 'jpg',
    cropState,
    targetTheme = 'both',
}) {
    const rendered = renderCroppedPixbuf(pixbuf, cropState);
    const outPix = rendered.pixbuf;
    const usePng = sourceExt === 'png' || (rendered.width <= 2560 && rendered.height <= 1440 && !outPix.get_has_alpha() ? false : outPix.get_has_alpha());
    const fmt = (sourceExt === 'png' || outPix.get_has_alpha()) ? 'png' : 'jpeg';
    const [ok, buf] = fmt === 'png'
        ? outPix.save_to_bufferv('png', ['compression'], ['3'])
        : outPix.save_to_bufferv('jpeg', ['quality'], ['96']);
    if (!ok || !buf)
        throw new Error('Kırpılmış görsel kodlanamadı');

    ensureDir(framedDir(), 0o755);
    const hash = sha256Hex(`${itemId}:${Date.now()}:${rendered.width}x${rendered.height}`).slice(0, 14);
    const ext = fmt === 'png' ? 'png' : 'jpg';
    const outPath = GLib.build_filenamev([
        framedDir(),
        `framed-${hash}-${rendered.width}x${rendered.height}-${targetTheme}.${ext}`,
    ]);
    await writeFileAsync(outPath, buf);
    const uri = Gio.File.new_for_path(outPath).get_uri();
    applyWallpaper(uri, targetTheme);
    pruneFramedWallpapers(24);
    return {
        path: outPath,
        uri,
        width: rendered.width,
        height: rendered.height,
        usePng,
    };
}

export function buildMonitorTemplates(t) {
    const info = detectAllMonitors();
    const list = [];
    for (const m of info.monitors) {
        const tag = m.connector ? ` · ${m.connector}` : '';
        const prefix = info.monitors.length > 1
            ? `${t('cropper.monitor_template', {index: m.index + 1})}${tag}`
            : `${t('cropper.monitor_template', {index: 1})}${tag}`;
        list.push({
            id: `mon:${m.index}`,
            label: `${prefix} (${m.width}×${m.height} · ${m.ratioLabel})`,
            width: m.width,
            height: m.height,
            aspect: m.ratio,
        });
    }
    if (info.spanned) {
        list.push({
            id: 'spanned',
            label: `${t('cropper.spanned_monitors')} (${info.spanned.width}×${info.spanned.height} · ${info.spanned.ratioLabel})`,
            width: info.spanned.width,
            height: info.spanned.height,
            aspect: info.spanned.ratio,
        });
    }
    const baseW = info.primary.width;
    const stdRatios = [
        ['16:9', 16 / 9, 1920],
        ['16:10', 16 / 10, 1920],
        ['21:9', 21 / 9, 3440],
        ['32:9', 32 / 9, 5120],
        ['4:3', 4 / 3, 1600],
        ['9:16', 9 / 16, 1080],
    ];
    for (const [label, aspect, defW] of stdRatios) {
        if (Math.abs(aspect - info.primary.ratio) < 0.015) continue;
        const w = baseW >= defW ? baseW : defW;
        const h = Math.max(1, Math.round(w / aspect));
        list.push({
            id: `ratio:${label}`,
            label: `${label} (${w}×${h})`,
            width: w,
            height: h,
            aspect,
        });
    }
    return {
        primary: info.primary,
        templates: list,
    };
}

/**
 * Shared Photoshop-grade framing control strip used by both Pro Lightbox (inline)
 * and the standalone Framing Studio dialog.
 */
export function createFramingControls(canvas, config, t, callbacks = {}) {
    const {primary, templates} = buildMonitorTemplates(t);
    let selectedTemplate = templates[0];
    let outputMode = config?.behavior?.crop_output_mode === 'native' ? 'native' : 'screen';
    let gridMode = config?.behavior?.crop_grid || 'thirds';
    let showDesktop = config?.behavior?.crop_show_panel !== false;

    canvas.setCropGrid(gridMode);
    canvas.setShowDesktopOverlay(showDesktop);
    canvas.setCropAspect(selectedTemplate.aspect, selectedTemplate.width, selectedTemplate.height, 'max');

    const root = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 6,
        css_classes: ['duvar-crop-toolbar'],
    });

    // Row 1: Monitor template + Presets + Transform linked pills
    const row1 = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8});
    const tplDrop = new Gtk.DropDown({
        model: Gtk.StringList.new(templates.map(tpl => tpl.label)),
        selected: 0,
        tooltip_text: t('cropper.monitor_template', {index: 1}),
    });
    tplDrop.connect('notify::selected', () => {
        const tpl = templates[tplDrop.selected];
        if (!tpl) return;
        selectedTemplate = tpl;
        canvas.setCropAspect(tpl.aspect, tpl.width, tpl.height, 'max');
        updateTelemetry();
        if (callbacks.onChanged) callbacks.onChanged();
    });
    row1.append(tplDrop);

    const presetBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, css_classes: ['linked']});
    const presetDefs = [
        ['max', t('cropper.preset_max')],
        ['center', t('cropper.preset_center')],
        ['top', t('cropper.preset_top')],
        ['pixel1to1', t('cropper.preset_1to1')],
    ];
    for (const [presetId, label] of presetDefs) {
        const btn = new Gtk.Button({label, css_classes: ['duvar-chip-btn']});
        btn.connect('clicked', () => {
            canvas.setCropPreset(presetId);
            updateTelemetry();
            if (callbacks.onChanged) callbacks.onChanged();
        });
        presetBox.append(btn);
    }
    row1.append(presetBox);

    const spacer = new Gtk.Box({hexpand: true});
    row1.append(spacer);

    const xformBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, css_classes: ['linked']});
    const rotLeftBtn = new Gtk.Button({icon_name: 'object-rotate-left-symbolic', tooltip_text: t('lightbox.rotate_ccw')});
    const rotRightBtn = new Gtk.Button({icon_name: 'object-rotate-right-symbolic', tooltip_text: t('lightbox.rotate_cw')});
    const flipHBtn = new Gtk.Button({icon_name: 'object-flip-horizontal-symbolic', tooltip_text: t('lightbox.flip_h')});
    const flipVBtn = new Gtk.Button({icon_name: 'object-flip-vertical-symbolic', tooltip_text: t('lightbox.flip_v')});
    const resetBtn = new Gtk.Button({icon_name: 'edit-undo-symbolic', tooltip_text: t('common.reset')});
    rotLeftBtn.connect('clicked', () => canvas.rotate(-90));
    rotRightBtn.connect('clicked', () => canvas.rotate(90));
    flipHBtn.connect('clicked', () => canvas.toggleFlipH());
    flipVBtn.connect('clicked', () => canvas.toggleFlipV());
    resetBtn.connect('clicked', () => canvas.resetTransforms());
    for (const b of [rotLeftBtn, rotRightBtn, flipHBtn, flipVBtn, resetBtn]) xformBox.append(b);
    row1.append(xformBox);

    // Row 2: Grid + Desktop top-bar overlay + Output mode + Live Sharpness Telemetry
    const row2 = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8});
    const grids = [
        ['thirds', t('cropper.grid_thirds')],
        ['golden', t('cropper.grid_golden')],
        ['center', t('cropper.grid_center')],
        ['diagonal', t('cropper.grid_diagonal')],
        ['none', t('cropper.grid_none')],
    ];
    const gridDrop = new Gtk.DropDown({
        model: Gtk.StringList.new(grids.map(([, l]) => l)),
        selected: Math.max(0, grids.findIndex(([id]) => id === gridMode)),
        tooltip_text: t('cropper.grid_label'),
    });
    gridDrop.connect('notify::selected', () => {
        const entry = grids[gridDrop.selected];
        if (!entry) return;
        gridMode = entry[0];
        canvas.setCropGrid(gridMode);
        if (config?.behavior) {
            config.behavior.crop_grid = gridMode;
            if (callbacks.onConfigChanged) callbacks.onConfigChanged();
        }
    });
    row2.append(gridDrop);

    const desktopToggle = new Gtk.ToggleButton({
        active: showDesktop,
        tooltip_text: t('cropper.desktop_preview'),
    });
    const dtBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 5});
    dtBox.append(new Gtk.Image({icon_name: 'focus-top-bar-symbolic'}));
    dtBox.append(new Gtk.Label({label: t('cropper.desktop_preview'), css_classes: ['caption']}));
    desktopToggle.set_child(dtBox);
    desktopToggle.connect('toggled', () => {
        showDesktop = desktopToggle.active;
        canvas.setShowDesktopOverlay(showDesktop);
        if (config?.behavior) {
            config.behavior.crop_show_panel = showDesktop;
            if (callbacks.onConfigChanged) callbacks.onConfigChanged();
        }
    });
    row2.append(desktopToggle);

    const outModes = [
        ['screen', t('cropper.output_screen', {width: selectedTemplate.width, height: selectedTemplate.height})],
        ['native', t('cropper.output_native')],
    ];
    const outDrop = new Gtk.DropDown({
        model: Gtk.StringList.new(outModes.map(([, l]) => l)),
        selected: outputMode === 'native' ? 1 : 0,
    });
    outDrop.connect('notify::selected', () => {
        outputMode = outDrop.selected === 1 ? 'native' : 'screen';
        if (config?.behavior) {
            config.behavior.crop_output_mode = outputMode;
            if (callbacks.onConfigChanged) callbacks.onConfigChanged();
        }
        updateTelemetry();
        if (callbacks.onChanged) callbacks.onChanged();
    });
    row2.append(outDrop);

    const spacer2 = new Gtk.Box({hexpand: true});
    row2.append(spacer2);

    const telemetryBadge = new Gtk.Label({
        label: '',
        css_classes: ['duvar-card-badge', 'duvar-quality-exact'],
        valign: Gtk.Align.CENTER,
    });
    row2.append(telemetryBadge);

    root.append(row1);
    root.append(row2);

    const updateTelemetry = () => {
        const ew = canvas.effectiveWidth;
        const eh = canvas.effectiveHeight;
        if (ew <= 0 || eh <= 0) {
            telemetryBadge.visible = false;
            return;
        }
        telemetryBadge.visible = true;
        const tel = cropQualityTelemetry(canvas.cropRect, ew, eh, selectedTemplate.width, selectedTemplate.height);
        const outW = outputMode === 'screen' ? tel.outW : tel.srcW;
        const outH = outputMode === 'screen' ? tel.outH : tel.srcH;
        const qKey = `cropper.quality_${tel.quality}`;
        telemetryBadge.label = `${tel.srcW}×${tel.srcH} → ${outW}×${outH} · ${t(qKey)}`;
        for (const cls of ['duvar-quality-super', 'duvar-quality-exact', 'duvar-quality-good', 'duvar-quality-upscale'])
            telemetryBadge.remove_css_class(cls);
        telemetryBadge.add_css_class(`duvar-quality-${tel.quality}`);
    };

    const wrapScroll = new Gtk.ScrolledWindow({
        hscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
        vscrollbar_policy: Gtk.PolicyType.NEVER,
        propagate_natural_height: true,
    });
    wrapScroll.set_child(root);

    return {
        widget: wrapScroll,
        primaryMonitor: primary,
        updateTelemetry,
        cycleGrid() {
            gridDrop.selected = (gridDrop.selected + 1) % grids.length;
        },
        toggleDesktopOverlay() {
            desktopToggle.active = !desktopToggle.active;
        },
        getCropState() {
            return {
                rotation: canvas.rotation,
                flipH: canvas.flipH,
                flipV: canvas.flipV,
                cropRect: canvas.cropRect,
                targetW: selectedTemplate.width,
                targetH: selectedTemplate.height,
                outputMode,
            };
        },
        getOutputDimensions() {
            const ew = canvas.effectiveWidth;
            const eh = canvas.effectiveHeight;
            if (outputMode === 'screen')
                return {width: selectedTemplate.width, height: selectedTemplate.height};
            const tel = cropQualityTelemetry(canvas.cropRect, Math.max(1, ew), Math.max(1, eh), selectedTemplate.width, selectedTemplate.height);
            return {width: tel.srcW, height: tel.srcH};
        },
    };
}

/**
 * Standalone Screen-Resolution Framing Studio Dialog.
 * Opens whenever the user clicks Apply (Light / Dark / Both) with crop_on_apply enabled.
 */
export function openWallpaperCropper(parent, state, itemOrUri, initialTarget = 'both', options = {}) {
    const {t, engine, config} = state;
    const isUri = typeof itemOrUri === 'string';
    const item = isUri ? {
        id: `local:${sha256Hex(itemOrUri).slice(0, 12)}`,
        title: GLib.path_get_basename(itemOrUri),
        image: itemOrUri,
        local: true,
        provider: 'Yerel',
    } : itemOrUri;
    if (!item) return null;

    let activeTarget = ['light', 'dark', 'both'].includes(initialTarget) ? initialTarget : 'both';
    let closed = false;
    let applying = false;
    let loadedPixbuf = null;
    const loadCancel = new Gio.Cancellable();

    const dialog = new Adw.Dialog({
        title: t('cropper.title'),
        content_width: 1080,
        content_height: 760,
    });
    const toasts = new Adw.ToastOverlay();
    const toolbar = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    const {primary} = buildMonitorTemplates(t);
    const winTitle = new Adw.WindowTitle({
        title: t('cropper.title'),
        subtitle: `${primary.width} × ${primary.height} · ${primary.ratioLabel}`,
    });
    header.set_title_widget(winTitle);

    const zoomBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, css_classes: ['linked']});
    const zoomOutBtn = new Gtk.Button({icon_name: 'zoom-out-symbolic', tooltip_text: t('lightbox.zoom_out')});
    const zoomToggle = new Gtk.ToggleButton({label: 'Fit', tooltip_text: t('lightbox.zoom_100')});
    const zoomInBtn = new Gtk.Button({icon_name: 'zoom-in-symbolic', tooltip_text: t('lightbox.zoom_in')});
    const fitBtn = new Gtk.Button({icon_name: 'zoom-fit-best-symbolic', tooltip_text: t('lightbox.fit_window')});
    for (const b of [zoomOutBtn, zoomToggle, zoomInBtn, fitBtn]) zoomBox.append(b);
    header.pack_start(zoomBox);
    toolbar.add_top_bar(header);

    const mainCol = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 0});
    const overlay = new Gtk.Overlay({hexpand: true, vexpand: true, css_classes: ['duvar-lightbox-canvas']});
    const canvas = new DuvarProCanvas();
    overlay.set_child(canvas);

    const progress = new Gtk.ProgressBar({
        valign: Gtk.Align.START,
        hexpand: true,
        visible: true,
        css_classes: ['osd', 'duvar-lightbox-progress'],
    });
    overlay.add_overlay(progress);

    const hudPill = new Gtk.Label({
        label: t('lightbox.loading_original'),
        halign: Gtk.Align.START,
        valign: Gtk.Align.END,
        margin_start: 12,
        margin_bottom: 12,
        css_classes: ['osd', 'duvar-hud-pill', 'caption'],
    });
    overlay.add_overlay(hudPill);
    mainCol.append(overlay);

    const bottom = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 10,
        css_classes: ['duvar-lightbox-bottom'],
    });

    const framing = createFramingControls(canvas, config, t, {
        onConfigChanged: () => {
            if (state.onConfigChanged)
                state.onConfigChanged(false);
        },
        onChanged: () => updateConfirmLabel(),
    });
    canvas.setCropEnabled(true);
    bottom.append(framing.widget);

    // Bottom Action Row: [Apply Uncropped]   [Light | Dark | Both]   [Confirm and Apply]
    const actionRow = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 10});

    const uncroppedBtn = new Gtk.Button({
        label: t('common.apply_uncropped'),
        css_classes: ['flat'],
    });
    actionRow.append(uncroppedBtn);

    const leftSpace = new Gtk.Box({hexpand: true});
    actionRow.append(leftSpace);

    const targetGroup = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, css_classes: ['linked']});
    const targetBtns = {};
    const targetDefs = [
        ['light', 'weather-clear-symbolic', t('common.apply_light_short'), 'duvar-apply-light'],
        ['dark', 'weather-clear-night-symbolic', t('common.apply_dark_short'), 'duvar-apply-dark'],
        ['both', 'preferences-desktop-wallpaper-symbolic', t('common.apply_both_short'), 'duvar-apply-both'],
    ];
    const syncingTarget = false;
    let firstTargetBtn = null;
    for (const [id, icon, label, cls] of targetDefs) {
        const btn = new Gtk.ToggleButton({
            active: id === activeTarget,
            css_classes: [cls],
        });
        if (!firstTargetBtn) btn.group = null;
        else btn.set_group(firstTargetBtn);
        if (!firstTargetBtn) firstTargetBtn = btn;
        const box = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 5});
        box.append(new Gtk.Image({icon_name: icon}));
        box.append(new Gtk.Label({label}));
        btn.set_child(box);
        btn.connect('toggled', () => {
            if (syncingTarget || !btn.active) return;
            activeTarget = id;
            updateConfirmLabel();
        });
        targetBtns[id] = btn;
        targetGroup.append(btn);
    }
    actionRow.append(targetGroup);

    const confirmBtn = new Gtk.Button({
        label: t('common.confirm_apply'),
        css_classes: ['suggested-action', 'pill', 'duvar-action-btn'],
        sensitive: false,
    });
    actionRow.append(confirmBtn);

    bottom.append(actionRow);
    mainCol.append(bottom);
    toolbar.set_content(mainCol);
    toasts.set_child(toolbar);
    dialog.set_child(toasts);

    const toast = msg => {
        if (!closed) toasts.add_toast(new Adw.Toast({title: String(msg), timeout: 3}));
    };

    const updateConfirmLabel = () => {
        const dims = framing.getOutputDimensions();
        const targetLabel = activeTarget === 'light'
            ? t('common.apply_light_short')
            : activeTarget === 'dark'
                ? t('common.apply_dark_short')
                : t('common.apply_both_short');
        confirmBtn.label = t('cropper.apply_target_with_res', {
            target: targetLabel,
            width: dims.width,
            height: dims.height,
        });
    };

    let syncingZoom = false;
    const updateHud = () => {
        const ew = canvas.effectiveWidth;
        const eh = canvas.effectiveHeight;
        if (ew <= 0 || eh <= 0) return;
        const pct = Math.round(canvas.currentScale * 100);
        syncingZoom = true;
        zoomToggle.label = canvas.fitMode === 'fit' ? 'Fit' : `${pct}%`;
        zoomToggle.active = canvas.fitMode === 'free' && Math.abs(canvas.currentScale - 1.0) < 0.03;
        syncingZoom = false;
        const cr = canvas.cropRectPx;
        hudPill.label = `${ew}×${eh} · ${pct}% · ${cr.width}×${cr.height}`;
        framing.updateTelemetry();
        updateConfirmLabel();
    };

    canvas.onViewChanged = updateHud;
    canvas.onCropChanged = updateHud;

    zoomToggle.connect('toggled', () => {
        if (syncingZoom) return;
        if (zoomToggle.active) canvas.setZoom(1.0);
        else canvas.setFit();
    });
    zoomInBtn.connect('clicked', () => canvas.zoomBy(1.25));
    zoomOutBtn.connect('clicked', () => canvas.zoomBy(1 / 1.25));
    fitBtn.connect('clicked', () => canvas.setFit());

    // Show cached thumbnail immediately while original pixbuf loads
    const cachedThumb = engine ? engine.getCachedTexture(item.id) : null;
    if (cachedThumb) canvas.setPlaceholderTexture(cachedThumb);

    let pulseId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
        if (closed || loadedPixbuf) {
            pulseId = 0;
            return GLib.SOURCE_REMOVE;
        }
        progress.pulse();
        return GLib.SOURCE_CONTINUE;
    });

    const loadPixbufAsync = async () => {
        if (item.local || item.image?.startsWith('file://')) {
            const path = item.image.startsWith('file://')
                ? Gio.File.new_for_uri(item.image).get_path()
                : item.image;
            if (!path || !GLib.file_test(path, GLib.FileTest.IS_REGULAR))
                throw new Error('Dosya bulunamadı');
            const stream = await new Promise((resolve, reject) => {
                Gio.File.new_for_path(path).read_async(GLib.PRIORITY_DEFAULT, loadCancel, (src, res) => {
                    try { resolve(src.read_finish(res)); } catch (e) { reject(e); }
                });
            });
            const pixbuf = await new Promise((resolve, reject) => {
                GdkPixbuf.Pixbuf.new_from_stream_async(stream, loadCancel, (_s, res) => {
                    try { resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(res)); } catch (e) { reject(e); }
                });
            });
            return {pixbuf, texture: Gdk.Texture.new_for_pixbuf(pixbuf)};
        }
        return engine.loadOriginalWithPixbuf(item, loadCancel);
    };

    loadPixbufAsync().then(res => {
        if (closed || loadCancel.is_cancelled()) return;
        loadedPixbuf = res.pixbuf;
        progress.visible = false;
        confirmBtn.sensitive = true;
        canvas.setImage(res.texture, res.pixbuf, {resetView: true});
        updateHud();
    }).catch(err => {
        if (closed || loadCancel.is_cancelled()) return;
        progress.visible = false;
        hudPill.label = `${t('common.failed')}: ${err?.message || err}`;
        toast(err?.message || err);
    });

    const applyUncropped = () => {
        if (applying) return;
        const dl = state.findDownloaded ? state.findDownloaded(item.id) : null;
        const ownedPath = typeof item._ownedLocal === 'string' ? item._ownedLocal : item._ownedLocal?.path;
        const localUri = (item.local || item.image?.startsWith('file://'))
            ? (item.image.startsWith('file://') ? item.image : Gio.File.new_for_path(item.image).get_uri())
            : (ownedPath && GLib.file_test(ownedPath, GLib.FileTest.IS_REGULAR))
                ? Gio.File.new_for_path(ownedPath).get_uri()
                : dl
                    ? Gio.File.new_for_path(dl.path).get_uri()
                    : null;
        if (localUri) {
            applyWallpaper(localUri, activeTarget);
            if (state.refreshUndoState) state.refreshUndoState();
            const key = activeTarget === 'light' ? 'lightbox.toast_light_set'
                : activeTarget === 'dark' ? 'lightbox.toast_dark_set' : 'lightbox.toast_both_set';
            if (state.toast) state.toast(t(key));
            options.onApplied?.(activeTarget, localUri);
            dialog.close();
        } else if (state.enqueueDownload) {
            state.enqueueDownload(item, activeTarget);
            if (state.toast) state.toast(t('common.downloading'));
            dialog.close();
        }
    };

    const confirmCrop = async () => {
        if (applying || !loadedPixbuf) return;
        applying = true;
        confirmBtn.sensitive = false;
        progress.visible = true;
        try {
            const rawExt = (String(item.image || '').split('?')[0].split('.').pop() || 'jpg').toLowerCase();
            const sourceExt = rawExt === 'png' ? 'png' : 'jpg';
            const res = await saveAndApplyCroppedWallpaper({
                pixbuf: loadedPixbuf,
                itemId: item.id,
                sourceExt,
                cropState: framing.getCropState(),
                targetTheme: activeTarget,
            });
            if (closed) return;
            if (state.refreshUndoState) state.refreshUndoState();
            options.onApplied?.(activeTarget, res.uri);
            if (!item.local && state.enqueueDownload && !state.findDownloaded?.(item.id) && !state.isDownloading?.(item.id)) {
                // Save original cleanly in background without re-applying over framed wallpaper
                state.enqueueDownload(item, null);
            }
            if (state.toast) state.toast(t('cropper.toast_cropped_applied', {width: res.width, height: res.height}));
            dialog.close();
        } catch (err) {
            if (!closed) {
                applying = false;
                confirmBtn.sensitive = true;
                progress.visible = false;
                toast(`${t('common.failed')}: ${err?.message || err}`);
            }
        }
    };

    uncroppedBtn.connect('clicked', applyUncropped);
    confirmBtn.connect('clicked', () => { confirmCrop().catch(err => console.error('Duvar cropper:', err)); });

    const keys = new Gtk.EventControllerKey({propagation_phase: Gtk.PropagationPhase.CAPTURE});
    keys.connect('key-pressed', (_c, keyval, _keycode, mod) => {
        const shift = Boolean(mod & Gdk.ModifierType.SHIFT_MASK);
        const step = shift ? 1 : 10;
        if (keyval === Gdk.KEY_space) { canvas.setSpacePan(true); return true; }
        if (keyval === Gdk.KEY_Return || keyval === Gdk.KEY_KP_Enter) {
            confirmCrop().catch(err => console.error('Duvar cropper:', err));
            return true;
        }
        if (keyval === Gdk.KEY_Left) { canvas.nudgeCrop(-step, 0); return true; }
        if (keyval === Gdk.KEY_Right) { canvas.nudgeCrop(step, 0); return true; }
        if (keyval === Gdk.KEY_Up) { canvas.nudgeCrop(0, -step); return true; }
        if (keyval === Gdk.KEY_Down) { canvas.nudgeCrop(0, step); return true; }
        if (keyval === Gdk.KEY_g || keyval === Gdk.KEY_G) { framing.cycleGrid(); return true; }
        if (keyval === Gdk.KEY_p || keyval === Gdk.KEY_P) { framing.toggleDesktopOverlay(); return true; }
        if (keyval === Gdk.KEY_r) { canvas.rotate(90); return true; }
        if (keyval === Gdk.KEY_R) { canvas.rotate(-90); return true; }
        if (keyval === Gdk.KEY_h || keyval === Gdk.KEY_H) { canvas.toggleFlipH(); return true; }
        if (keyval === Gdk.KEY_v || keyval === Gdk.KEY_V) { canvas.toggleFlipV(); return true; }
        if (keyval === Gdk.KEY_0) { canvas.setFit(); return true; }
        if (keyval === Gdk.KEY_1) { canvas.setZoom(1.0); return true; }
        if (keyval === Gdk.KEY_plus || keyval === Gdk.KEY_equal) { canvas.zoomBy(1.25); return true; }
        if (keyval === Gdk.KEY_minus) { canvas.zoomBy(1 / 1.25); return true; }
        return false;
    });
    keys.connect('key-released', (_c, keyval) => {
        if (keyval === Gdk.KEY_space) canvas.setSpacePan(false);
    });
    dialog.add_controller(keys);

    dialog.connect('closed', () => {
        closed = true;
        if (pulseId) {
            GLib.Source.remove(pulseId);
            pulseId = 0;
        }
        loadCancel.cancel();
        canvas.clear();
    });

    updateConfirmLabel();
    dialog.present(parent);
    return dialog;
}
