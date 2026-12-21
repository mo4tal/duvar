import {
    capsuleAlphas, layers, mix, normalizePanelOptions, rgba,
} from './paletteMath.js';

const ALL_INK_CLASSES = [
    'duvar-ink-light',
    'duvar-ink-dark',
    'duvar-ink-pill-light',
    'duvar-ink-pill-dark',
];
const MERGE_POSITIONS = ['duvar-pill-left', 'duvar-pill-mid', 'duvar-pill-right'];
const CLOCK_STATES = ['', ':hover', ':focus', ':active', ':checked', ':active:hover', ':checked:hover'];

function joinScoped(scopes, parts) {
    return scopes.flatMap(s => parts.map(p => `${s} ${p}`)).join(', ');
}

function mergeEdgeStyle(pos, imp = ' !important') {
    if (pos === 'duvar-pill-left') {
        return `border-left-width: 3px${imp}; border-right-width: 0${imp}; ` +
            `border-radius: 999px 0 0 999px${imp}; margin-right: 0${imp};`;
    }
    if (pos === 'duvar-pill-mid') {
        return `border-left-width: 0${imp}; border-right-width: 0${imp}; ` +
            `border-radius: 0${imp}; margin-left: 0${imp}; margin-right: 0${imp};`;
    }
    return `border-left-width: 0${imp}; border-right-width: 3px${imp}; ` +
        `border-radius: 0 999px 999px 0${imp}; margin-left: 0${imp};`;
}

