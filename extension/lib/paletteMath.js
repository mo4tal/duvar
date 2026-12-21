// IDs are persisted. Keep their order; hue anchors pull toward a family
// rather than rotating warm/cool hues indiscriminately around the wheel.
const characters = [
    // Name, description, hue anchor (or offset), pull, accent saturation,
    // surface saturation, dark/light base lightness, state tint.
    ['Dengeli', 'Görselin ana tonu, ölçülü renk ve net katmanlar.', 0, 0, 48, 5, 10, 93, .12],
    ['Pastel', 'Sütlü yüzeyler, pudra tonlu kartlar ve yumuşak seçimler.', 0, 0, 32, 7, 12, 94, .11],
    ['Canlı', 'Doygun vurgu, renkli kenarlar ve belirgin etkileşimler.', 0, 0, 62, 7, 10, 92, .19],
    ['Toprak', 'Kil ve taş tonları; sıcak, mat yüzeyler.', 32, .52, 40, 8, 12, 90, .14],
    ['Serin', 'Maviye yaklaşan kenarlar ve soğuk, ferah yüzeyler.', 210, .48, 50, 7, 10, 93, .16],
    ['Sıcak', 'Kehribara yaklaşan detaylar ve krem tonlu yüzeyler.', 42, .48, 52, 8, 11, 91, .17],
    ['Analog', 'Komşu ton: yüzeyde görselin rengi, odakta yan tonu.', 30, 0, 55, 6, 11, 92, .13],
    ['Derin', 'Daha koyu taban, tok vurgu ve güçlü katman ayrımı.', 0, 0, 58, 6, 8, 89, .19],
    ['Yumuşak', 'Soluk taş tonları ve daha sakin geçişler.', 9, 0, 20, 3, 11, 93, .08],
    ['Mono', 'Renksiz yüzey ve kontroller; ayrımı ton farkı sağlar.', 0, 0, 0, 0, 9, 91, .11],
];
export const profiles = characters.map(([name, description]) => [name, description]);
export const paletteRevision = 13;
export const PANEL_STYLES = [
    ['capsule', 'Yüzen kapsül', 'Açık ve koyu temada her üst panel öğesini uyumlu cam kapsül içine alır.'],
    ['smart', 'Akıllı kapsül', 'Temiz bölgelerde uyarlanabilir mürekkep, karmaşık bölgelerde otomatik kapsül kullanır.'],
    ['scrim', 'Üst perde', 'Şeffaf üst panelde arka planı dengeleyen yumuşak geçiş perdesi uygular.'],
    ['plain', 'Sade mürekkep', 'Kapsül ve perde olmadan her öğenin rengini arka plana göre ayarlar.'],
];
export const CAPSULE_STRENGTHS = [
    ['subtle', 'Hafif cam', 'Daha geçirgen, duvar kâğıdını öne çıkaran ince cam kapsüller.'],
    ['balanced', 'Dengeli cam', 'Yüksek okunabilirlik ve zarif yarı saydamlık dengesi.'],
    ['crisp', 'Belirgin kapsül', 'Çok hareketli duvar kâğıtlarında en net ayrım ve maksimum kontrast.'],
];
export const validPanelStyle = value => PANEL_STYLES.some(([id]) => id === value);
export const validCapsuleStrength = value => CAPSULE_STRENGTHS.some(([id]) => id === value);
export const normalizePanelOptions = (opts = {}) => ({
    panelStyle: validPanelStyle(opts?.panelStyle) ? opts.panelStyle : 'smart',
    capsuleStrength: validCapsuleStrength(opts?.capsuleStrength) ? opts.capsuleStrength : 'balanced',
    capsuleMerge: Boolean(opts?.capsuleMerge),
});
export const wallpaperPair = (light, dark, fallbackColor = '') => {
    const a = light || dark;
    const b = dark || light;
    if (a && b) return [a, b];
    const solid = typeof fallbackColor === 'string' && /^(#[0-9a-f]{6}|#[0-9a-f]{3}|rgba?\([^)]+\))$/i.test(fallbackColor.trim())
        ? `color:${fallbackColor.trim()}` : '';
    return [a || solid, b || solid];
};

const unit = v => Number.isFinite(v) && v >= 0 && v <= 1;
const validHue = h => h === null || (Number.isFinite(h) && h >= 0 && h < 360);
const validLumaStats = s => Boolean(s && typeof s === 'object' && unit(s.luma) && unit(s.p15) && unit(s.p85));
const validTopBins = bins => Array.isArray(bins) && bins.length >= 3 && bins.length <= 32 &&
    bins.every(b => Array.isArray(b) && b.length === 3 && b.every(unit));
const validTopStats = t => Boolean(validLumaStats(t) &&
    Array.isArray(t.zones) && t.zones.length === 3 && t.zones.every(unit) && unit(t.spread) &&
    (t.bins === undefined || validTopBins(t.bins)));

export const validAnalysisEntry = entry => Boolean(entry && typeof entry === 'object' &&
    validHue(entry.hue) && unit(entry.chroma ?? 0) &&
    validLumaStats(entry.scene) && validTopStats(entry.top));

export const validAnalysis = value => Array.isArray(value) && value.length === 2 &&
    value.every(validAnalysisEntry);

export const validHues = value => Array.isArray(value) && value.length === 2 &&
    value.every(item => validHue(item) || validAnalysisEntry(item));

function extractHue(input) {
    if (validAnalysisEntry(input)) return input.hue;
    return input;
}

function extractOptical(input) {
    if (!validAnalysisEntry(input)) return null;
    return {
        chroma: input.chroma ?? 0,
        scene: {luma: input.scene.luma, p15: input.scene.p15, p85: input.scene.p85},
        top: {
            luma: input.top.luma,
            p15: input.top.p15,
            p85: input.top.p85,
            zones: [...input.top.zones],
            ...(validTopBins(input.top.bins) ? {bins: input.top.bins.map(b => [...b])} : {}),
            spread: input.top.spread,
        },
    };
}

function hsl(h, s, l) {
    const a = s * Math.min(l, 100 - l) / 10000;
    const f = n => {
        const k = (n + ((h % 360 + 360) % 360) / 30) % 12;
        return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
            .toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}

export const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
export const mix = (base, tint, strength) => `#${rgb(base).map((v, i) =>
    Math.round(v + (rgb(tint)[i] - v) * strength).toString(16).padStart(2, '0')).join('')}`;
const srgbToLin = v => {
    const c = Math.max(0, Math.min(1, v));
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const linToSrgb = v => {
    const c = Math.max(0, Math.min(1, v));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * (c ** (1 / 2.4)) - 0.055;
};
const hexFromLin = (lr, lg, lb) => `#${[lr, lg, lb].map(c =>
    Math.round(linToSrgb(c) * 255).toString(16).padStart(2, '0')).join('')}`;
const hexToOklab = hex => {
    const [lr, lg, lb] = rgb(hex).map(v => srgbToLin(v / 255));
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
};
const oklabToLin = (L, a, b) => {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;
    return [
        +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
};
const inGamut = (r, g, b) =>
    r >= -1e-4 && r <= 1.0001 && g >= -1e-4 && g <= 1.0001 && b >= -1e-4 && b <= 1.0001;
// Constant-lightness, constant-hue binary-search gamut mapping prevents hue rotation
// when generating high-chroma OKLCH accents or deeply tinted dark/light surfaces.
function oklchToHex(L, C, hRad) {
    const clampedL = Math.max(0, Math.min(1, L));
    if (C <= 1e-5) {
        const g = Math.round(linToSrgb(clampedL * clampedL * clampedL) * 255)
            .toString(16).padStart(2, '0');
        return `#${g}${g}${g}`;
    }
    const cosH = Math.cos(hRad);
    const sinH = Math.sin(hRad);
    let [r, g, b] = oklabToLin(clampedL, C * cosH, C * sinH);
    if (inGamut(r, g, b))
        return hexFromLin(r, g, b);
    let lo = 0;
    let hi = C;
    for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) * 0.5;
        const [mr, mg, mb] = oklabToLin(clampedL, mid * cosH, mid * sinH);
        if (inGamut(mr, mg, mb)) lo = mid;
        else hi = mid;
    }
    [r, g, b] = oklabToLin(clampedL, lo * cosH, lo * sinH);
    return hexFromLin(r, g, b);
}
const luminance = hex => rgb(hex).reduce((sum, value, i) => {
    return sum + [0.2126, 0.7152, 0.0722][i] * srgbToLin(value / 255);
}, 0);
const contrastLuma = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);

export function contrast(a, b) {
    return contrastLuma(luminance(a), luminance(b));
}

function compositeOverLuma(hex, alpha, bgLuma) {
    const bg = Math.round(linToSrgb(bgLuma) * 255);
    return `#${rgb(hex).map(v => Math.round(v * alpha + bg * (1 - alpha))
        .toString(16).padStart(2, '0')).join('')}`;
}

function solveAlpha(surfaceHex, inkHex, bgLuma, minRatio, minAlpha, maxAlpha) {
    const lo = Math.round(minAlpha * 100);
    const hi = Math.round(maxAlpha * 100);
    for (let step = lo; step <= hi; step += 2) {
        const alpha = step / 100;
        if (contrast(compositeOverLuma(surfaceHex, alpha, bgLuma), inkHex) >= minRatio)
            return alpha;
    }
    return maxAlpha;
}

export const rgba = (hex, opacity) => `rgba(${rgb(hex).join(',')},${Number(opacity.toFixed(2))})`;

function accentFillFor(h, s, i, surface = null) {
    let lightness = i === 1 ? 64 : i === 7 ? 58 : 62;
    let fill = hsl(h, s, lightness);
    while (lightness > 16 && contrast(fill, '#f5f5f5') < 4.55) {
        lightness -= 1;
        fill = hsl(h, s, lightness);
    }
    // Lift dark-mode blue/indigo accent fills slightly when they have text headroom
    // so filled buttons clear WCAG 3:1 UI component contrast over deep dark surfaces.
    if (surface) {
        while (lightness < 72 && contrast(fill, surface) < 3.15) {
            const candidate = hsl(h, s, lightness + 1);
            if (contrast(candidate, '#f5f5f5') < 4.55) break;
            lightness += 1;
            fill = candidate;
        }
    }
    return fill;
}

export function colors(hueOrAnalysis, i, dark) {
    const hue = extractHue(hueOrAnalysis);
    const optical = extractOptical(hueOrAnalysis);
    const [, , target, pull, saturation, chroma, night, day] = characters[i];
    const neutral = hue === null;
    const h = neutral ? 0 : pull ? hue + ((target - hue + 540) % 360 - 180) * pull : hue + target;
    const ground = i === 6 && !neutral ? hue : h;
    const lightChroma = Math.min(26, Math.round(chroma * 2.4));
    const surfaceChroma = neutral ? 0 : (dark ? chroma : lightChroma);
    const surface = hsl(ground, surfaceChroma, dark ? night : day);
    const inverse = dark ? '#191919' : '#f5f5f5';
    let lightness = dark ? (i === 1 ? 75 : i === 7 ? 64 : 68) : (i === 1 ? 40 : i === 7 ? 31 : 36);
    const s = neutral ? 0 : saturation;
    let accent = hsl(h, s, lightness);
    while (lightness > 6 && lightness < 96 &&
        Math.min(contrast(accent, surface), contrast(accent, inverse)) < (dark ? 5.0 : 4.9)) {
        lightness += dark ? 1 : -1;
        accent = hsl(h, s, lightness);
    }
    const accentBg = dark ? accentFillFor(h, s, i, surface) : accent;
    return {
        accent, accentBg, surface,
        text: dark ? '#f5f5f5' : '#191919', profile: i,
        dye: hsl(ground, surfaceChroma, dark ? 44 : 52),
        ...(optical ? {optical} : {}),
    };
}

export const isHex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value);
export const validColors = c => c && ['accent', 'surface', 'text'].every(key => isHex(c[key]));

