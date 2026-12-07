import Cairo from 'cairo';
import Gsk from 'gi://Gsk';
import {clamp, makePoint, makeRect} from './canvasMath.js';

export function drawRoundedRectPath(cr, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    cr.newSubPath();
    cr.arc(x + w - rad, y + rad, rad, -Math.PI / 2, 0);
    cr.arc(x + w - rad, y + h - rad, rad, 0, Math.PI / 2);
    cr.arc(x + rad, y + h - rad, rad, Math.PI / 2, Math.PI);
    cr.arc(x + rad, y + rad, rad, Math.PI, (3 * Math.PI) / 2);
    cr.closePath();
}

export function drawCanvasOverlay(canvas, snapshot, vw, vh, imgR) {
    const cr = snapshot.append_cairo(makeRect(0, 0, vw, vh));

    // Pixel grid at >= 6x zoom when viewing
    if (!canvas._cropEnabled && canvas._scale >= 6.0 && imgR.w > 0 && imgR.h > 0) {
        const ew = canvas.effectiveWidth;
        const eh = canvas.effectiveHeight;
        if (ew > 0 && eh > 0) {
            cr.save();
            cr.setSourceRGBA(1, 1, 1, 0.14);
            cr.setLineWidth(1);
            const startPx = Math.max(0, Math.floor(-imgR.x / canvas._scale));
            const endPx = Math.min(ew, Math.ceil((vw - imgR.x) / canvas._scale));
            for (let px = startPx; px <= endPx; px++) {
                const sx = Math.round(imgR.x + px * canvas._scale) + 0.5;
                cr.moveTo(sx, Math.max(0, imgR.y));
                cr.lineTo(sx, Math.min(vh, imgR.y + imgR.h));
            }
            const startPy = Math.max(0, Math.floor(-imgR.y / canvas._scale));
            const endPy = Math.min(eh, Math.ceil((vh - imgR.y) / canvas._scale));
            for (let py = startPy; py <= endPy; py++) {
                const sy = Math.round(imgR.y + py * canvas._scale) + 0.5;
                cr.moveTo(Math.max(0, imgR.x), sy);
                cr.lineTo(Math.min(vw, imgR.x + imgR.w), sy);
            }
            cr.stroke();
            cr.restore();
        }
    }

    // Crop overlay
    if (canvas._cropEnabled && imgR.w > 0 && imgR.h > 0) {
        const crR = canvas._cropScreenRect();
        const isDragging = canvas._dragMode === 'crop-move' || canvas._dragMode === 'crop-resize';

        // Dark studio scrim outside crop rect (even-odd fill)
        cr.save();
        cr.setFillRule(Cairo.FillRule.EVEN_ODD);
        cr.rectangle(0, 0, vw, vh);
        cr.rectangle(crR.x, crR.y, crR.w, crR.h);
        cr.setSourceRGBA(0.03, 0.04, 0.06, isDragging ? 0.78 : 0.66);
        cr.fill();
        cr.restore();

        // Composition grid inside crop rect
        if (canvas._cropGrid !== 'none') {
            cr.save();
            cr.setLineWidth(1);
            cr.setSourceRGBA(1, 1, 1, isDragging ? 0.34 : 0.22);
            if (canvas._cropGrid === 'thirds' || canvas._cropGrid === 'golden') {
                const t1 = canvas._cropGrid === 'golden' ? 0.381966 : (1 / 3);
                const t2 = 1.0 - t1;
                for (const t of [t1, t2]) {
                    const gx = Math.round(crR.x + crR.w * t) + 0.5;
                    const gy = Math.round(crR.y + crR.h * t) + 0.5;
                    cr.moveTo(gx, crR.y);
                    cr.lineTo(gx, crR.y + crR.h);
                    cr.moveTo(crR.x, gy);
                    cr.lineTo(crR.x + crR.w, gy);
                }
                cr.stroke();
            } else if (canvas._cropGrid === 'center') {
                const mx = Math.round(crR.x + crR.w / 2) + 0.5;
                const my = Math.round(crR.y + crR.h / 2) + 0.5;
                cr.moveTo(mx, crR.y);
                cr.lineTo(mx, crR.y + crR.h);
                cr.moveTo(crR.x, my);
                cr.lineTo(crR.x + crR.w, my);
                const padX = crR.w * 0.05;
                const padY = crR.h * 0.05;
                cr.rectangle(crR.x + padX, crR.y + padY, crR.w - padX * 2, crR.h - padY * 2);
                cr.stroke();
            } else if (canvas._cropGrid === 'diagonal') {
                cr.moveTo(crR.x, crR.y);
                cr.lineTo(crR.x + crR.w, crR.y + crR.h);
                cr.moveTo(crR.x + crR.w, crR.y);
                cr.lineTo(crR.x, crR.y + crR.h);
                cr.stroke();
            }
            cr.restore();
        }

        // Live GNOME Shell Top-Bar Safe-Zone Preview
        if (canvas._showDesktopOverlay && crR.w > 80 && crR.h > 80) {
            const barH = clamp(crR.h * (32 / Math.max(720, canvas._targetH)), 14, 34);
            cr.save();
            cr.setSourceRGBA(0.06, 0.07, 0.10, 0.44);
            cr.rectangle(crR.x, crR.y, crR.w, barH);
            cr.fill();

            const pillH = Math.max(7, barH * 0.52);
            const pillY = crR.y + (barH - pillH) / 2;
            cr.setSourceRGBA(1, 1, 1, 0.24);
            // Left workspace pill
            drawRoundedRectPath(cr, crR.x + 8, pillY, Math.min(36, crR.w * 0.12), pillH, pillH / 2);
            cr.fill();
            // Center clock pill
            const clkW = Math.min(48, crR.w * 0.16);
            drawRoundedRectPath(cr, crR.x + (crR.w - clkW) / 2, pillY, clkW, pillH, pillH / 2);
            cr.fill();
            // Right tray pill
            const trayW = Math.min(42, crR.w * 0.14);
            drawRoundedRectPath(cr, crR.x + crR.w - trayW - 8, pillY, trayW, pillH, pillH / 2);
            cr.fill();
            cr.restore();
        }

        // Magnetic snap guide lines
        if (canvas._snapX !== null || canvas._snapY !== null) {
            cr.save();
            cr.setSourceRGBA(0.38, 0.78, 1.0, 0.92);
            cr.setLineWidth(1.5);
            if (canvas._snapX !== null) {
                const sx = Math.round(imgR.x + canvas._snapX * imgR.w) + 0.5;
                cr.moveTo(sx, imgR.y);
                cr.lineTo(sx, imgR.y + imgR.h);
            }
            if (canvas._snapY !== null) {
                const sy = Math.round(imgR.y + canvas._snapY * imgR.h) + 0.5;
                cr.moveTo(imgR.x, sy);
                cr.lineTo(imgR.x + imgR.w, sy);
            }
            cr.stroke();
            cr.restore();
        }

        // Crisp outer shadow hairline + inner white frame
        cr.save();
        cr.setSourceRGBA(0, 0, 0, 0.55);
        cr.setLineWidth(3);
        cr.rectangle(crR.x, crR.y, crR.w, crR.h);
        cr.stroke();

        cr.setSourceRGBA(1, 1, 1, 0.95);
        cr.setLineWidth(1.5);
        cr.rectangle(crR.x, crR.y, crR.w, crR.h);
        cr.stroke();
        cr.restore();

        // 4 L-bracket corner handles + 4 mid-edge pill handles
        const arm = Math.min(18, crR.w * 0.25, crR.h * 0.25);
        const activeH = canvas._dragHandle || canvas._hoverHandle;
        const drawCorner = (id, cx, cy, sx, sy) => {
            cr.save();
            if (activeH === id) cr.setSourceRGBA(0.38, 0.78, 1.0, 1.0);
            else cr.setSourceRGBA(1, 1, 1, 0.98);
            cr.setLineWidth(3.5);
            cr.setLineCap(Cairo.LineCap.ROUND);
            cr.moveTo(cx + sx * arm, cy);
            cr.lineTo(cx, cy);
            cr.lineTo(cx, cy + sy * arm);
            cr.stroke();
            cr.restore();
        };
        drawCorner('nw', crR.x, crR.y, 1, 1);
        drawCorner('ne', crR.x + crR.w, crR.y, -1, 1);
        drawCorner('sw', crR.x, crR.y + crR.h, 1, -1);
        drawCorner('se', crR.x + crR.w, crR.y + crR.h, -1, -1);

        const drawEdgePill = (id, px, py, horiz) => {
            cr.save();
            if (activeH === id) cr.setSourceRGBA(0.38, 0.78, 1.0, 1.0);
            else cr.setSourceRGBA(1, 1, 1, 0.92);
            const pw = horiz ? Math.min(20, crR.w * 0.2) : 4;
            const ph = horiz ? 4 : Math.min(20, crR.h * 0.2);
            drawRoundedRectPath(cr, px - pw / 2, py - ph / 2, pw, ph, 2);
            cr.fill();
            cr.restore();
        };
        drawEdgePill('n', crR.x + crR.w / 2, crR.y, true);
        drawEdgePill('s', crR.x + crR.w / 2, crR.y + crR.h, true);
        drawEdgePill('w', crR.x, crR.y + crR.h / 2, false);
        drawEdgePill('e', crR.x + crR.w, crR.y + crR.h / 2, false);

        // Floating crop resolution pill badge
        const pxRect = canvas.cropRectPx;
        const badgeText = `${pxRect.width} × ${pxRect.height} px`;
        cr.save();
        cr.setFontSize(11.5);
        const ext = cr.textExtents(badgeText);
        const bw = ext.width + 16;
        const bh = 22;
        const bx = clamp(crR.x + (crR.w - bw) / 2, 8, Math.max(8, vw - bw - 8));
        const by = crR.y > 36 ? crR.y - bh - 8 : crR.y + 8;
        cr.setSourceRGBA(0.08, 0.10, 0.14, 0.84);
        drawRoundedRectPath(cr, bx, by, bw, bh, 11);
        cr.fill();
        cr.setSourceRGBA(1, 1, 1, 0.95);
        cr.moveTo(bx + 8, by + 15);
        cr.showText(badgeText);
        cr.restore();
    }
}

