import Graphene from 'gi://Graphene';

export function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

export function makeRect(x, y, w, h) {
    return new Graphene.Rect().init(x, y, Math.max(0, w), Math.max(0, h));
}

export function makePoint(x, y) {
    return new Graphene.Point({x, y});
}

/**
 * Compute normalized [x, y, w, h] crop rectangle in [0..1] for an image of
 * size (imgW, imgH) locked to targetAspect = outW / outH.
 */
export function computeAspectCropRect(imgW, imgH, targetAspect, preset = 'max', targetW = 1920, targetH = 1080) {
    const iw = Math.max(1, Number(imgW) || 1);
    const ih = Math.max(1, Number(imgH) || 1);
    const aspect = Math.max(0.1, Number(targetAspect) || (iw / ih));
    const imgAspect = iw / ih;

    let maxW, maxH;
    if (imgAspect >= aspect) {
        maxH = 1.0;
        maxW = clamp((ih * aspect) / iw, 0.01, 1.0);
    } else {
        maxW = 1.0;
        maxH = clamp((iw / aspect) / ih, 0.01, 1.0);
    }

    if (preset === 'pixel1to1' && targetW > 0 && targetH > 0) {
        const w1 = targetW / iw;
        const h1 = targetH / ih;
        if (w1 <= 1.0 && h1 <= 1.0) {
            const cw = clamp(w1, 0.02, 1.0);
            const ch = clamp(h1, 0.02, 1.0);
            return {
                x: (1.0 - cw) / 2,
                y: (1.0 - ch) / 2,
                w: cw,
                h: ch,
            };
        }
    }

    if (preset === 'top') {
        const x = (1.0 - maxW) / 2;
        const maxY = Math.max(0, 1.0 - maxH);
        const y = clamp(maxY * 0.22, 0, maxY);
        return {x, y, w: maxW, h: maxH};
    }

    return {
        x: (1.0 - maxW) / 2,
        y: (1.0 - maxH) / 2,
        w: maxW,
        h: maxH,
    };
}

/**
 * Clamp a normalized crop rect inside [0..1] while strictly preserving targetAspect
 * and enforcing a minimum pixel size.
 */
export function clampCropRect(rect, imgW, imgH, targetAspect) {
    const iw = Math.max(1, Number(imgW) || 1);
    const ih = Math.max(1, Number(imgH) || 1);
    const aspect = Math.max(0.1, Number(targetAspect) || (iw / ih));

    const minPx = Math.min(64, iw, ih);
    const minW = Math.max(minPx / iw, (minPx * aspect) / iw);
    const minH = Math.max(minPx / ih, (minPx / aspect) / ih);
    const maxBounds = computeAspectCropRect(iw, ih, aspect, 'max');

    let w = clamp(Number(rect?.w) || maxBounds.w, Math.min(minW, maxBounds.w), maxBounds.w);
    let h = clamp((w * iw) / (aspect * ih), Math.min(minH, maxBounds.h), maxBounds.h);
    w = clamp((h * ih * aspect) / iw, Math.min(minW, maxBounds.w), maxBounds.w);
    h = (w * iw) / (aspect * ih);

    if (w > 1.0) {
        w = 1.0;
        h = (iw / aspect) / ih;
    }
    if (h > 1.0) {
        h = 1.0;
        w = (ih * aspect) / iw;
    }

    const x = clamp(Number(rect?.x) || 0, 0, Math.max(0, 1.0 - w));
    const y = clamp(Number(rect?.y) || 0, 0, Math.max(0, 1.0 - h));
    return {x, y, w, h};
}

/**
 * Move crop rect by (dxNorm, dyNorm) with magnetic center/edge snapping.
 */
export function moveCropRect(rect, dxNorm, dyNorm, snapThresholdNorm = 0.012) {
    const w = clamp(rect.w, 0.005, 1.0);
    const h = clamp(rect.h, 0.005, 1.0);
    let x = clamp(rect.x + dxNorm, 0, Math.max(0, 1.0 - w));
    let y = clamp(rect.y + dyNorm, 0, Math.max(0, 1.0 - h));
    let snapX = null;
    let snapY = null;

    const cx = x + w / 2;
    const cy = y + h / 2;
    if (Math.abs(cx - 0.5) <= snapThresholdNorm) {
        x = 0.5 - w / 2;
        snapX = 0.5;
    } else if (x <= snapThresholdNorm * 0.6) {
        x = 0;
        snapX = 0;
    } else if (1.0 - (x + w) <= snapThresholdNorm * 0.6) {
        x = 1.0 - w;
        snapX = 1.0;
    }

    if (Math.abs(cy - 0.5) <= snapThresholdNorm) {
        y = 0.5 - h / 2;
        snapY = 0.5;
    } else if (y <= snapThresholdNorm * 0.6) {
        y = 0;
        snapY = 0;
    } else if (1.0 - (y + h) <= snapThresholdNorm * 0.6) {
        y = 1.0 - h;
        snapY = 1.0;
    }

    return {
        rect: {x: clamp(x, 0, 1 - w), y: clamp(y, 0, 1 - h), w, h},
        snapX,
        snapY,
    };
}

/**
 * Resize crop rect from any of the 8 handles ('nw','ne','sw','se','n','s','e','w')
 * keeping the opposite anchor fixed and locking targetAspect.
 */