// State fills lean further into the wallpaper hue without sacrificing label contrast.
function ink(accent, background, foreground, minimum = 4.5) {
    for (let weight = 1; weight > 0; weight -= .05) {
        const color = mix(foreground, accent, weight);
        if (contrast(color, background) >= minimum) return color;
    }
    return foreground;
}

export function layers({surface, text, accent, accentBg, dye, profile, optical}, dark) {
    const strength = characters[Number.isInteger(profile) ? profile : 0]?.[8] ?? .12;
    const tint = isHex(dye) ? dye : surface;
    const chrome = dark ? mix(surface, '#ffffff', .022) : mix('#ffffff', surface, .64);
    const sidebar = dark ? mix(surface, '#ffffff', .038) : mix(surface, tint, .095);
    const view = dark ? mix(surface, '#000000', .16) : mix('#ffffff', tint, .028);
    const popover = dark ? mix(surface, '#ffffff', .036) : mix('#ffffff', surface, .58);
    const card = dark ? mix(surface, '#ffffff', .072) : mix('#ffffff', tint, .014);
    const control = dark ? mix(popover, '#ffffff', .075) : mix(mix(surface, tint, .08), '#000000', .038);
    const hover = mix(control, accent, .07 + strength * .12);
    const pressed = mix(hover, accent, .08);
    const selected = mix(sidebar, accent, .11 + strength * .22);
    const panel = dark ? mix(surface, '#000000', .26) : mix('#ffffff', surface, .70);
    const fill = isHex(accentBg) ? accentBg : accent;
    const accentFg = contrast(fill, '#f5f5f5') >= 4.5 ? '#f5f5f5' : '#191919';
    const detail = (bg, ratio) => ink(mix(tint, accent, .42), bg, text, ratio);
    const stateGround = [hover, pressed, selected].sort((a, b) => contrast(a, text) - contrast(b, text))[0];
    // Protect frosted popups symmetrically: light popups over dark wallpapers
    // paint darker, and dark popups over bright wallpapers paint lighter.
    const scene = validLumaStats(optical?.scene) ? optical.scene : null;
    const worstBg = scene ? (dark ? scene.p85 : scene.p15) : (dark ? 0.35 : 0.08);
    const estAlpha = scene
        ? solveAlpha(popover, text, worstBg, 7.2, dark ? 0.62 : 0.72, 0.88)
        : (dark ? 0.62 : 0.72);
    const glassGround = compositeOverLuma(popover, estAlpha, worstBg);
    const secondaryGround = contrast(glassGround, text) < contrast(stateGround, text) ? glassGround : stateGround;
    return {
        chrome, sidebar, view, card, popover, control, hover, selected, panel, pressed,
        accentBg: fill, accentFg,
        secondary: detail(secondaryGround, 4.65),
        border: mix(mix(surface, tint, .10), text, dark ? .11 : .12),
        frame: mix(mix(surface, tint, .15), text, dark ? .19 : .24),
        controlEdge: mix(mix(control, tint, .10), text, dark ? .12 : .16),
        focus: ink(accent, stateGround, text, 3.3),
    };
}