export function drawCanvasMinimap(snapshot, tex, vw, vh, imgR, mm) {
    const crMm = snapshot.append_cairo(makeRect(mm.x - 4, mm.y - 4, mm.w + 8, mm.h + 8));
    crMm.setSourceRGBA(0.06, 0.07, 0.10, 0.78);
    drawRoundedRectPath(crMm, mm.x - 4, mm.y - 4, mm.w + 8, mm.h + 8, 9);
    crMm.fill();
    snapshot.append_scaled_texture(tex, Gsk.ScalingFilter.LINEAR, makeRect(mm.x, mm.y, mm.w, mm.h));
    const vx = clamp((-imgR.x) / Math.max(1, imgR.w), 0, 1);
    const vy = clamp((-imgR.y) / Math.max(1, imgR.h), 0, 1);
    const vwFrac = clamp(vw / Math.max(1, imgR.w), 0.04, 1);
    const vhFrac = clamp(vh / Math.max(1, imgR.h), 0.04, 1);
    const rx = mm.x + vx * mm.w;
    const ry = mm.y + vy * mm.h;
    const rw = Math.min(mm.w - vx * mm.w, vwFrac * mm.w);
    const rh = Math.min(mm.h - vy * mm.h, vhFrac * mm.h);
    const crBox = snapshot.append_cairo(makeRect(mm.x - 4, mm.y - 4, mm.w + 8, mm.h + 8));
    crBox.setSourceRGBA(0.38, 0.78, 1.0, 0.95);
    crBox.setLineWidth(1.8);
    crBox.rectangle(rx, ry, Math.max(6, rw), Math.max(6, rh));
    crBox.stroke();
}

