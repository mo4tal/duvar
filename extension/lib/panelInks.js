import Clutter from 'gi://Clutter';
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
const PANEL_MERGE_CLASSES = ['duvar-pill-left', 'duvar-pill-mid', 'duvar-pill-right'];
const PANEL_HOST_CLASSES = ['duvar-panel-capsule', 'duvar-panel-scrim'];
const PANEL_INK_DEBOUNCE_MS = 80;
const MERGE_MAX_GAP_PX = 4;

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

    _isAlertButton(actor) {
        return actor.has_style_class_name('screen-recording-indicator') ||
            actor.has_style_class_name('screen-sharing-indicator');
    }

    _isEffectivelyVisible(actor, stopAt) {
        for (let node = actor; node && node !== stopAt; node = node.get_parent()) {
            if (!node.visible)
                return false;
        }
        return true;
    }

    _collectSlotButtons(slot, stopAt) {
        const buttons = [];
        const visit = (actor, depth) => {
            if (!(actor instanceof St.Widget) || depth > 2 || !actor.visible)
                return;
            if (actor.has_style_class_name('panel-button')) {
                if (this._isEffectivelyVisible(actor, stopAt))
                    buttons.push(actor);
                return;
            }
            for (const child of actor.get_children())
                visit(child, depth + 1);
        };
        visit(slot, 0);
        return buttons;
    }

    _collectPanelButtons() {
        const buttons = [];
        const visit = (actor, depth) => {
            if (!(actor instanceof St.Widget) || depth > 2)
                return;
            if (actor.has_style_class_name('panel-button')) {
                if (!this._isAlertButton(actor))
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

    _panelBoxes() {
        return [Main.panel?._leftBox, Main.panel?._centerBox, Main.panel?._rightBox]
            .filter(box => box instanceof St.Widget);
    }

    _trackButton(button) {
        if (this._panelButtons.has(button))
            return;
        const boxes = new Set(this._panelBoxes());
        const entries = [];
        const parent = button.get_parent();
        const detachParentSignals = () => {
            for (let i = entries.length - 1; i >= 0; i--) {
                const [actor, id] = entries[i];
                if (actor !== button) {
                    actor.disconnect(id);
                    entries.splice(i, 1);
                }
            }
        };
        entries.push(
            [button, button.connect('destroy', () => {
                detachParentSignals();
                this._panelButtons.delete(button);
            })],
            [button, button.connect('notify::visible', () => this.schedule())]
        );
        if (parent instanceof St.Widget && !boxes.has(parent))
            entries.push([parent, parent.connect('notify::visible', () => this.schedule())]);
        this._panelButtons.set(button, entries);
    }

    _untrackButton(button) {
        const entries = this._panelButtons.get(button);
        if (!entries)
            return;
        for (const [actor, id] of entries)
            actor.disconnect(id);
        this._panelButtons.delete(button);
    }

    _stripClasses(actor, classes) {
        for (const cls of classes) {
            if (actor.has_style_class_name(cls))
                actor.remove_style_class_name(cls);
        }
    }

    _setMergeClass(button, targetClass) {
        for (const cls of PANEL_MERGE_CLASSES) {
            if (cls !== targetClass && button.has_style_class_name(cls))
                button.remove_style_class_name(cls);
        }
        if (targetClass && !button.has_style_class_name(targetClass))
            button.add_style_class_name(targetClass);
    }

    _flushMergeRun(run, isRtl) {
        if (run.length < 2) {
            for (const entry of run)
                this._setMergeClass(entry.button, null);
            return;
        }
        const ordered = isRtl ? [...run].reverse() : run;
        for (let i = 0; i < ordered.length; i++) {
            const cls = i === 0
                ? 'duvar-pill-left'
                : i === ordered.length - 1
                    ? 'duvar-pill-right'
                    : 'duvar-pill-mid';
            this._setMergeClass(ordered[i].button, cls);
        }
    }

    _syncMergedPills(mergeActive) {
        if (!mergeActive) {
            for (const button of this._panelButtons.keys())
                this._setMergeClass(button, null);
            return;
        }
        for (const box of this._panelBoxes()) {
            const isRtl = box.get_text_direction() === Clutter.TextDirection.RTL;
            let run = [];
            for (const slot of box.get_children()) {
                if (!slot.visible)
                    continue;
                const slotButtons = this._collectSlotButtons(slot, box);
                if (slotButtons.length === 0) {
                    // Hidden indicator buttons inside a visible St.Bin occupy 0px;
                    // only break the visual run if a real non-button widget takes space.
                    if (slot.width > 0) {
                        this._flushMergeRun(run, isRtl);
                        run = [];
                    }
                    continue;
                }
                const [slotX] = slot.get_transformed_position();
                const slotW = slot.width;
                for (const button of slotButtons) {
                    if (this._isAlertButton(button)) {
                        this._setMergeClass(button, null);
                        this._flushMergeRun(run, isRtl);
                        run = [];
                        continue;
                    }
                    const pillClass = button.has_style_class_name('duvar-ink-pill-dark')
                        ? 'duvar-ink-pill-dark'
                        : button.has_style_class_name('duvar-ink-pill-light')
                            ? 'duvar-ink-pill-light'
                            : null;
                    if (!pillClass) {
                        this._setMergeClass(button, null);
                        this._flushMergeRun(run, isRtl);
                        run = [];
                        continue;
                    }
                    if (run.length > 0) {
                        const prev = run[run.length - 1];
                        let gapOk = prev.pillClass === pillClass;
                        if (gapOk && prev.slot !== slot && prev.slotW > 0 && slotW > 0 &&
                            Number.isFinite(prev.slotX) && Number.isFinite(slotX)) {
                            const gap = isRtl
                                ? prev.slotX - (slotX + slotW)
                                : slotX - (prev.slotX + prev.slotW);
                            gapOk = gap <= MERGE_MAX_GAP_PX;
                        }
                        if (!gapOk) {
                            this._flushMergeRun(run, isRtl);
                            run = [];
                        }
                    }
                    run.push({button, pillClass, slot, slotX, slotW});
                }
            }
            this._flushMergeRun(run, isRtl);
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
        const {enabled, panelStyle, capsuleMerge, optical, dark} = this._getState();
        if (!Main.panel || !enabled || (!optical && panelStyle !== 'capsule')) {
            this.clear();
            return;
        }
        this._syncHostClasses(panelStyle);
        const currentButtons = new Set(this._collectPanelButtons());
        for (const prev of [...this._panelButtons.keys()]) {
            if (!currentButtons.has(prev)) {
                this._stripClasses(prev, PANEL_INK_CLASSES);
                this._stripClasses(prev, PANEL_MERGE_CLASSES);
                this._untrackButton(prev);
            }
        }
        for (const button of currentButtons)
            this._trackButton(button);

        const mergeActive = Boolean(capsuleMerge) && (panelStyle === 'capsule' || panelStyle === 'smart');

        if (panelStyle === 'capsule') {
            const targetClass = dark ? 'duvar-ink-pill-dark' : 'duvar-ink-pill-light';
            for (const button of currentButtons) {
                if (!this._isEffectivelyVisible(button, Main.panel)) {
                    this._stripClasses(button, PANEL_INK_CLASSES);
                    this._stripClasses(button, PANEL_MERGE_CLASSES);
                    continue;
                }
                for (const cls of PANEL_INK_CLASSES) {
                    if (cls !== targetClass && button.has_style_class_name(cls))
                        button.remove_style_class_name(cls);
                }
                if (!button.has_style_class_name(targetClass))
                    button.add_style_class_name(targetClass);
            }
            this._syncMergedPills(mergeActive);
            return;
        }

        const [panelX] = Main.panel.get_transformed_position();
        const panelW = Main.panel.width;
        if (!Number.isFinite(panelX) || !Number.isFinite(panelW) || panelW <= 0)
            return;
        for (const button of currentButtons) {
            if (!this._isEffectivelyVisible(button, Main.panel)) {
                this._stripClasses(button, PANEL_INK_CLASSES);
                this._stripClasses(button, PANEL_MERGE_CLASSES);
                continue;
            }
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
        this._syncMergedPills(mergeActive);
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
        for (const [button, entries] of this._panelButtons.entries()) {
            for (const [actor, id] of entries)
                actor.disconnect(id);
            this._stripClasses(button, PANEL_INK_CLASSES);
            this._stripClasses(button, PANEL_MERGE_CLASSES);
        }
        this._panelButtons.clear();
        for (const button of this._collectPanelButtons()) {
            this._stripClasses(button, PANEL_INK_CLASSES);
            this._stripClasses(button, PANEL_MERGE_CLASSES);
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