// Compute wallpaper-aware panel ink, adaptive readability shadows, gradient polarity
// and frosted surface opacities so opposite-brightness wallpapers stay crisp.
export function opticalProfile(tokens, dark) {
    const {text, accent, surface} = tokens;
    const l = layers(tokens, dark);
    const hasOptical = Boolean(validTopStats(tokens.optical?.top) && validLumaStats(tokens.optical?.scene));
    const top = hasOptical
        ? tokens.optical.top
        : (dark
            ? {luma: 0.10, p15: 0.04, p85: 0.20, zones: [0.10, 0.10, 0.10], spread: 0.16}
            : {luma: 0.80, p15: 0.66, p85: 0.90, zones: [0.80, 0.80, 0.80], spread: 0.24});
    const scene = hasOptical
        ? tokens.optical.scene
        : (dark ? {luma: 0.12, p15: 0.04, p85: 0.24} : {luma: 0.78, p15: 0.60, p85: 0.90});

    const LIGHT_INK = '#f5f5f5';
    const DARK_INK = '#191919';
    const lightY = luminance(LIGHT_INK);
    const darkY = luminance(DARK_INK);
    const topSamples = [...top.zones, top.p15, top.p85, top.luma];

    const evalInk = inkY => {
        const zoneMin = Math.min(...top.zones.map(y => contrastLuma(inkY, y)));
        const worst = Math.min(...topSamples.map(y => contrastLuma(inkY, y)));
        const mean = contrastLuma(inkY, top.luma);
        return {zoneMin, worst, mean, score: worst * 0.50 + zoneMin * 0.35 + mean * 0.15};
    };

    const lightEval = evalInk(lightY);
    const darkEval = evalInk(darkY);
    const tieBias = dark ? 0.20 : -0.20;
    const useLightTopInk = hasOptical
        ? (lightEval.score + tieBias >= darkEval.score)
        : dark;

    const topInk = useLightTopInk ? LIGHT_INK : DARK_INK;
    const chosenEval = useLightTopInk ? lightEval : darkEval;
    const topWorstBg = useLightTopInk ? Math.max(top.p85, ...top.zones) : Math.min(top.p15, ...top.zones);

    // Never paint fuzzy text-shadow/icon-shadow halos behind panel labels; per-button
    // spatial ink and selective floating glass pills handle mixed backgrounds cleanly.
    const topTextShadow = 'none';
    const topIconShadow = 'none';

    const topPillTint = useLightTopInk ? mix('#ffffff', accent, .22) : mix('#191919', accent, .24);
    const topPillHover = rgba(topPillTint, useLightTopInk ? .15 : .11);
    const topPillActive = rgba(topPillTint, useLightTopInk ? .24 : .18);
    const topPillActiveHover = rgba(topPillTint, useLightTopInk ? .30 : .23);

    // Gradient panel scrim matches topInk polarity so dark wallpapers never get milky white fog
    // and bright wallpapers never get muddy black bands when dark ink is clearer.
    const gradientBase = useLightTopInk
        ? (dark ? l.panel : mix('#141518', accent, .12))
        : (dark ? mix('#f2f3f6', accent, .08) : l.panel);
    const gradientAlpha = hasOptical
        ? solveAlpha(gradientBase, topInk, topWorstBg, 5.2, 0.48, 0.74)
        : (dark ? 0.48 : 0.52);

    // Dynamic opacities for BMS tinted panels and blurred popups/dialogs/dash.
    const modeWorstTop = dark ? Math.max(top.p85, ...top.zones) : Math.min(top.p15, ...top.zones);
    const modeWorstScene = dark ? scene.p85 : scene.p15;
    // Modal dialogs sit over GNOME's darkened lightbox backdrop (~60% black).
    const modalWorstBg = dark ? modeWorstScene : Math.min(modeWorstScene, 0.08);

    const panelBgAlpha = hasOptical
        ? solveAlpha(l.panel, text, modeWorstTop, dark ? 7.2 : 8.0, dark ? 0.48 : 0.54, 0.84)
        : (dark ? 0.48 : 0.54);
    const contrastedPillAlpha = hasOptical
        ? solveAlpha(l.panel, text, modeWorstTop, dark ? 7.5 : 8.5, dark ? 0.68 : 0.78, 0.92)
        : (dark ? 0.68 : 0.78);

    const popoverAlpha = hasOptical
        ? Math.max(
            solveAlpha(l.popover, text, modeWorstScene, dark ? 8.0 : 10.2, dark ? 0.62 : 0.72, 0.88),
            solveAlpha(l.popover, l.secondary, modeWorstScene, 4.75, dark ? 0.62 : 0.72, 0.88))
        : (dark ? 0.62 : 0.72);
    const cardAlpha = hasOptical
        ? Math.max(
            solveAlpha(l.card, text, modeWorstScene, dark ? 7.5 : 9.2, dark ? 0.52 : 0.62, 0.86),
            solveAlpha(l.card, l.secondary, modeWorstScene, 4.70, dark ? 0.52 : 0.62, 0.86))
        : (dark ? 0.52 : 0.62);
    const controlAlpha = hasOptical
        ? Math.max(
            solveAlpha(l.control, text, modeWorstScene, dark ? 7.0 : 8.6, dark ? 0.50 : 0.58, 0.84),
            solveAlpha(l.control, l.secondary, modeWorstScene, 4.65, dark ? 0.50 : 0.58, 0.84))
        : (dark ? 0.50 : 0.58);
    const modalAlpha = hasOptical
        ? Math.max(
            solveAlpha(l.popover, text, modalWorstBg, dark ? 8.5 : 10.8, dark ? 0.72 : 0.84, 0.92),
            solveAlpha(l.popover, l.secondary, modalWorstBg, 4.85, dark ? 0.72 : 0.84, 0.92))
        : (dark ? 0.72 : 0.84);
    const searchAlpha = hasOptical
        ? Math.max(
            solveAlpha(l.popover, text, modeWorstScene, dark ? 7.5 : 9.5, dark ? 0.58 : 0.70, 0.88),
            solveAlpha(l.popover, l.secondary, modeWorstScene, 4.65, dark ? 0.58 : 0.70, 0.88))
        : (dark ? 0.58 : 0.70);
    const dashAlpha = hasOptical
        ? solveAlpha(l.panel, text, modeWorstScene, dark ? 7.0 : 8.0, dark ? 0.50 : 0.58, 0.84)
        : (dark ? 0.50 : 0.58);

    // Overview with BMS blur dims the wallpaper; protect explicit light overview theme on dark wallpapers.
    const overviewLightInk = hasOptical && top.luma < 0.22 && top.p85 < 0.35 ? LIGHT_INK : text;
    const overviewLightPills = overviewLightInk === LIGHT_INK
        ? ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0.27)']
        : ['rgba(0,0,0,0.10)', 'rgba(0,0,0,0.17)', 'rgba(0,0,0,0.22)'];

    return {
        hasOptical,
        topInk,
        useLightTopInk,
        topWorstContrast: Number(chosenEval.worst.toFixed(2)),
        topTextShadow,
        topIconShadow,
        topPillHover,
        topPillActive,
        topPillActiveHover,
        gradientBase,
        gradientAlpha,
        panelBgAlpha,
        contrastedPillAlpha,
        popoverAlpha,
        cardAlpha,
        controlAlpha,
        modalAlpha,
        searchAlpha,
        dashAlpha,
        overviewLightInk,
        overviewLightPills,
        surface,
    };
}