export function panelButtonInkRules(tokens, dark, scopes, important = '', opts = {}) {
    const {capsuleStrength} = normalizePanelOptions(opts);
    const {accent} = tokens;
    const {hover, pressed} = layers(tokens, dark);
    const {lightGlass, darkGlass, lightAlpha, darkAlpha} = capsuleAlphas(tokens, dark, capsuleStrength);
    const lightInk = '#f5f5f5';
    const darkInk = '#191919';
    const lightTint = mix('#ffffff', accent, .22);
    const darkTint = mix('#191919', accent, .24);
    const lightGlassHover = dark ? mix(lightGlass, '#ffffff', .18) : mix(hover, accent, .08);
    const darkGlassHover = dark ? mix(hover, accent, .10) : mix(darkGlass, '#ffffff', .10);
    const lightGlassActive = dark ? mix(lightGlass, accent, .18) : mix(pressed, accent, .12);
    const darkGlassActive = dark ? mix(pressed, accent, .16) : mix(darkGlass, accent, .18);

    const buildPlain = (cls, inkColor, tint, hovA, actA, actHovA) => {
        const btn = `.panel-button.${cls}`;
        const hov = rgba(tint, hovA);
        const act = rgba(tint, actA);
        const actHov = rgba(tint, actHovA);
        const clockStates = CLOCK_STATES.map(st => `${btn}.clock-display${st}`);
        const baseNodes = [
            btn, `${btn}.clock-display`, `${btn}.clock-display .clock`,
            `${btn} .clock`, `${btn} .system-status-icon`, `${btn} StIcon`, `${btn} .netSpeedLabel`,
        ];
        const dotNodes = [
            `${btn}#panelActivities .workspace-dot`,
            `${btn}#panelActivities:active .workspace-dot`,
            `${btn}#panelActivities:checked .workspace-dot`,
            `${btn}#panelActivities:focus .workspace-dot`,
        ];
        const hoverNodes = [
            `${btn}:hover`, `${btn}:focus`,
            `${btn}.clock-display:hover .clock`, `${btn}.clock-display:focus .clock`,
        ];
        const activeNodes = [
            `${btn}.duvar-system-menu:active`, `${btn}:active`,
            `${btn}:checked`, `${btn}.weatherpanel-button.active`,
            `${btn}.clock-display:active .clock`, `${btn}.clock-display:checked .clock`,
        ];
        const activeHoverNodes = [
            `${btn}:active:hover`, `${btn}:checked:hover`,
            `${btn}.weatherpanel-button.active:hover`,
            `${btn}.clock-display:active:hover .clock`, `${btn}.clock-display:checked:hover .clock`,
        ];
        return `${joinScoped(scopes, baseNodes)} { color: ${inkColor}${important}; ` +
            `text-shadow: none${important}; icon-shadow: none${important}; }\n` +
            `${joinScoped(scopes, dotNodes)} { background-color: ${inkColor}${important}; }\n` +
            `${joinScoped(scopes, hoverNodes)} { background-color: transparent${important}; ` +
            `box-shadow: inset 0 0 0 100px ${hov}${important}; color: ${inkColor}${important}; }\n` +
            `${joinScoped(scopes, activeNodes)} { background-color: transparent${important}; ` +
            `box-shadow: inset 0 0 0 100px ${act}${important}; color: ${inkColor}${important}; }\n` +
            `${joinScoped(scopes, activeHoverNodes)} { background-color: transparent${important}; ` +
            `box-shadow: inset 0 0 0 100px ${actHov}${important}; color: ${inkColor}${important}; }\n` +
            `${joinScoped(scopes, clockStates)} { background-color: transparent${important}; ` +
            `box-shadow: none${important}; }\n`;
    };

    const buildPill = (cls, inkColor, baseHex, hovHex, actHex, baseA) => {
        const btn = `.panel-button.${cls}`;
        const base = rgba(baseHex, baseA);
        const hov = rgba(hovHex, Math.min(0.92, baseA + 0.09));
        const act = rgba(actHex, Math.min(0.95, baseA + 0.15));
        const actHov = rgba(actHex, Math.min(0.97, baseA + 0.19));
        const clockStates = CLOCK_STATES.map(st => `${btn}.clock-display${st}`);
        const baseNodes = [btn, `${btn}.clock-display .clock`];
        const iconNodes = [`${btn} .clock`, `${btn} .system-status-icon`, `${btn} StIcon`, `${btn} .netSpeedLabel`];
        const dotNodes = [
            `${btn}#panelActivities .workspace-dot`,
            `${btn}#panelActivities:active .workspace-dot`,
            `${btn}#panelActivities:checked .workspace-dot`,
            `${btn}#panelActivities:focus .workspace-dot`,
        ];
        const hoverNodes = [
            `${btn}:hover`, `${btn}:focus`,
            `${btn}.clock-display:hover .clock`, `${btn}.clock-display:focus .clock`,
        ];
        const activeNodes = [
            `${btn}.duvar-system-menu:active`, `${btn}:active`,
            `${btn}:checked`, `${btn}.weatherpanel-button.active`,
            `${btn}.clock-display:active .clock`, `${btn}.clock-display:checked .clock`,
        ];
        const activeHoverNodes = [
            `${btn}:active:hover`, `${btn}:checked:hover`,
            `${btn}.weatherpanel-button.active:hover`,
            `${btn}.clock-display:active:hover .clock`, `${btn}.clock-display:checked:hover .clock`,
        ];

        const mergedGeometry = MERGE_POSITIONS.map(pos =>
            `${joinScoped(scopes, [`${btn}.${pos}`])} { border-top-width: 2px !important; ` +
            `border-bottom-width: 2px !important; ${mergeEdgeStyle(pos, ' !important')} }\n`
        ).join('');

        const mergedClock = MERGE_POSITIONS.map(pos => {
            const cBtn = `${btn}.clock-display.${pos}`;
            const innerClockAll = CLOCK_STATES.map(st => `${cBtn}${st} .clock`);
            return `${joinScoped(scopes, [cBtn])} { background-color: transparent !important; ` +
                `color: ${inkColor} !important; border-style: solid !important; ` +
                `border-color: transparent !important; border-top-width: 2px !important; ` +
                `border-bottom-width: 2px !important; ${mergeEdgeStyle(pos, ' !important')} ` +
                `box-shadow: inset 0 0 0 100px ${base} !important; ` +
                `-natural-hpadding: 12px !important; -minimum-hpadding: 6px !important; }\n` +
                `${joinScoped(scopes, [`${cBtn}:hover`, `${cBtn}:focus`])} { ` +
                `background-color: transparent !important; box-shadow: inset 0 0 0 100px ${hov} !important; ` +
                `color: ${inkColor} !important; }\n` +
                `${joinScoped(scopes, [`${cBtn}:active`, `${cBtn}:checked`])} { ` +
                `background-color: transparent !important; box-shadow: inset 0 0 0 100px ${act} !important; ` +
                `color: ${inkColor} !important; }\n` +
                `${joinScoped(scopes, [`${cBtn}:active:hover`, `${cBtn}:checked:hover`])} { ` +
                `background-color: transparent !important; box-shadow: inset 0 0 0 100px ${actHov} !important; ` +
                `color: ${inkColor} !important; }\n` +
                `${joinScoped(scopes, innerClockAll)} { background-color: transparent !important; ` +
                `box-shadow: none !important; border: none !important; ` +
                `padding-left: 0 !important; padding-right: 0 !important; }\n`;
        }).join('');

        return `${joinScoped(scopes, baseNodes)} { background-color: transparent${important}; ` +
            `color: ${inkColor}${important}; border-top-width: 2px${important}; ` +
            `border-bottom-width: 2px${important}; box-shadow: inset 0 0 0 100px ${base}${important}; ` +
            `text-shadow: none${important}; icon-shadow: none${important}; transition-duration: 180ms; }\n` +
            `${joinScoped(scopes, iconNodes)} { color: ${inkColor}${important}; ` +
            `text-shadow: none${important}; icon-shadow: none${important}; }\n` +
            `${joinScoped(scopes, dotNodes)} { background-color: ${inkColor}${important}; }\n` +
            `${joinScoped(scopes, hoverNodes)} { background-color: transparent${important}; ` +
            `box-shadow: inset 0 0 0 100px ${hov}${important}; color: ${inkColor}${important}; }\n` +
            `${joinScoped(scopes, activeNodes)} { background-color: transparent${important}; ` +
            `box-shadow: inset 0 0 0 100px ${act}${important}; color: ${inkColor}${important}; }\n` +
            `${joinScoped(scopes, activeHoverNodes)} { background-color: transparent${important}; ` +
            `box-shadow: inset 0 0 0 100px ${actHov}${important}; color: ${inkColor}${important}; }\n` +
            `${joinScoped(scopes, clockStates)} { background-color: transparent${important}; ` +
            `box-shadow: none${important}; }\n` +
            mergedGeometry +
            mergedClock;
    };

    const ovStates = [':overview', '.unlock-screen', '.login-screen'];
    const ovScopes = scopes.flatMap(s => ovStates.map(st => `${s}${st}`));
    const ovReset = ALL_INK_CLASSES.map(cls => {
        const btn = `.panel-button.${cls}`;
        const baseNodes = [
            btn, `${btn}.clock-display`, `${btn}.clock-display .clock`,
            `${btn} .system-status-icon`, `${btn} StIcon`, `${btn} .netSpeedLabel`,
        ];
        const hoverNodes = [
            `${btn}:hover`, `${btn}:focus`,
            `${btn}.clock-display:hover .clock`, `${btn}.clock-display:focus .clock`,
        ];
        const activeNodes = [
            `${btn}.duvar-system-menu:active`, `${btn}:active`,
            `${btn}:checked`, `${btn}.weatherpanel-button.active`,
            `${btn}.clock-display:active .clock`, `${btn}.clock-display:checked .clock`,
        ];
        const clockStates = [
            `${btn}.clock-display`, `${btn}.clock-display:hover`,
            `${btn}.clock-display:active`, `${btn}.clock-display:checked`,
        ];
        const mergeResetNodes = MERGE_POSITIONS.map(pos => `${btn}.${pos}`);
        const mergeClockNodes = MERGE_POSITIONS.flatMap(pos =>
            CLOCK_STATES.map(st => `${btn}.clock-display.${pos}${st}`)
        );
        const mergeInnerClock = MERGE_POSITIONS.map(pos => `${btn}.clock-display.${pos} .clock`);
        const mergeInnerHover = MERGE_POSITIONS.flatMap(pos => [
            `${btn}.clock-display.${pos}:hover .clock`,
            `${btn}.clock-display.${pos}:focus .clock`,
        ]);
        const mergeInnerActive = MERGE_POSITIONS.flatMap(pos => [
            `${btn}.clock-display.${pos}:active .clock`,
            `${btn}.clock-display.${pos}:checked .clock`,
        ]);
        return `${joinScoped(ovScopes, baseNodes)} { color: #f5f5f5${important}; ` +
            `background-color: transparent${important}; box-shadow: inset 0 0 0 100px transparent${important}; ` +
            `text-shadow: none${important}; icon-shadow: none${important}; }\n` +
            `${joinScoped(ovScopes, [`${btn}#panelActivities .workspace-dot`])} { background-color: #f5f5f5${important}; }\n` +
            `${joinScoped(ovScopes, hoverNodes)} { box-shadow: inset 0 0 0 100px rgba(255,255,255,0.14)${important}; ` +
            `color: #f5f5f5${important}; }\n` +
            `${joinScoped(ovScopes, activeNodes)} { box-shadow: inset 0 0 0 100px rgba(255,255,255,0.22)${important}; ` +
            `color: #f5f5f5${important}; }\n` +
            `${joinScoped(ovScopes, clockStates)} { box-shadow: none${important}; }\n` +
            `${joinScoped(ovScopes, mergeResetNodes)} { border-left-width: 3px !important; ` +
            `border-right-width: 3px !important; border-radius: 999px !important; }\n` +
            `${joinScoped(ovScopes, mergeClockNodes)} { background-color: transparent !important; ` +
            `box-shadow: none !important; border: none !important; }\n` +
            `${joinScoped(ovScopes, mergeInnerClock)} { border-style: solid !important; ` +
            `border-color: transparent !important; border-top-width: 2px !important; ` +
            `border-bottom-width: 2px !important; border-left-width: 3px !important; ` +
            `border-right-width: 3px !important; border-radius: 999px !important; ` +
            `padding-left: 0.818em !important; padding-right: 0.818em !important; }\n` +
            `${joinScoped(ovScopes, mergeInnerHover)} { ` +
            `box-shadow: inset 0 0 0 100px rgba(255,255,255,0.14) !important; color: #f5f5f5 !important; }\n` +
            `${joinScoped(ovScopes, mergeInnerActive)} { ` +
            `box-shadow: inset 0 0 0 100px rgba(255,255,255,0.22) !important; color: #f5f5f5 !important; }\n`;
    }).join('');

    return buildPlain('duvar-ink-light', lightInk, lightTint, .15, .24, .30) +
        buildPlain('duvar-ink-dark', darkInk, darkTint, .11, .18, .23) +
        buildPill('duvar-ink-pill-light', darkInk, lightGlass, lightGlassHover, lightGlassActive, lightAlpha) +
        buildPill('duvar-ink-pill-dark', lightInk, darkGlass, darkGlassHover, darkGlassActive, darkAlpha) +
        ovReset;
}