export function resizeCropRect(startRect, handle, dxNorm, dyNorm, imgW, imgH, targetAspect) {
    const iw = Math.max(1, Number(imgW) || 1);
    const ih = Math.max(1, Number(imgH) || 1);
    const aspect = Math.max(0.1, Number(targetAspect) || (iw / ih));

    const minPx = Math.min(64, iw, ih);
    const minW = Math.min(1.0, Math.max(minPx / iw, (minPx * aspect) / iw));

    const r = startRect;
    const right = r.x + r.w;
    const bottom = r.y + r.h;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;

    let anchorX = cx;
    let anchorY = cy;
    let dirX = 0;
    let dirY = 0;

    if (handle.includes('w')) { anchorX = right; dirX = -1; }
    else if (handle.includes('e')) { anchorX = r.x; dirX = 1; }
    if (handle.includes('n')) { anchorY = bottom; dirY = -1; }
    else if (handle.includes('s')) { anchorY = r.y; dirY = 1; }

    // Maximum width/height allowed from anchor without leaving [0..1]
    const maxSpanX = dirX < 0 ? anchorX : dirX > 0 ? (1.0 - anchorX) : Math.min(anchorX, 1.0 - anchorX) * 2;
    const maxSpanY = dirY < 0 ? anchorY : dirY > 0 ? (1.0 - anchorY) : Math.min(anchorY, 1.0 - anchorY) * 2;
    const maxWFromY = (maxSpanY * ih * aspect) / iw;
    const maxW = Math.max(minW, Math.min(maxSpanX, maxWFromY));

    let candW = r.w;
    if (handle === 'n' || handle === 's') {
        const candH = clamp(r.h + dirY * dyNorm, minW * iw / (ih * aspect), maxSpanY);
        candW = (candH * ih * aspect) / iw;
    } else if (handle === 'e' || handle === 'w') {
        candW = r.w + dirX * dxNorm;
    } else {
        const wByX = r.w + dirX * dxNorm;
        const hByY = r.h + dirY * dyNorm;
        const wByY = (hByY * ih * aspect) / iw;
        candW = Math.abs(wByX - r.w) >= Math.abs(wByY - r.w) ? wByX : wByY;
    }

    const w = clamp(candW, Math.min(minW, maxW), maxW);
    const h = (w * iw) / (aspect * ih);

    const x = dirX < 0 ? (anchorX - w) : dirX > 0 ? anchorX : (anchorX - w / 2);
    const y = dirY < 0 ? (anchorY - h) : dirY > 0 ? anchorY : (anchorY - h / 2);

    return clampCropRect({x, y, w, h}, iw, ih, aspect);
}

/**
 * Compute crop source pixel dimensions and sharpness telemetry relative to target monitor.
 */
export function cropQualityTelemetry(rect, imgW, imgH, targetW, targetH) {
    const iw = Math.max(1, Math.round(imgW || 1));
    const ih = Math.max(1, Math.round(imgH || 1));
    const tw = Math.max(1, Math.round(targetW || iw));
    const th = Math.max(1, Math.round(targetH || ih));
    const srcW = Math.max(1, Math.round((rect?.w ?? 1) * iw));
    const srcH = Math.max(1, Math.round((rect?.h ?? 1) * ih));
    const scaleRatio = Math.min(srcW / tw, srcH / th);
    let quality = 'upscale';
    if (scaleRatio >= 1.25) quality = 'super';
    else if (scaleRatio >= 0.98) quality = 'exact';
    else if (scaleRatio >= 0.80) quality = 'good';
    return {
        srcW,
        srcH,
        outW: tw,
        outH: th,
        scaleRatio,
        quality,
    };
}


export function computeMinimapRect(vw, vh, iw, ih, cropEnabled, scale, fitScale) {
    if (cropEnabled || iw <= 0 || ih <= 0)
        return null;
    if (scale <= fitScale * 1.15 || vw < 300 || vh < 240)
        return null;
    const maxSide = 140;
    const ratio = iw / ih;
    const mw = ratio >= 1 ? maxSide : Math.max(48, Math.round(maxSide * ratio));
    const mh = ratio >= 1 ? Math.max(48, Math.round(maxSide / ratio)) : maxSide;
    return {x: vw - mw - 14, y: vh - mh - 14, w: mw, h: mh};
}

export const CROP_CURSOR_MAP = {
    nw: 'nwse-resize',
    se: 'nwse-resize',
    ne: 'nesw-resize',
    sw: 'nesw-resize',
    n: 'ns-resize',
    s: 'ns-resize',
    e: 'ew-resize',
    w: 'ew-resize',
    body: 'move',
};

export function hitTestCropHandle(r, x, y) {
    const tol = 14;
    const handles = [
        ['nw', r.x, r.y],
        ['ne', r.x + r.w, r.y],
        ['sw', r.x, r.y + r.h],
        ['se', r.x + r.w, r.y + r.h],
        ['n', r.x + r.w / 2, r.y],
        ['s', r.x + r.w / 2, r.y + r.h],
        ['w', r.x, r.y + r.h / 2],
        ['e', r.x + r.w, r.y + r.h / 2],
    ];
    for (const [id, hx, hy] of handles) {
        if (Math.hypot(x - hx, y - hy) <= tol)
            return id;
    }
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)
        return 'body';
    return null;
}