// Decide crisp per-button ink or selective floating glass pill from the exact
// horizontal top-strip slices behind an individual panel item ([x0..x1] in [0..1]).
export function panelSliceMode(optical, x0, x1, dark, style = 'smart') {
    const modeStyle = validPanelStyle(style) ? style : 'smart';
    if (modeStyle === 'capsule')
        return dark ? 'pill-dark' : 'pill-light';

    const top = optical?.top;
    if (!validTopStats(top)) return dark ? 'light' : 'dark';
    const loX = Math.max(0, Math.min(1, Number.isFinite(x0) ? x0 : 0));
    const hiX = Math.max(loX, Math.min(1, Number.isFinite(x1) ? x1 : loX));
    let mean, p15, p85;
    if (validTopBins(top.bins)) {
        const n = top.bins.length;
        const start = Math.max(0, Math.min(n - 1, Math.floor(Math.max(0, loX - 0.004) * n)));
        const end = Math.max(start, Math.min(n - 1, Math.floor(Math.min(0.9999, hiX + 0.004) * n)));
        let sum = 0;
        let count = 0;
        p15 = 1;
        p85 = 0;
        for (let i = start; i <= end; i++) {
            const [m, lo, hi] = top.bins[i];
            sum += m;
            count++;
            if (lo < p15) p15 = lo;
            if (hi > p85) p85 = hi;
        }
        mean = count ? sum / count : top.luma;
    } else {
        const mid = (loX + hiX) / 2;
        const zone = mid < 0.28 ? top.zones[0] : mid < 0.72 ? top.zones[1] : top.zones[2];
        mean = zone;
        p15 = Math.min(zone, top.p15);
        p85 = Math.max(zone, top.p85);
    }

    const lightY = luminance('#f5f5f5');
    const darkY = luminance('#191919');
    const lightWorst = contrastLuma(lightY, p85);
    const darkWorst = contrastLuma(darkY, p15);
    const lightMean = contrastLuma(lightY, mean);
    const darkMean = contrastLuma(darkY, mean);

    // Clean single-ink region (zero pill, zero shadow).
    if (lightWorst >= 4.5 && (lightWorst >= darkWorst || darkWorst < 4.5))
        return 'light';
    if (darkWorst >= 4.5 && (darkWorst > lightWorst || lightWorst < 4.5))
        return 'dark';
    // Allow minor specular detail (<=15% edge pixels) when dominant area is clean.
    if (lightWorst >= 3.8 && lightMean >= 5.2 && lightWorst >= darkWorst)
        return 'light';
    if (darkWorst >= 3.8 && darkMean >= 5.2 && darkWorst > lightWorst)
        return 'dark';
    if (modeStyle === 'plain' || modeStyle === 'scrim')
        return lightMean + (dark ? 0.15 : -0.15) >= darkMean ? 'light' : 'dark';
    // Busy/striped pixels right behind this button: wrap ONLY this item in a sleek
    // theme-harmonized floating glass pill for guaranteed legibility on text & icons.
    return dark ? 'pill-dark' : 'pill-light';
}

