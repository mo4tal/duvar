import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {panelSliceMode} from './paletteMath.js';

const PANEL_INK_CLASSES = [
    'duvar-ink-light',
    'duvar-ink-dark',
    'duvar-ink-pill-light',
    'duvar-ink-pill-dark',
];
const PANEL_HOST_CLASSES = ['duvar-panel-capsule', 'duvar-panel-scrim'];
const PANEL_INK_DEBOUNCE_MS = 80;

export class PanelInks {
    constructor(getState) {
        this._getState = getState;
        this._panelInkTimer = 0;
        this._panelButtons = new Map();
        this._signals = [];
    }

    enable() {
        if (!Main.panel)
            return;
        this._signals.push([
            Main.panel,
            Main.panel.connect('notify::allocation', () => this.schedule()),
        ]);
        for (const box of [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox]) {
            if (!box)
                continue;
            this._signals.push(
                [box, box.connect('notify::allocation', () => this.schedule())],
                [box, box.connect('child-added', () => this.schedule())],
                [box, box.connect('child-removed', () => this.schedule())]
            );
        }
    }

    _collectPanelButtons() {
        const buttons = [];
        const visit = (actor, depth) => {
            if (!(actor instanceof St.Widget) || depth > 2)
                return;
            if (actor.has_style_class_name('panel-button')) {
                if (!actor.has_style_class_name('screen-recording-indicator') &&
                    !actor.has_style_class_name('screen-sharing-indicator'))
                    buttons.push(actor);
                return;
            }
            for (const child of actor.get_children())
                visit(child, depth + 1);
        };
        for (const box of [Main.panel?._leftBox, Main.panel?._centerBox, Main.panel?._rightBox]) {
            if (!(box instanceof St.Widget))
                continue;
            for (const child of box.get_children())
                visit(child, 0);
        }
        return buttons;
    }

    _trackButton(button) {
        if (this._panelButtons.has(button))
            return;
        const id = button.connect('destroy', () => {
            this._panelButtons.delete(button);
        });
        this._panelButtons.set(button, id);
    }

    _untrackButton(button) {
        const id = this._panelButtons.get(button);
        if (id) {
            button.disconnect(id);
            this._panelButtons.delete(button);
        }
    }

    _syncHostClasses(panelStyle) {
        if (!Main.panel)
            return;
        const wantCapsule = panelStyle === 'capsule';
        const wantScrim = panelStyle === 'scrim';
        const toggle = (cls, on) => {
            const has = Main.panel.has_style_class_name(cls);
            if (on && !has)
                Main.panel.add_style_class_name(cls);
            else if (!on && has)
                Main.panel.remove_style_class_name(cls);
        };
        toggle('duvar-panel-capsule', wantCapsule);
        toggle('duvar-panel-scrim', wantScrim);
    }

    schedule() {
        const {enabled, panelStyle, optical} = this._getState();
        if (!enabled || (!optical && panelStyle !== 'capsule'))
            return;
        if (this._panelInkTimer) {
            GLib.Source.remove(this._panelInkTimer);
            this._panelInkTimer = 0;
        }
        this._panelInkTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PANEL_INK_DEBOUNCE_MS, () => {
            this._panelInkTimer = 0;
            this.sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    sync() {
        const {enabled, panelStyle, optical, dark} = this._getState();
        if (!Main.panel || !enabled || (!optical && panelStyle !== 'capsule')) {
            this.clear();
            return;
        }
        this._syncHostClasses(panelStyle);
        const currentButtons = new Set(this._collectPanelButtons());
        for (const prev of [...this._panelButtons.keys()]) {
            if (!currentButtons.has(prev)) {
                for (const cls of PANEL_INK_CLASSES)
                    prev.remove_style_class_name(cls);
                this._untrackButton(prev);
            }
        }
        for (const button of currentButtons)
            this._trackButton(button);

        if (panelStyle === 'capsule') {
            const targetClass = dark ? 'duvar-ink-pill-dark' : 'duvar-ink-pill-light';
            for (const button of currentButtons) {
                if (!button.visible)
                    continue;
                for (const cls of PANEL_INK_CLASSES) {
                    if (cls !== targetClass && button.has_style_class_name(cls))
                        button.remove_style_class_name(cls);
                }
                if (!button.has_style_class_name(targetClass))
                    button.add_style_class_name(targetClass);
            }
            return;
        }

        const [panelX] = Main.panel.get_transformed_position();
        const panelW = Main.panel.width;
        if (!Number.isFinite(panelX) || !Number.isFinite(panelW) || panelW <= 0)
            return;
        for (const button of currentButtons) {
            if (!button.visible)
                continue;
            const [bx] = button.get_transformed_position();
            const bw = button.width;
            if (!Number.isFinite(bx) || !Number.isFinite(bw) || bw <= 0)
                continue;
            const x0 = Math.max(0, Math.min(1, (bx - panelX) / panelW));
            const x1 = Math.max(x0, Math.min(1, (bx + bw - panelX) / panelW));
            const mode = panelSliceMode(optical, x0, x1, dark, panelStyle);
            const targetClass = `duvar-ink-${mode}`;
            for (const cls of PANEL_INK_CLASSES) {
                if (cls !== targetClass && button.has_style_class_name(cls))
                    button.remove_style_class_name(cls);
            }
            if (!button.has_style_class_name(targetClass))
                button.add_style_class_name(targetClass);
        }
    }

    clear() {
        if (this._panelInkTimer) {
            GLib.Source.remove(this._panelInkTimer);
            this._panelInkTimer = 0;
        }
        if (Main.panel) {
            for (const cls of PANEL_HOST_CLASSES) {
                if (Main.panel.has_style_class_name(cls))
                    Main.panel.remove_style_class_name(cls);
            }
        }
        for (const [button, id] of this._panelButtons.entries()) {
            button.disconnect(id);
            for (const cls of PANEL_INK_CLASSES)
                button.remove_style_class_name(cls);
        }
        this._panelButtons.clear();
        for (const button of this._collectPanelButtons()) {
            for (const cls of PANEL_INK_CLASSES)
                button.remove_style_class_name(cls);
        }
    }

    destroy() {
        for (const [obj, id] of this._signals)
            obj.disconnect(id);
        this._signals = [];
        this.clear();
        this._getState = null;
    }
}
