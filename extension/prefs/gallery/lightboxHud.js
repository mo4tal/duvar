import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import {DuvarProCanvas} from './canvasWidget.js';
import {createFramingControls} from './cropper.js';

export function createLightboxUi(
    t,
    config,
    initialItem,
    onFramingConfigChanged,
    onFramingChanged
) {
    const dialog = new Adw.Dialog({
        title: initialItem?.title || 'Duvar',
        content_width: 1140,
        content_height: 800,
    });
    const toasts = new Adw.ToastOverlay();
    const toolbar = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    const winTitle = new Adw.WindowTitle({
        title: initialItem?.title || 'Duvar',
        subtitle: initialItem?.provider || '',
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

    // End controls: [Crop] [Transform Menu] [Info Drawer]
    const cropToggle = new Gtk.ToggleButton({
        icon_name: 'duvar-crop-symbolic',
        tooltip_text: t('lightbox.crop_mode'),
    });

    const transformPop = new Gtk.Popover();
    const xfBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 2,
        margin_top: 4,
        margin_bottom: 4,
        margin_start: 4,
        margin_end: 4,
    });
    const addMenuRow = (label, icon, fn) => {
        const btn = new Gtk.Button({css_classes: ['flat']});
        const row = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 8});
        row.append(new Gtk.Image({icon_name: icon}));
        row.append(new Gtk.Label({label, xalign: 0, hexpand: true}));
        btn.set_child(row);
        btn.connect('clicked', () => { transformPop.popdown(); fn(); });
        xfBox.append(btn);
        return btn;
    };
    addMenuRow(t('lightbox.zoom_fill'), 'view-fullscreen-symbolic', () => canvas.setFill(true));
    addMenuRow(t('lightbox.zoom_200'), 'zoom-in-symbolic', () => canvas.setZoom(2.0));
    xfBox.append(new Gtk.Separator());
    addMenuRow(t('lightbox.rotate_cw'), 'object-rotate-right-symbolic', () => canvas.rotate(90));
    addMenuRow(t('lightbox.rotate_ccw'), 'object-rotate-left-symbolic', () => canvas.rotate(-90));
    addMenuRow(t('lightbox.flip_h'), 'object-flip-horizontal-symbolic', () => canvas.toggleFlipH());
    addMenuRow(t('lightbox.flip_v'), 'object-flip-vertical-symbolic', () => canvas.toggleFlipV());
    addMenuRow(t('common.reset'), 'edit-undo-symbolic', () => canvas.resetTransforms());
    xfBox.append(new Gtk.Separator());
    const checkerBtn = new Gtk.CheckButton({
        label: t('lightbox.checkerboard'),
        active: Boolean(config.behavior.checkerboard),
        margin_start: 6,
        margin_end: 6,
        margin_top: 4,
        margin_bottom: 4,
    });
    xfBox.append(checkerBtn);
    transformPop.set_child(xfBox);

    const transformBtn = new Gtk.MenuButton({
        icon_name: 'object-rotate-right-symbolic',
        tooltip_text: t('lightbox.transforms'),
        popover: transformPop,
    });

    const infoToggle = new Gtk.ToggleButton({
        icon_name: 'dialog-information-symbolic',
        tooltip_text: t('lightbox.info_drawer'),
    });

    header.pack_end(infoToggle);
    header.pack_end(transformBtn);
    header.pack_end(cropToggle);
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

    // Main GPU Canvas Overlay + Top Progress Bar + Floating HUD + Prev/Next OSD
    const overlay = new Gtk.Overlay({hexpand: true, vexpand: true, css_classes: ['duvar-lightbox-canvas']});
    const canvas = new DuvarProCanvas();
    canvas.setCheckerboard(Boolean(config.behavior.checkerboard));
    overlay.set_child(canvas);

    checkerBtn.connect('toggled', () => {
        canvas.setCheckerboard(checkerBtn.active);
    });

    const progress = new Gtk.ProgressBar({
        valign: Gtk.Align.START,
        hexpand: true,
        visible: false,
        css_classes: ['osd', 'duvar-lightbox-progress'],
    });
    overlay.add_overlay(progress);

    const hudPill = new Gtk.Label({
        label: '',
        halign: Gtk.Align.START,
        valign: Gtk.Align.END,
        margin_start: 12,
        margin_bottom: 12,
        visible: false,
        css_classes: ['osd', 'duvar-hud-pill', 'caption'],
    });
    overlay.add_overlay(hudPill);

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

    // Inline Screen-Resolution Framing Studio Revealer
    const mainCol = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 0});
    mainCol.append(overlay);

    const framingRevealer = new Gtk.Revealer({
        transition_type: Gtk.RevealerTransitionType.SLIDE_UP,
        transition_duration: 180,
        reveal_child: false,
    });
    const framingWrap = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 6,
        margin_start: 14,
        margin_end: 14,
        margin_top: 8,
        margin_bottom: 2,
    });
    const framing = createFramingControls(canvas, config, t, {
        onConfigChanged: onFramingConfigChanged,
        onChanged: onFramingChanged,
    });
    framingWrap.append(framing.widget);
    framingRevealer.set_child(framingWrap);
    mainCol.append(framingRevealer);

    // Bottom status + aesthetic action bar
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

    // Linked Light / Dark / Both apply pill.
    const applyPill = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        css_classes: ['linked', 'duvar-lightbox-apply-pill'],
    });
    const lightBtn = new Gtk.Button({
        css_classes: ['duvar-action-btn', 'duvar-apply-light'],
    });
    const lightBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
    lightBox.append(new Gtk.Image({icon_name: 'weather-clear-symbolic'}));
    lightBox.append(new Gtk.Label({label: t('common.apply_light')}));
    lightBtn.set_child(lightBox);
    lightBtn.tooltip_text = t('common.apply_light');

    const darkBtn = new Gtk.Button({
        css_classes: ['duvar-action-btn', 'duvar-apply-dark'],
    });
    const darkBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
    darkBox.append(new Gtk.Image({icon_name: 'weather-clear-night-symbolic'}));
    darkBox.append(new Gtk.Label({label: t('common.apply_dark')}));
    darkBtn.set_child(darkBox);
    darkBtn.tooltip_text = t('common.apply_dark');

    const bothBtn = new Gtk.Button({
        css_classes: ['suggested-action', 'duvar-action-btn', 'duvar-apply-both'],
    });
    const bothBox = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 6});
    bothBox.append(new Gtk.Image({icon_name: 'preferences-desktop-wallpaper-symbolic'}));
    bothBox.append(new Gtk.Label({label: t('common.apply_both')}));
    bothBtn.set_child(bothBox);
    bothBtn.tooltip_text = t('common.apply_both');

    applyPill.append(lightBtn);
    applyPill.append(darkBtn);
    applyPill.append(bothBtn);

    const uncroppedBtn = new Gtk.Button({
        label: t('common.apply_uncropped'),
        css_classes: ['flat', 'duvar-action-btn'],
        visible: false,
    });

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

    for (const w of [applyPill, uncroppedBtn, sep, favBtn, dlBtn, trashBtn, openFolderBtn, sourceBtn])
        actions.append(w);

    bottom.append(statusRow);
    bottom.append(actions);
    mainCol.append(bottom);
    split.set_content(mainCol);
    toolbar.set_content(split);
    toasts.set_child(toolbar);
    dialog.set_child(toasts);

    return {
        dialog, toasts, split, winTitle, zoomOutBtn, zoomToggle, zoomInBtn,
        fitBtn, cropToggle, checkerBtn, transformBtn, infoToggle, drawerBox,
        canvas, progress, hudPill, prevBtn, nextBtn, framingRevealer, framing,
        qualityLabel, lightBtn, darkBtn, bothBtn, uncroppedBtn, favBtn,
        dlBtn, trashBtn, openFolderBtn, sourceBtn,
    };
}