export function capsuleAlphas(tokens, dark, capsuleStrength = 'balanced') {
    const {panel: panelColor} = layers(tokens, dark);
    const isNeutral = /^#(..)\1\1$/.test(tokens.accent) && /^#(..)\1\1$/.test(tokens.surface);
    const tint = isHex(tokens.dye) ? tokens.dye : tokens.surface;
    const ambient = mix(tint, tokens.accent, .55);
    // Kiss the frosted capsule softly with the wallpaper's ambient hue while keeping
    // neutral/Mono palettes strictly achromatic.
    const rawLight = dark ? mix('#f2f3f6', tokens.accent, .08) : panelColor;
    const rawDark = dark ? panelColor : mix('#16171a', tokens.accent, .12);
    const lightGlass = isNeutral ? rawLight : mix(rawLight, ambient, dark ? .10 : .13);
    const darkGlass = isNeutral ? rawDark : mix(rawDark, ambient, dark ? .16 : .14);
    const top = validTopStats(tokens.optical?.top) ? tokens.optical.top : null;
    const worstForLightPill = top ? Math.min(top.p15, ...top.zones) : 0.12;
    const worstForDarkPill = top ? Math.max(top.p85, ...top.zones) : 0.82;
    const presets = {
        subtle: {lightMin: 0.44, darkMin: 0.38, ratio: 4.8, max: 0.72},
        balanced: {lightMin: 0.56, darkMin: 0.50, ratio: 5.8, max: 0.80},
        crisp: {lightMin: 0.72, darkMin: 0.66, ratio: 7.6, max: 0.90},
    };
    const cfg = presets[capsuleStrength] ?? presets.balanced;
    return {
        lightGlass,
        darkGlass,
        lightAlpha: top
            ? solveAlpha(lightGlass, '#191919', worstForLightPill, cfg.ratio, cfg.lightMin, cfg.max)
            : cfg.lightMin,
        darkAlpha: top
            ? solveAlpha(darkGlass, '#f5f5f5', worstForDarkPill, cfg.ratio, cfg.darkMin, cfg.max)
            : cfg.darkMin,
    };
}