export function panelScopeRule(prefixes, inkColor, hoverPill, activePill, activeHoverPill, {
    important = ' !important',
    textShadow = 'none',
    iconShadow = 'none',
} = {}) {
    const clockStates = CLOCK_STATES.map(s => `.panel-button.clock-display${s}`);
    const baseNodes = [
        '.panel-button', '.panel-button.clock-display',
        '.panel-button.clock-display .clock', '.panel-button.clock-display StIcon',
        '.netSpeedLabel',
    ];
    const dotNodes = [
        '.panel-button#panelActivities .workspace-dot',
        '.panel-button#panelActivities:active .workspace-dot',
        '.panel-button#panelActivities:checked .workspace-dot',
        '.panel-button#panelActivities:focus .workspace-dot',
    ];
    const hoverNodes = [
        '.panel-button:hover', '.panel-button:focus',
        '.panel-button.clock-display:hover .clock', '.panel-button.clock-display:focus .clock',
    ];
    const activeNodes = [
        '.panel-button.duvar-system-menu:active', '.panel-button:active',
        '.panel-button:checked', '.panel-button.weatherpanel-button.active',
        '.panel-button.clock-display:active .clock', '.panel-button.clock-display:checked .clock',
    ];
    const activeHoverNodes = [
        '.panel-button:active:hover', '.panel-button:checked:hover',
        '.panel-button.weatherpanel-button.active:hover',
        '.panel-button.clock-display:active:hover .clock',
        '.panel-button.clock-display:checked:hover .clock',
    ];
    return `${joinScoped(prefixes, baseNodes)} { color: ${inkColor}${important}; ` +
        `text-shadow: ${textShadow}${important}; icon-shadow: ${iconShadow}${important}; }\n` +
        `${joinScoped(prefixes, dotNodes)} { background-color: ${inkColor}${important}; }\n` +
        `${joinScoped(prefixes, hoverNodes)} { background-color: transparent${important}; ` +
        `box-shadow: inset 0 0 0 100px ${hoverPill}${important}; color: ${inkColor}${important}; }\n` +
        `${joinScoped(prefixes, activeNodes)} { background-color: transparent${important}; ` +
        `box-shadow: inset 0 0 0 100px ${activePill}${important}; color: ${inkColor}${important}; }\n` +
        `${joinScoped(prefixes, activeHoverNodes)} { background-color: transparent${important}; ` +
        `box-shadow: inset 0 0 0 100px ${activeHoverPill}${important}; color: ${inkColor}${important}; }\n` +
        `${joinScoped(prefixes, clockStates)} { background-color: transparent${important}; box-shadow: none${important}; }\n`;
}