export function drawCheckerboard(snapshot, imgR) {
    const crCk = snapshot.append_cairo(makeRect(imgR.x, imgR.y, imgR.w, imgR.h));
    const cell = 12;
    for (let y = imgR.y; y < imgR.y + imgR.h; y += cell) {
        for (let x = imgR.x; x < imgR.x + imgR.w; x += cell) {
            const even = ((Math.floor((x - imgR.x) / cell) + Math.floor((y - imgR.y) / cell)) % 2) === 0;
            crCk.setSourceRGBA(even ? 0.22 : 0.16, even ? 0.22 : 0.16, even ? 0.24 : 0.18, 0.85);
            crCk.rectangle(x, y, Math.min(cell, imgR.x + imgR.w - x), Math.min(cell, imgR.y + imgR.h - y));
            crCk.fill();
        }
    }
}

export function appendOrientedTexture(canvas, snapshot, tex, imgR) {
    const iw = Math.max(1, tex.get_intrinsic_width());
    const ih = Math.max(1, tex.get_intrinsic_height());
    const unrotW = (canvas._rotation === 90 || canvas._rotation === 270) ? imgR.h : imgR.w;
    const unrotH = (canvas._rotation === 90 || canvas._rotation === 270) ? imgR.w : imgR.h;
    const cx = imgR.x + imgR.w / 2;
    const cy = imgR.y + imgR.h / 2;
    const filter = (canvas._scale >= 3.0) ? Gsk.ScalingFilter.NEAREST : Gsk.ScalingFilter.TRILINEAR;
    if (canvas._rotation !== 0 || canvas._flipH || canvas._flipV) {
        let xform = new Gsk.Transform();
        xform = xform.translate(makePoint(cx, cy));
        if (canvas._rotation !== 0)
            xform = xform.rotate(canvas._rotation);
        if (canvas._flipH || canvas._flipV)
            xform = xform.scale(canvas._flipH ? -1 : 1, canvas._flipV ? -1 : 1);
        xform = xform.translate(makePoint(-cx, -cy));
        snapshot.save();
        snapshot.transform(xform);
        snapshot.append_scaled_texture(tex, filter, makeRect(cx - unrotW / 2, cy - unrotH / 2, unrotW, unrotH));
        snapshot.restore();
    } else {
        snapshot.append_scaled_texture(tex, filter, makeRect(imgR.x, imgR.y, imgR.w, imgR.h));
    }
    return {iw, ih};
}