export function nativeAccent(hex) {
    const [r, g, b] = rgb(hex).map(v => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const delta = max - min;
    if (!delta || delta / (1 - Math.abs(max + min - 1)) < .15) return 'slate';
    const hue = (360 + 60 * (max === r ? (g - b) / delta :
        max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta)) % 360;
    // GNOME only offers nine presets. Classify by family, not RGB distance:
    // light lavender and dark violet should both land in purple, not pink.
    return [[14, 'red'], [43, 'orange'], [67, 'yellow'], [163, 'green'],
        [200, 'teal'], [254, 'blue'], [308, 'purple'], [344, 'pink'], [360, 'red']]
        .find(([limit]) => hue < limit)[1];
}

// Per-character OKLCH recipe for Antigravity App's Onyx custom-theme seed engine.
// Ordered identically to `characters` (0: Dengeli .. 9: Mono):
// [darkBgL, darkBgC, lightBgL, lightBgC, darkFgC, lightFgC, darkPriL, darkPriC, lightPriL, lightPriC, codeHueDeg]
const ANTIGRAVITY_CHARACTERS = [
    [0.194, 0.012, 0.954, 0.0085, 0.008, 0.009, 0.74, 0.125, 0.45, 0.118, +24], // 0: Dengeli
    [0.214, 0.014, 0.960, 0.0105, 0.011, 0.012, 0.78, 0.090, 0.49, 0.082, -24], // 1: Pastel
    [0.190, 0.017, 0.948, 0.0120, 0.010, 0.011, 0.74, 0.165, 0.46, 0.152, +30], // 2: Canlı
    [0.208, 0.018, 0.944, 0.0135, 0.013, 0.015, 0.75, 0.105, 0.46, 0.098, +34], // 3: Toprak
    [0.192, 0.014, 0.956, 0.0090, 0.010, 0.011, 0.75, 0.132, 0.45, 0.122, -28], // 4: Serin
    [0.204, 0.017, 0.948, 0.0130, 0.012, 0.014, 0.76, 0.135, 0.46, 0.124, +28], // 5: Sıcak
    [0.202, 0.014, 0.950, 0.0095, 0.009, 0.011, 0.74, 0.138, 0.45, 0.126, -30], // 6: Analog
    [0.168, 0.014, 0.938, 0.0110, 0.007, 0.009, 0.71, 0.145, 0.41, 0.135, +22], // 7: Derin
    [0.204, 0.008, 0.954, 0.0050, 0.005, 0.006, 0.75, 0.055, 0.46, 0.050, +16], // 8: Yumuşak
    [0.184, 0.000, 0.954, 0.0000, 0.000, 0.000, 0.76, 0.000, 0.40, 0.000,   0], // 9: Mono
];

// Antigravity strips seeds that literally match its built-in legacy/default literals
// when preset is Default Light / Default Dark. Nudge 1 LSB if an exact collision ever occurs.
const ANTIGRAVITY_SENTINELS = new Set([
    '#f9f9f9', '#101010', '#007acc', '#cccccc',
    '#ffffff', '#0a0a0c', '#2f75c3', '#070708', '#2f71e3',
]);
function avoidAntigravitySentinel(hex, neutral) {
    if (!ANTIGRAVITY_SENTINELS.has(hex)) return hex;
    const [r, g, b] = rgb(hex);
    const step = r > 128 ? -1 : 1;
    const nr = Math.max(0, Math.min(255, r + step));
    const ng = neutral ? nr : Math.max(0, Math.min(255, g + step));
    const nb = neutral ? nr : Math.max(0, Math.min(255, b + step));
    return `#${[nr, ng, nb].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

// Simulate Antigravity's exact Onyx CSS color-mix surface & text derivations
// (both Default Contrast and Strong Contrast modes) for closed-loop contrast solving.
export function antigravityDerived(seeds, dark, strong = false) {
    const bg = seeds.background;
    const fg = seeds.foregroundOverride;
    const pri = seeds.primary;
    const priFg = seeds.primaryForegroundOverride;
    const codeFg = seeds.codeForegroundOverride;
    if (dark) {
        const sidebar = mix(bg, '#ffffff', strong ? 0.046 : 0.040);
        const card = mix(bg, '#ffffff', strong ? 0.066 : 0.048);
        const raised = mix(bg, '#ffffff', strong ? 0.070 : 0.056);
        const secondary = mix(bg, '#ffffff', strong ? 0.115 : 0.075);
        const selected = mix(bg, '#ffffff', strong ? 0.110 : 0.096);
        const key = mix(bg, '#ffffff', strong ? 0.130 : 0.114);
        const secondaryFg = mix(bg, fg, strong ? 0.91 : 0.73);
        const mutedFg = mix(bg, fg, strong ? 0.65 : 0.51);
        const placeholder = mix(bg, fg, strong ? 0.52 : 0.37);
        return {
            background: bg, sidebar, card, raised, secondary, selected, key,
            foreground: fg, secondaryFg, mutedFg, placeholder,
            primary: pri, primaryFg: priFg, codeFg,
        };
    }
    const sidebar = mix(bg, '#0a0a0c', strong ? 0.048 : 0.020);
    const card = mix('#ffffff', bg, 0.30);
    const raised = card;
    const secondary = mix(bg, '#0a0a0c', strong ? 0.095 : 0.060);
    const selected = mix(sidebar, fg, strong ? 0.100 : 0.065);
    const key = card;
    const secondaryFg = mix(bg, fg, strong ? 0.88 : 0.78);
    const mutedFg = mix(bg, fg, strong ? 0.70 : 0.57);
    const placeholder = mix(bg, fg, strong ? 0.57 : 0.45);
    return {
        background: bg, sidebar, card, raised, secondary, selected, key,
        foreground: fg, secondaryFg, mutedFg, placeholder,
        primary: pri, primaryFg: priFg, codeFg,
    };
}

export function antigravitySeeds(tokens, dark) {
    if (!validColors(tokens)) throw new Error('Invalid Antigravity palette');
    const pIdx = Number.isInteger(tokens.profile) && ANTIGRAVITY_CHARACTERS[tokens.profile]
        ? tokens.profile : 0;
    const isNeutral = pIdx === 9 ||
        (/^#(..)\1\1$/.test(tokens.accent) && /^#(..)\1\1$/.test(tokens.surface));
    const [
        darkBgL, darkBgC, lightBgL, lightBgC,
        darkFgC, lightFgC,
        darkPriL, darkPriC, lightPriL, lightPriC,
        codeHueDeg,
    ] = ANTIGRAVITY_CHARACTERS[pIdx];

    const [, aA, aB] = hexToOklab(tokens.accent);
    const accentHue = Math.hypot(aA, aB) > 1e-4 ? Math.atan2(aB, aA) : 0;
    const groundSrc = isHex(tokens.dye) && !/^#(..)\1\1$/.test(tokens.dye) ? tokens.dye : tokens.surface;
    const [, gA, gB] = hexToOklab(groundSrc);
    const groundHue = Math.hypot(gA, gB) > 1e-4 ? Math.atan2(gB, gA) : accentHue;

    // 1. Canvas background: preserve character lightness & perceptually uniform OKLab chroma.
    const bgL = dark ? darkBgL : lightBgL;
    const bgC = isNeutral ? 0 : (dark ? darkBgC : lightBgC);
    const background = avoidAntigravitySentinel(oklchToHex(bgL, bgC, groundHue), isNeutral);

    // Precompute Antigravity's derived surfaces in both default & strong contrast modes.
    const dummy = {
        background, foregroundOverride: dark ? '#f5f5f5' : '#191919',
        primary: tokens.accent, primaryForegroundOverride: dark ? '#141414' : '#fafafa',
        codeForegroundOverride: tokens.accent,
    };
    const surfDef = antigravityDerived(dummy, dark, false);
    const surfStr = antigravityDerived(dummy, dark, true);

    // 2. Foreground: subtle character-tinted ink solved against Antigravity's 51%/57% muted-foreground mix.
    const fgC = isNeutral ? 0 : (dark ? darkFgC : lightFgC);
    let fgL = dark ? (pIdx === 1 || pIdx === 3 || pIdx === 8 ? 0.942 : 0.954)
        : (pIdx === 7 ? 0.175 : pIdx === 3 || pIdx === 5 ? 0.215 : 0.195);
    let foregroundOverride = oklchToHex(fgL, fgC, groundHue);
    for (let step = 0; step < 32; step++) {
        const d = antigravityDerived({...dummy, foregroundOverride}, dark, false);
        const s = antigravityDerived({...dummy, foregroundOverride}, dark, true);
        const ok = contrast(foregroundOverride, d.background) >= 12.0 &&
            contrast(foregroundOverride, d.card) >= 10.5 &&
            contrast(foregroundOverride, d.key) >= 9.0 &&
            contrast(foregroundOverride, s.secondary) >= 9.0 &&
            contrast(d.secondaryFg, d.card) >= 7.0 &&
            contrast(d.mutedFg, d.background) >= 4.55 &&
            contrast(d.mutedFg, d.card) >= 4.00;
        if (ok) break;
        fgL = dark ? Math.min(0.992, fgL + 0.005) : Math.max(0.08, fgL - 0.005);
        foregroundOverride = oklchToHex(fgL, fgC, groundHue);
    }
    foregroundOverride = avoidAntigravitySentinel(foregroundOverride, isNeutral);

    // 3. Primary + primaryForegroundOverride: luminous dark / jewel light primary
    //    clearing >=4.8:1 on canvas, >=4.5:1 on cards & sidebar, AND >=5.2:1 with button text.
    const priC = isNeutral ? 0 : (dark ? darkPriC : lightPriC);
    const primaryForegroundOverride = avoidAntigravitySentinel(
        dark
            ? oklchToHex(0.145, isNeutral ? 0 : Math.min(0.012, bgC), groundHue)
            : oklchToHex(0.985, isNeutral ? 0 : 0.005, groundHue),
        isNeutral,
    );
    let priL = dark ? darkPriL : lightPriL;
    let primary = oklchToHex(priL, priC, accentHue);
    for (let step = 0; step < 48; step++) {
        const ok = contrast(primary, surfDef.background) >= (dark ? 5.2 : 4.8) &&
            contrast(primary, surfDef.sidebar) >= 4.5 &&
            contrast(primary, surfDef.card) >= (dark ? 4.6 : 5.2) &&
            contrast(primary, surfStr.card) >= 4.4 &&
            contrast(primary, primaryForegroundOverride) >= 5.2;
        if (ok) break;
        priL = dark ? Math.min(0.90, priL + 0.006) : Math.max(0.22, priL - 0.006);
        primary = oklchToHex(priL, priC, accentHue);
    }
    primary = avoidAntigravitySentinel(primary, isNeutral);

    // 4. Code foreground: character-harmonized inline code ink readable on canvas, cards & --secondary code pills.
    const codeHue = pIdx === 6
        ? groundHue + (codeHueDeg * Math.PI) / 180
        : accentHue + (codeHueDeg * Math.PI) / 180;
    const codeC = isNeutral ? 0 : Math.min(0.145, priC * 0.88);
    let codeL = dark ? (pIdx === 1 ? 0.83 : pIdx === 7 ? 0.77 : 0.80)
        : (pIdx === 7 ? 0.38 : 0.43);
    if (isNeutral) codeL = dark ? 0.82 : 0.36;
    let codeForegroundOverride = oklchToHex(codeL, codeC, codeHue);
    for (let step = 0; step < 44; step++) {
        const ok = contrast(codeForegroundOverride, surfDef.background) >= (dark ? 6.0 : 5.0) &&
            contrast(codeForegroundOverride, surfDef.card) >= (dark ? 5.2 : 5.6) &&
            contrast(codeForegroundOverride, surfDef.secondary) >= 4.8 &&
            contrast(codeForegroundOverride, surfStr.secondary) >= 4.5 &&
            codeForegroundOverride !== foregroundOverride;
        if (ok) break;
        codeL = dark ? Math.min(0.92, codeL + 0.006) : Math.max(0.20, codeL - 0.006);
        codeForegroundOverride = oklchToHex(codeL, codeC, codeHue);
    }
    codeForegroundOverride = avoidAntigravitySentinel(codeForegroundOverride, isNeutral);

    return {
        background,
        primary,
        foregroundOverride,
        primaryForegroundOverride,
        codeForegroundOverride,
        preset: dark ? 'Default Dark' : 'Default Light',
    };
}

export function ghosttyThemes(pair) {
    if (!validColors(pair?.light) || !validColors(pair?.dark))
        throw new Error('Invalid palette for Ghostty');
    const out = {};
    for (const mode of ['light', 'dark']) {
        const c = pair[mode];
        const bg = c.surface;
        const fg = c.text;
        const cur = c.accent;
        const selBg = c.accentBg ?? c.accent;
        const selFg = c.accentFg ?? (mode === 'light' ? '#f5f5f5' : '#191919');
        out[mode] = [
            '# Managed by Duvar',
            `background = ${bg}`,
            `foreground = ${fg}`,
            `cursor-color = ${cur}`,
            `selection-background = ${selBg}`,
            `selection-foreground = ${selFg}`,
            '',
        ].join('\n');
    }
    return out;
}
