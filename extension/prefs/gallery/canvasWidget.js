import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import {
    CROP_CURSOR_MAP, clamp, clampCropRect, computeAspectCropRect,
    computeMinimapRect, hitTestCropHandle, makeRect, moveCropRect, resizeCropRect,
} from './canvasMath.js';
import {
    appendOrientedTexture, drawCanvasMinimap, drawCanvasOverlay, drawCheckerboard,
} from './canvasRender.js';

export const DuvarProCanvas = GObject.registerClass({
    GTypeName: 'DuvarProCanvas',
}, class DuvarProCanvas extends Gtk.Widget {
    constructor(params = {}) {
        super({
            hexpand: true,
            vexpand: true,
            focusable: true,
            overflow: Gtk.Overflow.HIDDEN,
            ...params,
        });

        this._texture = null;
        this._pixbuf = null;
        this._placeholder = null;
        this._prevTexture = null;
        this._fadeAlpha = 0;

        this._rotation = 0; // 0, 90, 180, 270
        this._flipH = false;
        this._flipV = false;
        this._checkerboard = false;

        this._fitMode = 'fit'; // 'fit' | 'fill' | 'free'
        this._scale = 1.0;
        this._targetScale = 1.0;
        this._panX = 0.0; // offset of image center from widget center in px
        this._panY = 0.0;
        this._targetPanX = 0.0;
        this._targetPanY = 0.0;
        this._velX = 0.0;
        this._velY = 0.0;

        this._cropEnabled = false;
        this._cropAspect = 16 / 9;
        this._targetW = 1920;
        this._targetH = 1080;
        this._cropRect = {x: 0, y: 0, w: 1, h: 1};
        this._cropGrid = 'thirds';
        this._showDesktopOverlay = true;
        this._snapX = null;
        this._snapY = null;
        this._hoverHandle = null;

        this._spacePan = false;
        this._mouseX = 0;
        this._mouseY = 0;
        this._dragMode = null; // 'pan' | 'minimap' | 'crop-move' | 'crop-resize'
        this._dragHandle = null;
        this._dragStartPanX = 0;
        this._dragStartPanY = 0;
        this._dragStartCrop = null;
        this._lastDragX = 0;
        this._lastDragY = 0;
        this._lastDragTime = 0;
        this._pinchBase = 1.0;
        this._tickId = 0;
        this._lastTickUs = 0;

        this.onViewChanged = null;
        this.onCropChanged = null;
        this.onPointerPixel = null;
        this.onRightClick = null;

        this._setupControllers();
        this.connect('unrealize', () => this._stopTick());
    }

    get nativeWidth() {
        if (this._texture) return this._texture.get_intrinsic_width();
        if (this._pixbuf) return this._pixbuf.get_width();
        return 0;
    }

    get nativeHeight() {
        if (this._texture) return this._texture.get_intrinsic_height();
        if (this._pixbuf) return this._pixbuf.get_height();
        return 0;
    }

    get effectiveWidth() {
        const w = this.nativeWidth;
        const h = this.nativeHeight;
        return (this._rotation === 90 || this._rotation === 270) ? h : w;
    }

    get effectiveHeight() {
        const w = this.nativeWidth;
        const h = this.nativeHeight;
        return (this._rotation === 90 || this._rotation === 270) ? w : h;
    }

    get zoomFactor() { return this._targetScale; }
    get currentScale() { return this._scale; }
    get fitMode() { return this._fitMode; }
    get cropEnabled() { return this._cropEnabled; }
    get cropRect() { return {...this._cropRect}; }
    get rotation() { return this._rotation; }
    get flipH() { return this._flipH; }
    get flipV() { return this._flipV; }
    get pixbuf() { return this._pixbuf; }
    get texture() { return this._texture; }

    get cropRectPx() {
        const ew = this.effectiveWidth;
        const eh = this.effectiveHeight;
        if (ew <= 0 || eh <= 0) return {x: 0, y: 0, width: 0, height: 0};
        return {
            x: Math.round(this._cropRect.x * ew),
            y: Math.round(this._cropRect.y * eh),
            width: Math.max(1, Math.round(this._cropRect.w * ew)),
            height: Math.max(1, Math.round(this._cropRect.h * eh)),
        };
    }

    _activeTexture() {
        return this._texture || this._placeholder;
    }

    _activeSize() {
        const ew = this.effectiveWidth;
        const eh = this.effectiveHeight;
        if (ew > 0 && eh > 0) return {w: ew, h: eh};
        if (this._placeholder) {
            const pw = this._placeholder.get_intrinsic_width();
            const ph = this._placeholder.get_intrinsic_height();
            return (this._rotation === 90 || this._rotation === 270) ? {w: ph, h: pw} : {w: pw, h: ph};
        }
        return {w: 0, h: 0};
    }

    _computeFitScale(mode = 'fit') {
        const vw = Math.max(1, this.get_width());
        const vh = Math.max(1, this.get_height());
        const {w: iw, h: ih} = this._activeSize();
        if (iw <= 0 || ih <= 0) return 1.0;
        const pad = this._cropEnabled ? 36 : 16;
        const aw = Math.max(32, vw - pad);
        const ah = Math.max(32, vh - pad);
        if (mode === 'fill') return Math.max(vw / iw, vh / ih);
        return Math.min(aw / iw, ah / ih);
    }

    _clampPan(px, py, scale) {
        const vw = Math.max(1, this.get_width());
        const vh = Math.max(1, this.get_height());
        const {w: iw, h: ih} = this._activeSize();
        if (iw <= 0 || ih <= 0) return {x: 0, y: 0};
        const dispW = iw * scale;
        const dispH = ih * scale;
        const maxPanX = dispW > vw ? (dispW - vw) / 2 + 48 : 0;
        const maxPanY = dispH > vh ? (dispH - vh) / 2 + 48 : 0;
        return {
            x: dispW <= vw ? 0 : clamp(px, -maxPanX, maxPanX),
            y: dispH <= vh ? 0 : clamp(py, -maxPanY, maxPanY),
        };
    }

    _ensureTick() {
        if (this._tickId) return;
        this._lastTickUs = GLib.get_monotonic_time();
        this._tickId = this.add_tick_callback((_widget, frameClock) => {
            const nowUs = frameClock ? frameClock.get_frame_time() : GLib.get_monotonic_time();
            const dt = clamp((nowUs - this._lastTickUs) / 1e6, 0.001, 0.05);
            this._lastTickUs = nowUs;

            let moving = false;
            if (this._fitMode !== 'free') {
                const fs = this._computeFitScale(this._fitMode);
                this._targetScale = fs;
                this._targetPanX = 0;
                this._targetPanY = 0;
            }

            if (!this._dragMode && (Math.abs(this._velX) > 6 || Math.abs(this._velY) > 6)) {
                this._targetPanX += this._velX * dt;
                this._targetPanY += this._velY * dt;
                const clamped = this._clampPan(this._targetPanX, this._targetPanY, this._targetScale);
                if (clamped.x !== this._targetPanX) this._velX = 0;
                if (clamped.y !== this._targetPanY) this._velY = 0;
                this._targetPanX = clamped.x;
                this._targetPanY = clamped.y;
                const decay = Math.exp(-8.5 * dt);
                this._velX *= decay;
                this._velY *= decay;
                moving = true;
            } else if (!this._dragMode) {
                this._velX = 0;
                this._velY = 0;
            }

            const alpha = 1 - Math.exp(-20 * dt);
            const ds = Math.abs(this._targetScale - this._scale);
            const dx = Math.abs(this._targetPanX - this._panX);
            const dy = Math.abs(this._targetPanY - this._panY);

            if (ds > 0.0005 || dx > 0.25 || dy > 0.25) {
                this._scale += (this._targetScale - this._scale) * alpha;
                this._panX += (this._targetPanX - this._panX) * alpha;
                this._panY += (this._targetPanY - this._panY) * alpha;
                moving = true;
            } else {
                this._scale = this._targetScale;
                this._panX = this._targetPanX;
                this._panY = this._targetPanY;
            }

            if (this._fadeAlpha > 0.01) {
                this._fadeAlpha = Math.max(0, this._fadeAlpha - dt * 7.5);
                if (this._fadeAlpha <= 0.01) {
                    this._fadeAlpha = 0;
                    this._prevTexture = null;
                }
                moving = true;
            }

            this.queue_draw();
            if (!moving) {
                this._tickId = 0;
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopTick() {
        if (this._tickId) {
            this.remove_tick_callback(this._tickId);
            this._tickId = 0;
        }
    }

    _imageScreenRect(scale = this._scale, panX = this._panX, panY = this._panY) {
        const vw = Math.max(1, this.get_width());
        const vh = Math.max(1, this.get_height());
        const {w: iw, h: ih} = this._activeSize();
        if (iw <= 0 || ih <= 0) return {x: 0, y: 0, w: 0, h: 0};
        const dispW = iw * scale;
        const dispH = ih * scale;
        return {
            x: (vw - dispW) / 2 + panX,
            y: (vh - dispH) / 2 + panY,
            w: dispW,
            h: dispH,
        };
    }

    _cropScreenRect() {
        const imgR = this._imageScreenRect();
        return {
            x: imgR.x + this._cropRect.x * imgR.w,
            y: imgR.y + this._cropRect.y * imgR.h,
            w: this._cropRect.w * imgR.w,
            h: this._cropRect.h * imgR.h,
        };
    }

    _minimapRect() {
        const {w: iw, h: ih} = this._activeSize();
        return computeMinimapRect(
            this.get_width(), this.get_height(), iw, ih,
            this._cropEnabled, this._scale, this._computeFitScale('fit')
        );
    }

    setPlaceholderTexture(texture) {
        this._placeholder = texture || null;
        if (!this._texture && this._placeholder) {
            this._fitMode = 'fit';
            this._scale = this._computeFitScale('fit');
            this._targetScale = this._scale;
            this._panX = 0;
            this._panY = 0;
            this._targetPanX = 0;
            this._targetPanY = 0;
            this.queue_draw();
        }
    }

    setImage(texture, pixbuf = null, opts = {}) {
        const {resetView = true, crossfade = false} = opts;
        if (crossfade && (this._texture || this._placeholder)) {
            this._prevTexture = this._texture || this._placeholder;
            this._fadeAlpha = 1.0;
        } else {
            this._prevTexture = null;
            this._fadeAlpha = 0;
        }
        this._texture = texture || null;
        this._pixbuf = pixbuf || null;
        this._placeholder = null;

        if (resetView) {
            this._rotation = 0;
            this._flipH = false;
            this._flipV = false;
            this._fitMode = 'fit';
            const fs = this._computeFitScale('fit');
            this._scale = fs;
            this._targetScale = fs;
            this._panX = 0;
            this._panY = 0;
            this._targetPanX = 0;
            this._targetPanY = 0;
            this._velX = 0;
            this._velY = 0;
            this._recomputeCrop('max');
        } else {
            this._cropRect = clampCropRect(this._cropRect, this.effectiveWidth, this.effectiveHeight, this._cropAspect);
        }

        if (this._fadeAlpha > 0) this._ensureTick();
        else this.queue_draw();
        if (this.onViewChanged) this.onViewChanged();
        if (this.onCropChanged) this.onCropChanged();
    }

    clear() {
        this._stopTick();
        this._texture = null;
        this._pixbuf = null;
        this._placeholder = null;
        this._prevTexture = null;
        this._fadeAlpha = 0;
        this.queue_draw();
    }

    setFit(animate = true) {
        this._fitMode = 'fit';
        this._velX = 0;
        this._velY = 0;
        const fs = this._computeFitScale('fit');
        this._targetScale = fs;
        this._targetPanX = 0;
        this._targetPanY = 0;
        if (animate) this._ensureTick();
        else {
            this._scale = fs;
            this._panX = 0;
            this._panY = 0;
            this.queue_draw();
        }
        if (this.onViewChanged) this.onViewChanged();
    }

    setFill(animate = true) {
        this._fitMode = 'fill';
        this._velX = 0;
        this._velY = 0;
        const fs = this._computeFitScale('fill');
        this._targetScale = fs;
        this._targetPanX = 0;
        this._targetPanY = 0;
        if (animate) this._ensureTick();
        else {
            this._scale = fs;
            this._panX = 0;
            this._panY = 0;
            this.queue_draw();
        }
        if (this.onViewChanged) this.onViewChanged();
    }

    setZoom(factor, anchorX = null, anchorY = null, animate = true) {
        const {w: iw, h: ih} = this._activeSize();
        if (iw <= 0 || ih <= 0) return;
        const vw = Math.max(1, this.get_width());
        const vh = Math.max(1, this.get_height());
        const ax = anchorX !== null ? anchorX : vw / 2;
        const ay = anchorY !== null ? anchorY : vh / 2;
        const nextScale = clamp(factor, 0.05, 12.0);
        const curScale = Math.max(0.01, this._targetScale);

        const relX = (ax - vw / 2 - this._targetPanX) / curScale;
        const relY = (ay - vh / 2 - this._targetPanY) / curScale;
        const nextPanX = ax - vw / 2 - relX * nextScale;
        const nextPanY = ay - vh / 2 - relY * nextScale;
        const clamped = this._clampPan(nextPanX, nextPanY, nextScale);

        this._fitMode = 'free';
        this._velX = 0;
        this._velY = 0;
        this._targetScale = nextScale;
        this._targetPanX = clamped.x;
        this._targetPanY = clamped.y;

        if (animate) {
            this._ensureTick();
        } else {
            this._scale = nextScale;
            this._panX = clamped.x;
            this._panY = clamped.y;
            this.queue_draw();
        }
        if (this.onViewChanged) this.onViewChanged();
    }

    zoomBy(mult, anchorX = null, anchorY = null) {
        const base = this._fitMode !== 'free' ? this._computeFitScale(this._fitMode) : this._targetScale;
        const next = base * mult;
        const fit = this._computeFitScale('fit');
        if (mult < 1 && next <= fit * 0.92 && fit < 1.0) {
            this.setFit(true);
            return;
        }
        this.setZoom(next, anchorX, anchorY, true);
    }

    panBy(dx, dy, animate = false) {
        const clamped = this._clampPan(this._targetPanX + dx, this._targetPanY + dy, this._targetScale);
        this._targetPanX = clamped.x;
        this._targetPanY = clamped.y;
        if (animate) {
            this._ensureTick();
        } else {
            this._panX = clamped.x;
            this._panY = clamped.y;
            this.queue_draw();
        }
        if (this.onViewChanged) this.onViewChanged();
    }

    rotate(deltaDeg) {
        this._rotation = ((this._rotation + deltaDeg) % 360 + 360) % 360;
        if (this._fitMode !== 'free') {
            this.setFit(true);
        }
        this._recomputeCrop('max');
        this.queue_draw();
        if (this.onViewChanged) this.onViewChanged();
        if (this.onCropChanged) this.onCropChanged();
    }

    toggleFlipH() {
        this._flipH = !this._flipH;
        this.queue_draw();
        if (this.onViewChanged) this.onViewChanged();
    }

    toggleFlipV() {
        this._flipV = !this._flipV;
        this.queue_draw();
        if (this.onViewChanged) this.onViewChanged();
    }

    resetTransforms() {
        this._rotation = 0;
        this._flipH = false;
        this._flipV = false;
        this.setFit(true);
        this._recomputeCrop('max');
        if (this.onViewChanged) this.onViewChanged();
        if (this.onCropChanged) this.onCropChanged();
    }

    setCheckerboard(enabled) {
        this._checkerboard = Boolean(enabled);
        this.queue_draw();
    }

    setSpacePan(active) {
        this._spacePan = Boolean(active);
        this._updateCursor(this._mouseX, this._mouseY);
    }

    setCropEnabled(enabled) {
        this._cropEnabled = Boolean(enabled);
        if (this._cropEnabled) {
            this._recomputeCrop('max');
            this.setFit(true);
        }
        this._updateCursor(this._mouseX, this._mouseY);
        this.queue_draw();
        if (this.onViewChanged) this.onViewChanged();
        if (this.onCropChanged) this.onCropChanged();
    }

    setCropAspect(aspect, targetW, targetH, preset = 'max') {
        this._cropAspect = Math.max(0.1, Number(aspect) || (16 / 9));
        this._targetW = Math.max(1, Math.round(targetW || 1920));
        this._targetH = Math.max(1, Math.round(targetH || 1080));
        this._recomputeCrop(preset);
        this.queue_draw();
        if (this.onCropChanged) this.onCropChanged();
    }

    setCropPreset(preset) {
        this._recomputeCrop(preset);
        this.queue_draw();
        if (this.onCropChanged) this.onCropChanged();
    }

    setCropGrid(mode) {
        this._cropGrid = mode || 'thirds';
        this.queue_draw();
    }

    setShowDesktopOverlay(enabled) {
        this._showDesktopOverlay = Boolean(enabled);
        this.queue_draw();
    }

    nudgeCrop(dxPx, dyPx) {
        if (!this._cropEnabled) return;
        const ew = Math.max(1, this.effectiveWidth);
        const eh = Math.max(1, this.effectiveHeight);
        const res = moveCropRect(this._cropRect, dxPx / ew, dyPx / eh, 0.0);
        this._cropRect = res.rect;
        this._snapX = null;
        this._snapY = null;
        this.queue_draw();
        if (this.onCropChanged) this.onCropChanged();
    }

    _recomputeCrop(preset = 'max') {
        const ew = this.effectiveWidth;
        const eh = this.effectiveHeight;
        if (ew <= 0 || eh <= 0) {
            this._cropRect = {x: 0, y: 0, w: 1, h: 1};
            return;
        }
        this._cropRect = computeAspectCropRect(ew, eh, this._cropAspect, preset, this._targetW, this._targetH);
    }

    _hitTestHandle(x, y) {
        if (!this._cropEnabled)
            return null;
        return hitTestCropHandle(this._cropScreenRect(), x, y);
    }

    _updateCursor(x, y) {
        if (this._spacePan || this._dragMode === 'pan') {
            this.set_cursor_from_name(this._dragMode === 'pan' ? 'grabbing' : 'grab');
            return;
        }
        if (this._cropEnabled) {
            const hit = this._dragMode === 'crop-resize' ? this._dragHandle
                : this._dragMode === 'crop-move' ? 'body'
                    : this._hitTestHandle(x, y);
            this._hoverHandle = hit;
            this.set_cursor_from_name(CROP_CURSOR_MAP[hit] || 'default');
            return;
        }
        const mm = this._minimapRect();
        if (mm && x >= mm.x && x <= mm.x + mm.w && y >= mm.y && y <= mm.y + mm.h) {
            this.set_cursor_from_name('pointer');
            return;
        }
        const fit = this._computeFitScale('fit');
        if (this._scale > fit * 1.03)
            this.set_cursor_from_name('grab');
        else
            this.set_cursor_from_name(null);
    }

    _emitPointerPixel(x, y) {
        if (!this.onPointerPixel) return;
        const ew = this.effectiveWidth;
        const eh = this.effectiveHeight;
        if (ew <= 0 || eh <= 0) {
            this.onPointerPixel(null);
            return;
        }
        const r = this._imageScreenRect();
        if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) {
            this.onPointerPixel(null);
            return;
        }
        const px = Math.floor(((x - r.x) / Math.max(1, r.w)) * ew);
        const py = Math.floor(((y - r.y) / Math.max(1, r.h)) * eh);
        this.onPointerPixel({
            x: clamp(px, 0, ew - 1),
            y: clamp(py, 0, eh - 1),
        });
    }

    _panToMinimapPoint(x, y) {
        const mm = this._minimapRect();
        if (!mm) return;
        const nx = clamp((x - mm.x) / mm.w, 0, 1) - 0.5;
        const ny = clamp((y - mm.y) / mm.h, 0, 1) - 0.5;
        const {w: iw, h: ih} = this._activeSize();
        const rawPanX = -nx * iw * this._targetScale;
        const rawPanY = -ny * ih * this._targetScale;
        const clamped = this._clampPan(rawPanX, rawPanY, this._targetScale);
        this._fitMode = 'free';
        this._panX = clamped.x;
        this._panY = clamped.y;
        this._targetPanX = clamped.x;
        this._targetPanY = clamped.y;
        this.queue_draw();
        if (this.onViewChanged) this.onViewChanged();
    }

    _setupControllers() {
        const motion = new Gtk.EventControllerMotion();
        motion.connect('motion', (_c, x, y) => {
            this._mouseX = x;
            this._mouseY = y;
            this._updateCursor(x, y);
            this._emitPointerPixel(x, y);
            if (this._cropEnabled) this.queue_draw();
        });
        motion.connect('leave', () => {
            this._hoverHandle = null;
            if (this.onPointerPixel) this.onPointerPixel(null);
            if (this._cropEnabled) this.queue_draw();
        });
        this.add_controller(motion);

        const wheel = new Gtk.EventControllerScroll({flags: Gtk.EventControllerScrollFlags.VERTICAL});
        wheel.connect('scroll', (_c, _dx, dy) => {
            if (this._activeSize().w <= 0) return false;
            const factor = dy < 0 ? 1.16 : 1 / 1.16;
            this.zoomBy(factor, this._mouseX, this._mouseY);
            return true;
        });
        this.add_controller(wheel);

        const drag = new Gtk.GestureDrag({button: 1});
        drag.connect('drag-begin', (_g, sx, sy) => {
            this._velX = 0;
            this._velY = 0;
            this._lastDragX = 0;
            this._lastDragY = 0;
            this._lastDragTime = GLib.get_monotonic_time();

            const mm = this._minimapRect();
            if (mm && sx >= mm.x && sx <= mm.x + mm.w && sy >= mm.y && sy <= mm.y + mm.h) {
                this._dragMode = 'minimap';
                this._panToMinimapPoint(sx, sy);
                return;
            }
            if (this._spacePan) {
                this._dragMode = 'pan';
                this._dragStartPanX = this._panX;
                this._dragStartPanY = this._panY;
                this._updateCursor(sx, sy);
                return;
            }
            if (this._cropEnabled) {
                const hit = this._hitTestHandle(sx, sy);
                if (hit === 'body') {
                    this._dragMode = 'crop-move';
                    this._dragStartCrop = {...this._cropRect};
                    this._updateCursor(sx, sy);
                    this.queue_draw();
                    return;
                }
                if (hit) {
                    this._dragMode = 'crop-resize';
                    this._dragHandle = hit;
                    this._dragStartCrop = {...this._cropRect};
                    this._updateCursor(sx, sy);
                    this.queue_draw();
                    return;
                }
            }
            const fit = this._computeFitScale('fit');
            if (this._scale > fit * 1.03 || this._fitMode === 'free') {
                this._dragMode = 'pan';
                this._dragStartPanX = this._panX;
                this._dragStartPanY = this._panY;
                this._updateCursor(sx, sy);
            }
        });
        drag.connect('drag-update', (_g, ox, oy) => {
            if (!this._dragMode) return;
            const now = GLib.get_monotonic_time();
            const dt = Math.max(0.004, (now - this._lastDragTime) / 1e6);
            if (this._dragMode === 'minimap') {
                const [, sx, sy] = drag.get_start_point();
                this._panToMinimapPoint(sx + ox, sy + oy);
            } else if (this._dragMode === 'pan') {
                const clamped = this._clampPan(this._dragStartPanX + ox, this._dragStartPanY + oy, this._targetScale);
                this._fitMode = 'free';
                this._panX = clamped.x;
                this._panY = clamped.y;
                this._targetPanX = clamped.x;
                this._targetPanY = clamped.y;
                this._velX = clamp((ox - this._lastDragX) / dt, -2400, 2400);
                this._velY = clamp((oy - this._lastDragY) / dt, -2400, 2400);
                this.queue_draw();
                if (this.onViewChanged) this.onViewChanged();
            } else if (this._dragMode === 'crop-move' && this._dragStartCrop) {
                const imgR = this._imageScreenRect();
                const dxN = ox / Math.max(1, imgR.w);
                const dyN = oy / Math.max(1, imgR.h);
                const res = moveCropRect(this._dragStartCrop, dxN, dyN);
                this._cropRect = res.rect;
                this._snapX = res.snapX;
                this._snapY = res.snapY;
                this.queue_draw();
                if (this.onCropChanged) this.onCropChanged();
            } else if (this._dragMode === 'crop-resize' && this._dragStartCrop) {
                const imgR = this._imageScreenRect();
                const dxN = ox / Math.max(1, imgR.w);
                const dyN = oy / Math.max(1, imgR.h);
                this._cropRect = resizeCropRect(
                    this._dragStartCrop,
                    this._dragHandle,
                    dxN,
                    dyN,
                    this.effectiveWidth,
                    this.effectiveHeight,
                    this._cropAspect
                );
                this.queue_draw();
                if (this.onCropChanged) this.onCropChanged();
            }
            this._lastDragX = ox;
            this._lastDragY = oy;
            this._lastDragTime = now;
        });
        drag.connect('drag-end', () => {
            const wasPan = this._dragMode === 'pan';
            this._dragMode = null;
            this._dragHandle = null;
            this._snapX = null;
            this._snapY = null;
            this._updateCursor(this._mouseX, this._mouseY);
            if (wasPan && (Math.abs(this._velX) > 40 || Math.abs(this._velY) > 40))
                this._ensureTick();
            this.queue_draw();
        });
        this.add_controller(drag);

        const midDrag = new Gtk.GestureDrag({button: 2});
        midDrag.connect('drag-begin', () => {
            this._dragStartPanX = this._panX;
            this._dragStartPanY = this._panY;
            this.set_cursor_from_name('grabbing');
        });
        midDrag.connect('drag-update', (_g, ox, oy) => {
            const clamped = this._clampPan(this._dragStartPanX + ox, this._dragStartPanY + oy, this._targetScale);
            this._fitMode = 'free';
            this._panX = clamped.x;
            this._panY = clamped.y;
            this._targetPanX = clamped.x;
            this._targetPanY = clamped.y;
            this.queue_draw();
            if (this.onViewChanged) this.onViewChanged();
        });
        midDrag.connect('drag-end', () => this._updateCursor(this._mouseX, this._mouseY));
        this.add_controller(midDrag);

        const dbl = new Gtk.GestureClick({button: 1});
        dbl.connect('pressed', (_g, nPress, x, y) => {
            if (nPress !== 2 || this._activeSize().w <= 0) return;
            if (this._cropEnabled) {
                this.setCropPreset('max');
                return;
            }
            if (this._fitMode !== 'free' || Math.abs(this._targetScale - 1.0) > 0.04)
                this.setZoom(1.0, x, y, true);
            else
                this.setFit(true);
        });
        this.add_controller(dbl);

        const right = new Gtk.GestureClick({button: 3});
        right.connect('pressed', (_g, _n, x, y) => {
            if (this.onRightClick) this.onRightClick(x, y);
        });
        this.add_controller(right);

        const pinch = new Gtk.GestureZoom();
        pinch.connect('begin', () => { this._pinchBase = this._targetScale; });
        pinch.connect('scale-changed', (_g, s) => {
            this.setZoom(this._pinchBase * s, this._mouseX, this._mouseY, false);
        });
        this.add_controller(pinch);
    }

    vfunc_size_allocate(width, height, baseline) {
        super.vfunc_size_allocate(width, height, baseline);
        if (this._fitMode !== 'free') {
            const fs = this._computeFitScale(this._fitMode);
            this._scale = fs;
            this._targetScale = fs;
            this._panX = 0;
            this._panY = 0;
            this._targetPanX = 0;
            this._targetPanY = 0;
        }
    }

    vfunc_snapshot(snapshot) {
        const vw = Math.max(1, this.get_width());
        const vh = Math.max(1, this.get_height());

        snapshot.push_clip(makeRect(0, 0, vw, vh));

        const bgColor = new Gdk.RGBA({red: 0.04, green: 0.05, blue: 0.07, alpha: this._cropEnabled ? 0.38 : 0.20});
        snapshot.append_color(bgColor, makeRect(0, 0, vw, vh));

        const tex = this._activeTexture();
        const imgR = this._imageScreenRect();

        if (tex && imgR.w > 0 && imgR.h > 0) {
            if (this._checkerboard)
                drawCheckerboard(snapshot, imgR);

            appendOrientedTexture(this, snapshot, tex, imgR);

            if (this._prevTexture && this._fadeAlpha > 0.01) {
                snapshot.push_opacity(this._fadeAlpha);
                appendOrientedTexture(this, snapshot, this._prevTexture, imgR);
                snapshot.pop();
            }

            drawCanvasOverlay(this, snapshot, vw, vh, imgR);

            const mm = this._minimapRect();
            if (mm)
                drawCanvasMinimap(snapshot, tex, vw, vh, imgR, mm);
        }

        snapshot.pop();
    }
});