export function panelStates(tokens, dark, scope = '#panel', important = '') {
    // Use GNOME Shell's inset box-shadow pill model uniformly across hover and
    // active states so panel buttons keep identical geometry and a translucent,
    // theme-harmonized glass feel without opaque jumps or hitbox shrinking.
    const {text, accent} = tokens;
    const pillTint = dark ? mix('#ffffff', accent, .22) : mix('#191919', accent, .24);
    const pillHover = rgba(pillTint, dark ? .14 : .10);
    const pillActive = rgba(pillTint, dark ? .23 : .17);
    const pillActiveHover = rgba(pillTint, dark ? .28 : .22);
    const ovScopes = [':overview', '.unlock-screen', '.login-screen'].map(state => `${scope}${state}`);
    const clockReset = prefix => CLOCK_STATES.map(state => `${prefix} .panel-button.clock-display${state}`).join(', ');
    const alerts = [scope, ...ovScopes];
    const alertRule = (cls, states, color, bgZero = false) =>
        `${alerts.flatMap(p => states.map(s => `${p} .panel-button.${cls}${s}`)).join(', ')} { ` +
        `${bgZero ? `background-color: transparent${important}; border-top-width: 2px${important}; border-bottom-width: 2px${important}; ` : ''}` +
        `box-shadow: inset 0 0 0 100px ${color}${important}; color: #ffffff${important}; }\n`;

    const baseNodes = [
        '.panel-button', '.panel-button.clock-display',
        '.panel-button.clock-display .clock', '.netSpeedLabel',
    ];
    const vBounds = [
        `${scope} .panel-button`,
        `${scope} .panel-button.clock-display .clock`,
        ...ovScopes.flatMap(o => [`${o} .panel-button`, `${o} .panel-button.clock-display .clock`]),
    ];
    const dotNodes = [
        '.panel-button#panelActivities .workspace-dot',
        '.panel-button#panelActivities:active .workspace-dot',
        '.panel-button#panelActivities:checked .workspace-dot',
        '.panel-button#panelActivities:focus .workspace-dot',
    ];
    const hoverNodes = [
        '.panel-button:hover', '.panel-button:focus',
        '.panel-button.clock-display:hover .clock', '.panel-button.clock-display:focus .clock',
    ];
    const activeNodes = [
        '.panel-button.duvar-system-menu:active', '.panel-button:active',
        '.panel-button:checked', '.panel-button.weatherpanel-button.active',
        '.panel-button.clock-display:active .clock', '.panel-button.clock-display:checked .clock',
    ];
    const activeHoverNodes = [
        '.panel-button:active:hover', '.panel-button:checked:hover',
        '.panel-button.weatherpanel-button.active:hover',
        '.panel-button.clock-display:active:hover .clock',
        '.panel-button.clock-display:checked:hover .clock',
    ];
    const ovBaseNodes = [
        '.panel-button', '.panel-button.clock-display',
        '.panel-button.clock-display .clock', '.panel-button.clock-display StIcon',
        '.netSpeedLabel',
    ];

    return `${vBounds.join(', ')} { border-top-width: 2px${important}; border-bottom-width: 2px${important}; }\n` +
        `${joinScoped([scope], baseNodes)} { color: ${text}${important}; text-shadow: none${important}; icon-shadow: none${important}; ` +
        `background-color: transparent${important}; box-shadow: inset 0 0 0 100px transparent${important}; transition-duration: 150ms; }\n` +
        `${joinScoped([scope], dotNodes)} { background-color: ${text}${important}; }\n` +
        `${joinScoped([scope], hoverNodes)} { background-color: transparent${important}; color: ${text}${important}; ` +
        `box-shadow: inset 0 0 0 100px ${pillHover}${important}; text-shadow: none${important}; }\n` +
        `${joinScoped([scope], activeNodes)} { background-color: transparent${important}; color: ${text}${important}; ` +
        `box-shadow: inset 0 0 0 100px ${pillActive}${important}; text-shadow: none${important}; }\n` +
        `${joinScoped([scope], activeHoverNodes)} { background-color: transparent${important}; color: ${text}${important}; ` +
        `box-shadow: inset 0 0 0 100px ${pillActiveHover}${important}; text-shadow: none${important}; }\n` +
        `${clockReset(scope)} { background-color: transparent${important}; box-shadow: none${important}; }\n` +
        // Overview, lock screen, and login screen sit over darkened wallpaper: keep crisp
        // pill-free white ink with delicate frosted glass feedback rather than desktop pills.
        `${joinScoped(ovScopes, ovBaseNodes)} { color: #f5f5f5${important}; text-shadow: none${important}; icon-shadow: none${important}; ` +
        `background-color: transparent${important}; box-shadow: inset 0 0 0 100px transparent${important}; }\n` +
        `${joinScoped(ovScopes, dotNodes)} { background-color: #f5f5f5${important}; }\n` +
        `${joinScoped(ovScopes, hoverNodes)} { background-color: transparent${important}; color: #f5f5f5${important}; ` +
        `box-shadow: inset 0 0 0 100px rgba(255,255,255,0.14)${important}; }\n` +
        `${joinScoped(ovScopes, activeNodes)} { background-color: transparent${important}; color: #f5f5f5${important}; ` +
        `box-shadow: inset 0 0 0 100px rgba(255,255,255,0.22)${important}; }\n` +
        `${joinScoped(ovScopes, activeHoverNodes)} { background-color: transparent${important}; color: #f5f5f5${important}; ` +
        `box-shadow: inset 0 0 0 100px rgba(255,255,255,0.27)${important}; }\n` +
        `${ovScopes.map(clockReset).join(', ')} { background-color: transparent${important}; box-shadow: none${important}; }\n` +
        alertRule('screen-recording-indicator', [''], '#c01c28', true) +
        alertRule('screen-recording-indicator', [':hover', ':focus'], '#d61f2d') +
        alertRule('screen-recording-indicator', [':active', ':checked'], '#e02a37') +
        alertRule('screen-recording-indicator', [':active:hover', ':checked:hover'], '#e13340') +
        alertRule('screen-sharing-indicator', [''], '#ff7800', true) +
        alertRule('screen-sharing-indicator', [':hover', ':focus'], '#ff861a') +
        alertRule('screen-sharing-indicator', [':active', ':checked'], '#ff902e') +
        alertRule('screen-sharing-indicator', [':active:hover', ':checked:hover'], '#ff9638');
}

export function lightTextPanelMergeResetCss(inkClasses) {
    const positions = MERGE_POSITIONS;
    return inkClasses.map(cls => {
        const mergeNodes = positions.map(pos =>
            `.panel-light-text #panel.transparent-panel .panel-button.${cls}.${pos}`
        ).join(', ');
        const clockNodes = positions.flatMap(pos =>
            CLOCK_STATES.map(st => `.panel-light-text #panel.transparent-panel .panel-button.${cls}.clock-display.${pos}${st}`)
        ).join(', ');
        return `${mergeNodes} { border-left-width: 3px !important; border-right-width: 3px !important; border-radius: 999px !important; }\n` +
            `${clockNodes} { box-shadow: none !important; border: none !important; }\n`;
    }).join('');
}
