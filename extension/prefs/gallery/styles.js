import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

export const GALLERY_CSS = `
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
.duvar-apply-light:hover {
    background-color: alpha(#f5c211, 0.16);
    color: inherit;
}
.duvar-apply-dark:hover {
    background-color: alpha(#62a0ea, 0.16);
    color: inherit;
}
.duvar-apply-both {
    font-weight: 700;
}
.duvar-lightbox-apply-pill {
    border-radius: 10px;
}
.duvar-dl-apply-pill > button {
    min-height: 28px;
    min-width: 28px;
    padding: 0 7px;
}
.duvar-crop-toolbar {
    background-color: alpha(currentColor, 0.045);
    border: 1px solid alpha(currentColor, 0.08);
    border-radius: 12px;
    padding: 8px 10px;
}
.duvar-hud-pill {
    border-radius: 999px;
    padding: 4px 10px;
    font-weight: 600;
    background-color: rgba(16, 19, 26, 0.78);
    color: #ffffff;
}
.duvar-lightbox-progress {
    min-height: 3px;
}
.duvar-quality-super {
    background-color: rgba(46, 194, 126, 0.88);
    color: #072214;
}
.duvar-quality-exact {
    background-color: rgba(53, 132, 228, 0.88);
    color: #ffffff;
}
.duvar-quality-good {
    background-color: rgba(229, 165, 10, 0.88);
    color: #1c1708;
}
.duvar-quality-upscale {
    background-color: rgba(224, 27, 36, 0.88);
    color: #ffffff;
}
`;

export const WallpaperRow = GObject.registerClass({
    GTypeName: 'DuvarWallpaperRow',
}, class WallpaperRow extends GObject.Object {
    constructor(item) {
        super();
        this.item = item;
    }
});

export function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function makeIconButton(iconName, label, cssClasses = []) {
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

export function makeIconToggle(iconName, label, active = false, cssClasses = []) {
    const btn = new Gtk.ToggleButton({active, css_classes: cssClasses});
    const box = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 5, halign: Gtk.Align.CENTER});
    box.append(new Gtk.Image({icon_name: iconName}));
    box.append(new Gtk.Label({label}));
    btn.set_child(box);
    return btn;
}
