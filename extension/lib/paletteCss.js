import {
    capsuleAlphas, contrast, layers, mix, normalizePanelOptions,
    opticalProfile, rgba,
} from './paletteMath.js';

function panelButtonInkRules(tokens, dark, scopes, important = '', opts = {}) {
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
        const j = parts => scopes.flatMap(s => parts.map(p => `${s} ${p}`)).join(', ');
        const btn = `.panel-button.${cls}`;
        const hov = rgba(tint, hovA);
        const act = rgba(tint, actA);
        const actHov = rgba(tint, actHovA);
        const clockStates = ['', ':hover', ':focus', ':active', ':checked', ':active:hover', ':checked:hover']
            .map(st => `${btn}.clock-display${st}`);
        return `${j([btn, `${btn}.clock-display`, `${btn}.clock-display .clock`,
            `${btn} .clock`, `${btn} .system-status-icon`,
            `${btn} StIcon`, `${btn} .netSpeedLabel`])} { color: ${inkColor}${important}; text-shadow: none${important}; icon-shadow: none${important}; }\n` +
            `${j([`${btn}#panelActivities .workspace-dot`,
                `${btn}#panelActivities:active .workspace-dot`,
                `${btn}#panelActivities:checked .workspace-dot`,
                `${btn}#panelActivities:focus .workspace-dot`])} { background-color: ${inkColor}${important}; }\n` +
            `${j([`${btn}:hover`, `${btn}:focus`, `${btn}.clock-display:hover .clock`,
                `${btn}.clock-display:focus .clock`])} { background-color: transparent${important}; box-shadow: inset 0 0 0 100px ${hov}${important};
                    color: ${inkColor}${important}; }\n` +
            `${j([`${btn}.duvar-system-menu:active`, `${btn}:active`,
                `${btn}:checked`, `${btn}.weatherpanel-button.active`,
                `${btn}.clock-display:active .clock`, `${btn}.clock-display:checked .clock`])} { background-color: transparent${important};
                    box-shadow: inset 0 0 0 100px ${act}${important}; color: ${inkColor}${important}; }\n` +
            `${j([`${btn}:active:hover`, `${btn}:checked:hover`,
                `${btn}.weatherpanel-button.active:hover`,
                `${btn}.clock-display:active:hover .clock`,
                `${btn}.clock-display:checked:hover .clock`])} { background-color: transparent${important};
                    box-shadow: inset 0 0 0 100px ${actHov}${important}; color: ${inkColor}${important}; }\n` +
            `${j(clockStates)} { background-color: transparent${important}; box-shadow: none${important}; }\n`;
    };

    const buildPill = (cls, inkColor, baseHex, hovHex, actHex, baseA) => {
        const j = parts => scopes.flatMap(s => parts.map(p => `${s} ${p}`)).join(', ');
        const btn = `.panel-button.${cls}`;
        const base = rgba(baseHex, baseA);
        const hov = rgba(hovHex, Math.min(0.92, baseA + 0.09));
        const act = rgba(actHex, Math.min(0.95, baseA + 0.15));
        const actHov = rgba(actHex, Math.min(0.97, baseA + 0.19));
        const clockStates = ['', ':hover', ':focus', ':active', ':checked', ':active:hover', ':checked:hover']
            .map(st => `${btn}.clock-display${st}`);
        return `${j([btn, `${btn}.clock-display .clock`, `${btn}.clock-display StIcon`])} { background-color: transparent${important};
            color: ${inkColor}${important}; box-shadow: inset 0 0 0 100px ${base}${important}; text-shadow: none${important};
            icon-shadow: none${important}; transition-duration: 180ms; }\n` +
            `${j([`${btn} .system-status-icon`, `${btn} StIcon`, `${btn} .netSpeedLabel`])} { color: ${inkColor}${important};
                text-shadow: none${important}; icon-shadow: none${important};
                }\n` +
            `${j([`${btn}#panelActivities .workspace-dot`,
                `${btn}#panelActivities:active .workspace-dot`,
                `${btn}#panelActivities:checked .workspace-dot`,
                `${btn}#panelActivities:focus .workspace-dot`])} { background-color: ${inkColor}${important}; }\n` +
            `${j([`${btn}:hover`, `${btn}:focus`, `${btn}.clock-display:hover .clock`,
                `${btn}.clock-display:focus .clock`])} { background-color: transparent${important}; box-shadow: inset 0 0 0 100px ${hov}${important};
                    color: ${inkColor}${important}; }\n` +
            `${j([`${btn}.duvar-system-menu:active`, `${btn}:active`,
                `${btn}:checked`, `${btn}.weatherpanel-button.active`,
                `${btn}.clock-display:active .clock`, `${btn}.clock-display:checked .clock`])} { background-color: transparent${important};
                    box-shadow: inset 0 0 0 100px ${act}${important}; color: ${inkColor}${important}; }\n` +
            `${j([`${btn}:active:hover`, `${btn}:checked:hover`,
                `${btn}.weatherpanel-button.active:hover`,
                `${btn}.clock-display:active:hover .clock`,
                `${btn}.clock-display:checked:hover .clock`])} { background-color: transparent${important};
                    box-shadow: inset 0 0 0 100px ${actHov}${important}; color: ${inkColor}${important}; }\n` +
            `${j(clockStates)} { background-color: transparent${important}; box-shadow: none${important}; }\n`;
    };

    const allClasses = ['duvar-ink-light', 'duvar-ink-dark', 'duvar-ink-pill-light', 'duvar-ink-pill-dark'];
    const ovStates = [':overview', '.unlock-screen', '.login-screen'];
    const ovScopes = scopes.flatMap(s => ovStates.map(st => `${s}${st}`));
    const ovReset = allClasses.map(cls => {
        const j = parts => ovScopes.flatMap(s => parts.map(p => `${s} ${p}`)).join(', ');
        const btn = `.panel-button.${cls}`;
        return `${j([btn, `${btn}.clock-display`, `${btn}.clock-display .clock`,
            `${btn} .system-status-icon`, `${btn} StIcon`,
            `${btn} .netSpeedLabel`])} { color: #f5f5f5${important}; background-color: transparent${important};
                box-shadow: inset 0 0 0 100px transparent${important}; text-shadow: none${important}; icon-shadow: none${important}; }\n` +
            `${j([`${btn}#panelActivities .workspace-dot`])} { background-color: #f5f5f5${important}; }\n` +
            `${j([`${btn}:hover`, `${btn}:focus`, `${btn}.clock-display:hover .clock`,
                `${btn}.clock-display:focus .clock`])} { box-shadow: inset 0 0 0 100px rgba(255,255,255,0.14)${important}; color: #f5f5f5${important}; }\n` +
            `${j([`${btn}.duvar-system-menu:active`, `${btn}:active`,
                `${btn}:checked`, `${btn}.weatherpanel-button.active`,
                `${btn}.clock-display:active .clock`, `${btn}.clock-display:checked .clock`])} {
                    box-shadow: inset 0 0 0 100px rgba(255,255,255,0.22)${important}; color: #f5f5f5${important}; }\n` +
            `${j([`${btn}.clock-display`, `${btn}.clock-display:hover`,
                `${btn}.clock-display:active`, `${btn}.clock-display:checked`])} { box-shadow: none${important}; }\n`;
    }).join('');

    return buildPlain('duvar-ink-light', lightInk, lightTint, .15, .24, .30) +
        buildPlain('duvar-ink-dark', darkInk, darkTint, .11, .18, .23) +
        buildPill('duvar-ink-pill-light', darkInk, lightGlass, lightGlassHover, lightGlassActive, lightAlpha) +
        buildPill('duvar-ink-pill-dark', lightInk, darkGlass, darkGlassHover, darkGlassActive, darkAlpha) +
        ovReset;
}

function toggleCss(scopes, fill, fg, important = '') {
    const toggles = scopes.flatMap(scope =>
        ['.quick-toggle', '.quick-toggle-has-menu .quick-toggle-menu-button'].map(node => `${scope}${node}`));
    const rule = (state, body) => `${toggles.map(node => `${node}${state}`).join(', ')} { ${body} }\n`;
    const active = mix(fill, fg, contrast(mix(fill, fg, .08), fg) >= 4.5 ? .08 : 0);
    const pressed = mix(fill, fg, contrast(mix(fill, fg, .14), fg) >= 4.5 ? .14 : 0);
    const rim = rgba(fg, .14);
    return rule(':checked', `background-color: ${fill}${important}; color: ${fg}${important}; border-color: transparent${important};
        box-shadow: inset 0 0 0 1px ${rim}${important};`) +
        rule(':checked:hover', `background-color: ${active}${important}; color: ${fg}${important}; box-shadow: inset 0 0 0 1px ${rim}${important};`) +
        rule(':checked:active', `background-color: ${pressed}${important}; color: ${fg}${important}; box-shadow: inset 0 0 0 1px ${rim}${important};`) +
        rule(':checked:focus', `box-shadow: inset 0 0 0 2px ${fg}${important};`);
}

function menuRoles(tokens, dark, roots = [''], priority = '', bmsOverride = false, optical = null) {
    const {text} = tokens;
    const {popover, card, control, hover, pressed, accentBg, accentFg, secondary, border, focus} = layers(tokens, dark);
    const opt = optical ?? opticalProfile(tokens, dark);
    const quick = roots.map(root => `${root}.quick-settings `);
    const rule = (scopes, nodes, style, imp = priority) => `${scopes.flatMap(scope => nodes.map(node => `${scope}${node}`)).join(', ')} { ${
        Object.entries(style).map(([key, value]) => `${key}: ${value}${imp};`).join(' ')} }\n`;
    const fill = color => ({'background-color': color, color: text});
    const ring = color => ({'box-shadow': `inset 0 0 0 2px ${color}`});
    const buttons = ['.quick-toggle', '.quick-toggle-has-menu .quick-toggle-menu-button',
        '.quick-slider .icon-button', '.quick-slider .button', '.quick-settings-system-item .icon-button'];
    const cards = ['.world-clocks-button', '.weather-button', '.events-button'];
    const btnA = opt.controlAlpha;
    const cardA = opt.cardAlpha;
    const btnBase = bmsOverride ? rgba(control, btnA) : control;
    const btnHover = bmsOverride ? rgba(hover, Math.min(0.92, btnA + 0.16)) : hover;
    const btnActive = bmsOverride ? rgba(pressed, Math.min(0.96, btnA + 0.24)) : pressed;
    const cardBase = bmsOverride ? rgba(card, Math.max(0.46, cardA - 0.06)) : card;
    const cardHover = bmsOverride ? rgba(hover, Math.min(0.90, cardA + 0.12)) : hover;
    const cardActive = bmsOverride ? rgba(pressed, Math.min(0.94, cardA + 0.20)) : pressed;
    const softEdge = `inset 0 0 0 1px ${rgba(text, dark ? .07 : .08)}`;
    const hoverEdge = `inset 0 0 0 1px ${rgba(text, dark ? .11 : .12)}`;
    const interactive = (scopes, nodes, base, hov, act) =>
        rule(scopes, nodes, {...fill(base), 'border-color': 'transparent', 'box-shadow': softEdge, 'transition-duration': '180ms'}) +
        rule(scopes, nodes.map(node => `${node}:hover`), {...fill(hov), 'box-shadow': hoverEdge}) +
        rule(scopes, nodes.map(node => `${node}:active`), {...fill(act), 'box-shadow': hoverEdge}) +
        rule(scopes, nodes.map(node => `${node}:focus`), ring(focus), ' !important');
    const divider = bmsOverride ? rgba(text, .12) : border;
    const track = bmsOverride ? rgba(text, dark ? .20 : .18) : mix(popover, text, dark ? .20 : .18);
    const labelScope = bmsOverride ? ['.quick-settings '] : quick;
    const labels =
        rule(labelScope, buttons.map(node => `${node}:insensitive`), {color: secondary}) +
        rule(labelScope, ['.avatar-realname-label', '.quick-toggle .title', '.quick-toggle-menu .header .title'], {color: 'inherit'}) +
        rule(labelScope, ['.avatar-username-label', '.avatar-username-label.with-real-name',
            '.quick-toggle .subtitle', '.quick-toggle-menu .header .subtitle'], {color: secondary}) +
        rule(labelScope, ['.quick-toggle:checked .subtitle'], {color: accentFg}) +
        rule(labelScope, ['.avatar-picture'], {'border-color': divider});
    return interactive(quick, buttons, btnBase, btnHover, btnActive) +
        rule(quick, ['.avatar-button.no-bg', '.avatar-button.no-bg:hover', '.avatar-button.no-bg:active'],
            {'background-color': 'transparent', 'box-shadow': 'none'}) +
        interactive(roots, cards, cardBase, cardHover, cardActive) +
        labels +
        rule(quick, ['.quick-toggle-separator'], {'background-color': divider}) +
        rule(quick, ['.quick-toggle-has-menu:checked .quick-toggle-separator'],
            {'background-color': mix(accentBg, accentFg, .28)}) +
        rule(quick, ['.slider'], {color: focus, '-barlevel-active-background-color': focus,
            '-barlevel-background-color': track}) +
        rule(quick, ['.quick-slider .slider-bin:focus'], ring(focus), ' !important') +
        toggleCss(quick, accentBg, accentFg, priority);
}

function panelScopeRule(prefixes, inkColor, hoverPill, activePill, activeHoverPill, {
    important = ' !important',
    textShadow = 'none',
    iconShadow = 'none',
} = {}) {
    const j = parts => prefixes.flatMap(p => parts.map(part => `${p} ${part}`)).join(', ');
    const clockStates = ['', ':hover', ':focus', ':active', ':checked', ':active:hover', ':checked:hover']
        .map(s => `.panel-button.clock-display${s}`);
    return `${j(['.panel-button', '.panel-button.clock-display',
        '.panel-button.clock-display .clock', '.panel-button.clock-display StIcon',
        '.netSpeedLabel'])} { color: ${inkColor}${important}; text-shadow: ${textShadow}${important}; icon-shadow: ${iconShadow}${important}; }\n` +
        `${j(['.panel-button#panelActivities .workspace-dot',
            '.panel-button#panelActivities:active .workspace-dot',
            '.panel-button#panelActivities:checked .workspace-dot',
            '.panel-button#panelActivities:focus .workspace-dot'])} { background-color: ${inkColor}${important}; }\n` +
        `${j(['.panel-button:hover', '.panel-button:focus',
            '.panel-button.clock-display:hover .clock', '.panel-button.clock-display:focus .clock'])} { background-color: transparent${important};
                box-shadow: inset 0 0 0 100px ${hoverPill}${important}; color: ${inkColor}${important}; }\n` +
        `${j(['.panel-button.duvar-system-menu:active', '.panel-button:active',
            '.panel-button:checked', '.panel-button.weatherpanel-button.active',
            '.panel-button.clock-display:active .clock', '.panel-button.clock-display:checked .clock'])} { background-color: transparent${important};
                box-shadow: inset 0 0 0 100px ${activePill}${important}; color: ${inkColor}${important}; }\n` +
        `${j(['.panel-button:active:hover', '.panel-button:checked:hover',
            '.panel-button.weatherpanel-button.active:hover',
            '.panel-button.clock-display:active:hover .clock',
            '.panel-button.clock-display:checked:hover .clock'])} { background-color: transparent${important};
                box-shadow: inset 0 0 0 100px ${activeHoverPill}${important}; color: ${inkColor}${important}; }\n` +
        `${j(clockStates)} { background-color: transparent${important}; box-shadow: none${important}; }\n`;
}

export function shellCss(tokens, dark, opts = {}) {
    const panelOpts = normalizePanelOptions(opts);
    const {text, accent} = tokens;
    const {popover, card, control, hover, pressed, selected, panel, accentBg, accentFg, focus, secondary} = layers(tokens, dark);
    const opt = opticalProfile(tokens, dark);
    const hairline = rgba(text, dark ? .09 : .10);
    const softEdge = `inset 0 0 0 1px ${rgba(text, dark ? .07 : .08)}`;
    const entryFocusBg = mix(control, accent, dark ? .08 : .06);
    const entries = [
        '.popup-menu StEntry', '.modal-dialog StEntry', '.prompt-dialog StEntry',
        '.run-dialog StEntry', '.clipboard-dialog StEntry', '.search-entry',
        '.app-folder-dialog .folder-name-container .folder-name-entry',
    ];
    const entryHints = [
        'StEntry StLabel.hint-text',
        ...entries.map(s => `${s} StLabel.hint-text`),
    ];
    const entryIcons = [
        ...entries.map(s => `${s} StIcon`),
        'StEntry StIcon.peek-password',
        '.search-entry .search-entry-icon',
    ];
    const popupButtons = [
        '.popup-menu .button', '.popup-menu .icon-button',
        '.message-list .message-list-clear-button.button', '.notification-button',
        '.message .message-header .message-expand-button', '.message .message-header .message-close-button',
        '.message-notification-group .message-collapse-button',
        '.modal-dialog .button', '.modal-dialog .modal-dialog-button-box .modal-dialog-button',
        '.background-app-item .icon-button',
        '.screenshot-ui-type-button', '.screenshot-ui-show-pointer-button', '.screenshot-ui-close-button',
    ];
    const flatButtons = [
        '.calendar .calendar-day-heading', '.calendar .calendar-day',
        '.calendar .calendar-month-header .calendar-month-label',
        '.calendar .calendar-month-header .pager-button',
        '.datemenu-today-button', '.popup-menu .icon-button.flat', '.popup-menu .button.flat',
    ];
    const mutedLabels = [
        '.message .message-header', '.message .message-header .message-header-content .event-time',
        '.message .message-time', '.message .message-source-title', '.message-list .message-list-placeholder',
        '.message .message-secondary-bin',
        '.events-button .events-box .events-title', '.events-button .events-box .events-list .event-box .event-time',
        '.events-button .events-box .events-list .event-placeholder',
        '.world-clocks-button .world-clocks-header', '.world-clocks-button .world-clocks-grid .world-clocks-timezone',
        '.weather-button .weather-box .weather-header-box .weather-header',
        '.device-subtitle', '.background-app-item .subtitle',
        '.prompt-dialog .prompt-dialog-description', '.message-dialog-content .message-dialog-description',
        '.run-dialog .run-dialog-description',
        '.dialog-list .dialog-list-box .dialog-list-item .dialog-list-item-description',
    ];
    // Transparent-panel extensions (with or without Blur My Shell) sit directly over the wallpaper.
    const transparentPanelSelectors = [
        '#panel.transparent-panel', '#panel.transparent-top-bar', '#panel.panel-transparency',
    ];
    const capsuleDesktopScope = ['#panel.duvar-panel-capsule'];
    const scrimRule = `#panel.duvar-panel-scrim { background-color: transparent; background-gradient-direction: vertical;
        background-gradient-start: ${rgba(opt.gradientBase,
        Math.min(0.66, opt.gradientAlpha))}; background-gradient-end: ${rgba(opt.gradientBase,
    0)}; }\n` +
        `#panel.duvar-panel-scrim:overview, #panel.duvar-panel-scrim.unlock-screen,
            #panel.duvar-panel-scrim.login-screen { background-color: transparent;
            background-gradient-start: transparent; background-gradient-end: transparent;
            }\n`;
    const warningInk = dark ? '#f6c244' : '#8f6200';
    // GNOME Shell 51 keeps gnome-shell-dark.css as default_stylesheet when
    // color-scheme is "default". Style popup/calendar/dialog/entry roles directly so
    // light mode stays clean without importing the full 198 KB light sheet.
    return `#panel { background-color: ${panel}; }\n#panel:overview, #panel.unlock-screen, #panel.login-screen { background-color: transparent; }\n` +
        panelStates(tokens, dark) +
        (opt.hasOptical
            ? panelScopeRule(transparentPanelSelectors, opt.topInk, opt.topPillHover, opt.topPillActive, opt.topPillActiveHover, {
                important: '', textShadow: 'none', iconShadow: 'none',
            })
            : '') +
        panelButtonInkRules(tokens, dark, [...transparentPanelSelectors, ...capsuleDesktopScope], '', panelOpts) +
        scrimRule +
        `.popup-menu, .popup-inactive-menu-item, .background-app-item.popup-inactive-menu-item { color: ${text}; }\n` +
        `.popup-menu .popup-ornament { color: ${accent}; }\n` +
        `.popup-menu-content, .candidate-popup-content, .quick-settings,
            .quick-toggle-menu, .modal-dialog, .run-dialog, .clipboard-dialog,
            .osd-window, .resize-popup, .switcher-list, .workspace-switcher,
            .screenshot-ui-panel, .notification-banner, .app-folder-dialog { background-color: ${popover};
            color: ${text}; border-color: ${hairline}; }\n` +
        `.app-folder-dialog .folder-name-container .folder-name-label,
            .app-folder-dialog .folder-name-container .folder-name-entry,
            .osd-window, .osd-window StLabel, .osd-window StIcon,
            .switcher-list, .switcher-list .item-box, .workspace-switcher,
            .screenshot-ui-panel, .candidate-popup-content, .candidate-box,
            .candidate-page-button, .polkit-dialog-user-layout .polkit-dialog-user-label,
            .message-dialog-content .message-dialog-title, .dialog-list .dialog-list-title,
            .dialog-list .dialog-list-box .dialog-list-item, .message .message-title,
            .message .message-body { color: ${text}; }\n` +
        `.polkit-dialog-user-layout .polkit-dialog-user-root-label { color: ${warningInk}; }\n` +
        `.switcher-list .item-box:selected, .switcher-list .item-box:hover,
            .candidate-box:selected, .candidate-box:hover { background-color: ${selected};
            color: ${text}; }\n` +
        `.prompt-dialog .prompt-dialog-null-label { background-color: transparent; }\n` +
        `.prompt-dialog .prompt-dialog-info-label { background-color: ${rgba(text, dark ? .09 : .07)}; color: ${text}; }\n` +
        `.prompt-dialog .prompt-dialog-error-label, .end-session-dialog .end-session-dialog-battery-warning,
            .end-session-dialog .dialog-list-title { background-color: rgba(205,147,9,0.14);
            color: ${warningInk}; }\n` +
        `.osd-window .level { color: ${focus}; -barlevel-active-background-color: ${focus};
            -barlevel-background-color: ${rgba(text, dark ? .20 : .18)};
            }\n` +
        `.popup-menu .slider { color: ${focus}; -barlevel-active-background-color: ${focus};
            -barlevel-background-color: ${rgba(text, dark ? .20 : .18)};
            }\n` +
        `.popup-sub-menu { background-color: ${mix(popover, text, dark ? .05 : .045)}; }\n` +
        `.popup-menu-item, .popup-sub-menu .popup-menu-item { transition-duration: 160ms; }\n` +
        `.popup-menu-item:hover, .popup-menu-item:selected, .popup-menu-item:checked,
            .popup-menu-item:focus, .popup-sub-menu .popup-menu-item:hover,
            .popup-sub-menu .popup-menu-item:selected, .popup-sub-menu .popup-menu-item:checked,
            .popup-sub-menu .popup-menu-item:focus { background-color: ${hover};
            color: ${text}; }\n` +
        `.popup-menu-item:active, .popup-sub-menu .popup-menu-item:active { background-color: ${pressed}; color: ${text}; }\n` +
        `.popup-menu-item:insensitive, .popup-sub-menu .popup-menu-item:insensitive { color: ${secondary}; }\n` +
        `.popup-separator-menu-item .popup-separator-menu-item-separator,
            .popup-sub-menu .popup-separator-menu-item .popup-separator-menu-item-separator { background-color: ${rgba(text, .11)};
            }\n` +
        `.message-list { border-color: ${rgba(text, .11)}; }\n` +
        `.message { background-color: ${card}; color: ${text}; border-color: transparent; box-shadow: ${softEdge}; transition-duration: 180ms; }\n` +
        `.message:second-in-stack { background-color: ${mix(card, popover, .35)}; }\n` +
        `.message:lower-in-stack { background-color: ${mix(card, popover, .65)}; }\n` +
        `.message:hover, .message:focus { background-color: ${hover}; color: ${text}; }\n` +
        `.message:active { background-color: ${pressed}; color: ${text}; }\n` +
        `.message .message-box .message-icon.message-themed-icon { background-color: ${rgba(text, .08)}; }\n` +
        `.message-media-control { color: ${text}; transition-duration: 160ms; }\n` +
        `.message-media-control:hover { background-color: ${hover}; color: ${text}; }\n` +
        `.message-media-control:active { background-color: ${pressed}; color: ${text}; }\n` +
        `.message-media-control:insensitive { color: ${secondary}; }\n` +
        `${mutedLabels.join(', ')} { color: ${secondary}; }\n` +
        `.world-clocks-button .world-clocks-header.no-world-clocks,
            .weather-button .weather-box .weather-header-box .weather-header.no-location { color: ${text};
            }\n` +
        `${popupButtons.join(', ')} { background-color: ${control};
            color: ${text}; border-color: transparent; box-shadow: ${softEdge};
            transition-duration: 180ms; }\n` +
        `${popupButtons.map(s => `${s}:hover`).join(', ')} { background-color: ${hover}; color: ${text}; }\n` +
        `${popupButtons.map(s => `${s}:active`).join(', ')} { background-color: ${pressed}; color: ${text}; }\n` +
        `${popupButtons.map(s => `${s}:focus`).join(', ')} { background-color: ${hover};
            color: ${text}; box-shadow: inset 0 0 0 2px ${focus} !important;
            }\n` +
        `${popupButtons.map(s => `${s}:checked`).join(', ')} { background-color: ${accentBg}; color: ${accentFg}; }\n` +
        `${popupButtons.map(s => `${s}:insensitive`).join(', ')} { color: ${secondary}; background-color: ${rgba(control, .55)}; }\n` +
        `${flatButtons.join(', ')} { background-color: transparent; color: ${text}; transition-duration: 160ms; }\n` +
        `.calendar .calendar-month-header .calendar-month-label { color: ${text} !important; }\n` +
        `.calendar .calendar-day-heading, .calendar .calendar-day.calendar-weekend, .datemenu-today-button .day-label { color: ${secondary}; }\n` +
        `.calendar .calendar-day.calendar-other-month, .calendar .calendar-day.calendar-other-month.calendar-weekend { color: ${rgba(text, .45)}; }\n` +
        `.calendar .calendar-week-number { background-color: ${rgba(text, .10)}; color: ${secondary}; }\n` +
        `.datemenu-today-button .date-label { color: ${text}; }\n` +
        `.calendar .calendar-day:hover, .calendar .calendar-month-header .pager-button:hover,
            .datemenu-today-button:hover, .popup-menu .icon-button.flat:hover,
            .popup-menu .button.flat:hover { background-color: ${hover};
            color: ${text}; }\n` +
        `.calendar .calendar-day:active, .calendar .calendar-month-header .pager-button:active,
            .datemenu-today-button:active, .popup-menu .icon-button.flat:active,
            .popup-menu .button.flat:active { background-color: ${pressed};
            color: ${text}; }\n` +
        `.calendar .calendar-day:insensitive, .calendar .calendar-month-header .pager-button:insensitive,
            .datemenu-today-button:insensitive { color: ${secondary};
            background-color: transparent; }\n` +
        `.calendar .calendar-day:selected, .app-well-app:focus .overview-icon,
            .search-provider-icon:focus { background-color: ${selected};
            color: ${text}; }\n` +
        `.calendar .calendar-day.calendar-today { background-color: ${accentBg}; color: ${accentFg} !important; }\n` +
        `.calendar .calendar-day.calendar-today:hover { background-color: ${mix(accentBg, accentFg, .10)}; color: ${accentFg} !important; }\n` +
        `.calendar .calendar-day.calendar-day-with-events {
            background-image: url("resource:///org/gnome/shell/theme/calendar-today${dark ? '' : '-light'}.svg"); }\n` +
        `.calendar .calendar-day.calendar-today.calendar-day-with-events {
            background-image: url("resource:///org/gnome/shell/theme/calendar-today${accentFg === '#191919' ? '-light' : ''}.svg") !important; }\n` +
        // Cover all Shell entries (Polkit password, Run dialog, Popups, Search, App Folders)
        // including hover, focus, insensitive, placeholder hint-text and peek-password icons.
        `${entries.join(', ')} { background-color: ${control};
            color: ${text}; border-color: ${rgba(text, .14)}; selection-background-color: ${accentBg};
            selected-color: ${accentFg}; transition-duration: 180ms;
            }\n` +
        `${entries.map(s => `${s}:hover`).join(', ')} { background-color: ${hover}; color: ${text}; }\n` +
        `${entries.map(s => `${s}:focus`).join(', ')} { background-color: ${entryFocusBg};
            color: ${text}; border-color: ${focus}; box-shadow: inset 0 0 0 2px ${focus} !important;
            }\n` +
        `${entries.map(s => `${s}:insensitive`).join(', ')} { background-color: ${rgba(control, .60)}; color: ${secondary}; }\n` +
        `${entryHints.join(', ')} { color: ${secondary} !important; }\n` +
        `${entryIcons.join(', ')} { color: ${secondary}; }\n` +
        `${entryIcons.map(s => `${s}:hover`).join(', ')} { color: ${text}; }\n` +
        `.popup-menu .toggle-switch, .modal-dialog .toggle-switch { background: ${rgba(text, .16)}; color: ${text}; transition-duration: 180ms; }\n` +
        `.popup-menu .toggle-switch:hover, .modal-dialog .toggle-switch:hover { background: ${rgba(text, .22)}; }\n` +
        `.popup-menu .toggle-switch:checked, .modal-dialog .toggle-switch:checked { background: ${accentBg}; color: ${accentFg}; }\n` +
        `.popup-menu .toggle-switch .handle, .modal-dialog .toggle-switch .handle { background: #ffffff; }\n` +
        `.popup-menu .check-box StIcon, .modal-dialog .check-box StIcon { border-color: ${rgba(text, .20)}; color: ${text}; }\n` +
        `.popup-menu .check-box:checked StIcon, .modal-dialog .check-box:checked StIcon { background-color: ${accentBg};
            border-color: ${accentBg}; color: ${accentFg}; }\n` +
        `.popup-menu StScrollBar > .vhandle, .popup-menu StScrollBar > .hhandle { background-color: ${rgba(text, .28)}; }\n` +
        `.popup-menu StScrollBar > .vhandle:hover, .popup-menu StScrollBar > .hhandle:hover { background-color: ${rgba(text, .42)}; }\n` +
        `.popup-menu-item:focus, .calendar .calendar-day:focus,
            .message:focus, .modal-dialog .button:focus, .search-entry:focus { box-shadow: inset 0 0 0 2px ${focus} !important;
            }\n` +
        `.popup-menu-item.popup-inactive-menu-item, .popup-menu-item.popup-inactive-menu-item:hover,
            .popup-menu-item.popup-inactive-menu-item:selected,
            .popup-menu-item.popup-inactive-menu-item:checked,
            .popup-menu-item.popup-inactive-menu-item:focus, .popup-menu-item.popup-inactive-menu-item:active,
            .popup-sub-menu .popup-menu-item.popup-inactive-menu-item,
            .popup-sub-menu .popup-menu-item.popup-inactive-menu-item:hover,
            .popup-sub-menu .popup-menu-item.popup-inactive-menu-item:selected,
            .popup-sub-menu .popup-menu-item.popup-inactive-menu-item:checked,
            .popup-sub-menu .popup-menu-item.popup-inactive-menu-item:focus,
            .popup-sub-menu .popup-menu-item.popup-inactive-menu-item:active { background-color: transparent !important;
            box-shadow: none !important; }\n` +
        menuRoles(tokens, dark, [''], '', false, opt);
}

function panelStates(tokens, dark, scope = '#panel', important = '') {
    // Use GNOME Shell's inset box-shadow pill model uniformly across hover and
    // active states so panel buttons keep identical geometry and a translucent,
    // theme-harmonized glass feel without opaque jumps or hitbox shrinking.
    const {text, accent} = tokens;
    const pillTint = dark ? mix('#ffffff', accent, .22) : mix('#191919', accent, .24);
    const pillHover = rgba(pillTint, dark ? .14 : .10);
    const pillActive = rgba(pillTint, dark ? .23 : .17);
    const pillActiveHover = rgba(pillTint, dark ? .28 : .22);
    const ovScopes = [':overview', '.unlock-screen', '.login-screen'].map(state => `${scope}${state}`);
    const ovJoin = parts => ovScopes.flatMap(o => parts.map(part => `${o} ${part}`)).join(', ');
    const clockReset = prefix => ['', ':hover', ':focus', ':active', ':checked', ':active:hover', ':checked:hover']
        .map(state => `${prefix} .panel-button.clock-display${state}`).join(', ');
    const alerts = [scope, ...ovScopes];
    const alertRule = (cls, states, color, bgZero = false) =>
        `${alerts.flatMap(p => states.map(s => `${p} .panel-button.${cls}${s}`)).join(', ')} { ` +
        `${bgZero ? `background-color: transparent${important}; ` : ''}box-shadow: inset 0 0 0 100px ${color}${important};
            color: #ffffff${important}; }\n`;
    return `${scope} .panel-button, ${scope} .panel-button.clock-display,
        ${scope} .panel-button.clock-display .clock, ${scope} .netSpeedLabel { color: ${text}${important}; text-shadow: none${important};
            icon-shadow: none${important}; background-color: transparent${important}; box-shadow: inset 0 0 0 100px transparent${important};
            transition-duration: 150ms; }\n` +
        `${scope} .panel-button#panelActivities .workspace-dot,
            ${scope} .panel-button#panelActivities:active .workspace-dot,
            ${scope} .panel-button#panelActivities:checked .workspace-dot,
            ${scope} .panel-button#panelActivities:focus .workspace-dot { background-color: ${text}${important};
            }\n` +
        `${scope} .panel-button:hover, ${scope} .panel-button:focus,
            ${scope} .panel-button.clock-display:hover .clock,
            ${scope} .panel-button.clock-display:focus .clock { background-color: transparent${important};
            color: ${text}${important}; box-shadow: inset 0 0 0 100px ${pillHover}${important};
            text-shadow: none${important}; }\n` +
        `${scope} .panel-button.duvar-system-menu:active, ${scope} .panel-button:active,
            ${scope} .panel-button:checked, ${scope} .panel-button.weatherpanel-button.active,
            ${scope} .panel-button.clock-display:active .clock,
            ${scope} .panel-button.clock-display:checked .clock { background-color: transparent${important};
            color: ${text}${important}; box-shadow: inset 0 0 0 100px ${pillActive}${important};
            text-shadow: none${important}; }\n` +
        `${scope} .panel-button:active:hover, ${scope} .panel-button:checked:hover,
            ${scope} .panel-button.weatherpanel-button.active:hover,
            ${scope} .panel-button.clock-display:active:hover .clock,
            ${scope} .panel-button.clock-display:checked:hover .clock { background-color: transparent${important};
            color: ${text}${important}; box-shadow: inset 0 0 0 100px ${pillActiveHover}${important};
            text-shadow: none${important}; }\n` +
        `${clockReset(scope)} { background-color: transparent${important}; box-shadow: none${important}; }\n` +
        // Overview, lock screen, and login screen sit over darkened wallpaper: keep crisp
        // pill-free white ink with delicate frosted glass feedback rather than desktop pills.
        `${ovJoin(['.panel-button', '.panel-button.clock-display',
            '.panel-button.clock-display .clock', '.panel-button.clock-display StIcon',
            '.netSpeedLabel'])} { color: #f5f5f5${important}; text-shadow: none${important}; icon-shadow: none${important};
                background-color: transparent${important}; box-shadow: inset 0 0 0 100px transparent${important}; }\n` +
        `${ovJoin(['.panel-button#panelActivities .workspace-dot',
            '.panel-button#panelActivities:active .workspace-dot',
            '.panel-button#panelActivities:checked .workspace-dot',
            '.panel-button#panelActivities:focus .workspace-dot'])} { background-color: #f5f5f5${important}; }\n` +
        `${ovJoin(['.panel-button:hover', '.panel-button:focus',
            '.panel-button.clock-display:hover .clock', '.panel-button.clock-display:focus .clock'])} { background-color: transparent${important};
                color: #f5f5f5${important}; box-shadow: inset 0 0 0 100px rgba(255,255,255,0.14)${important}; }\n` +
        `${ovJoin(['.panel-button.duvar-system-menu:active',
            '.panel-button:active', '.panel-button:checked',
            '.panel-button.weatherpanel-button.active', '.panel-button.clock-display:active .clock',
            '.panel-button.clock-display:checked .clock'])} { background-color: transparent${important}; color: #f5f5f5${important};
                box-shadow: inset 0 0 0 100px rgba(255,255,255,0.22)${important}; }\n` +
        `${ovJoin(['.panel-button:active:hover', '.panel-button:checked:hover',
            '.panel-button.weatherpanel-button.active:hover',
            '.panel-button.clock-display:active:hover .clock',
            '.panel-button.clock-display:checked:hover .clock'])} { background-color: transparent${important}; color: #f5f5f5${important};
                box-shadow: inset 0 0 0 100px rgba(255,255,255,0.27)${important}; }\n` +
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

export function blurAccentCss(tokens, dark, opts = {}) {
    const panelOpts = normalizePanelOptions(opts);
    const {text} = tokens;
    const {popover, card, control, hover, pressed, selected, panel: panelColor, accentBg, accentFg, focus, secondary} = layers(tokens, dark);
    const opt = opticalProfile(tokens, dark);
    const pill = rgba(panelColor, opt.contrastedPillAlpha);
    const pillHover = rgba(hover, Math.min(0.94, opt.contrastedPillAlpha + 0.08));
    const pillActive = rgba(pressed, Math.min(0.96, opt.contrastedPillAlpha + 0.14));
    const pillActiveHover = rgba(pressed, Math.min(0.98, opt.contrastedPillAlpha + 0.18));
    const hairline = rgba(text, dark ? .09 : .10);
    const panelTint = dark
        // In dark mode leave explicit #panel.light-panel free for BMS's Light style.
        ? `#panel.dark-panel { background-color: ${rgba(panelColor, opt.panelBgAlpha)} !important; }\n`
        // On GNOME Shell 51 "default", BMS Auto emits .dark-panel; tint both light and auto-dark panels.
        : `#panel.light-panel, #panel.dark-panel { background-color: ${rgba(panelColor, opt.panelBgAlpha)} !important; }\n`;
    const explicitLightPanelInDark = dark
        ? panelScopeRule(['#panel.light-panel', '#panel.light-panel:overview'], '#191919',
            'rgba(0,0,0,0.10)', 'rgba(0,0,0,0.17)', 'rgba(0,0,0,0.22)')
        : panelScopeRule(['#panel.light-panel:overview', '#panel.dark-panel:overview'], text,
            'rgba(0,0,0,0.10)', 'rgba(0,0,0,0.17)', 'rgba(0,0,0,0.22)');
    // Transparent and gradient panels show raw wallpaper behind panel text: adapt ink
    // per panel item (via duvar-ink-*) and fall back to strip-level ink without touching
    // .transparent-panel's transparent background or using fuzzy text-shadow halos.
    const transparentScopes = ['#panel.transparent-panel', '#panel.gradient-panel', '#panel.gradient-panel-reverse'];
    const capsuleScopes = ['#panel.duvar-panel-capsule', ...transparentScopes];
    const adaptiveTransparentPanel =
        (opt.hasOptical
            ? panelScopeRule(
                transparentScopes,
                opt.topInk, opt.topPillHover, opt.topPillActive, opt.topPillActiveHover,
                {textShadow: 'none', iconShadow: 'none'})
            : '') +
        panelButtonInkRules(tokens, dark, capsuleScopes, ' !important', panelOpts) +
        `#panel.duvar-panel-scrim { background-color: transparent !important;
            background-gradient-direction: vertical !important;
            background-gradient-start: ${rgba(opt.gradientBase, Math.min(0.66, opt.gradientAlpha))} !important;
            background-gradient-end: ${rgba(opt.gradientBase, 0)} !important;
            }\n` +
        `#panel.duvar-panel-scrim:overview, #panel.duvar-panel-scrim.unlock-screen,
            #panel.duvar-panel-scrim.login-screen { background-color: transparent !important;
            background-gradient-start: transparent !important;
            background-gradient-end: transparent !important; }\n`;
    const lightTextOverrideClasses = ['duvar-ink-light', 'duvar-ink-dark', 'duvar-ink-pill-light', 'duvar-ink-pill-dark'];
    const lightTextPerButton = lightTextOverrideClasses.map(cls =>
        `.panel-light-text #panel.transparent-panel .panel-button.${cls},
            .panel-light-text #panel.transparent-panel .panel-button.${cls} .clock,
            .panel-light-text #panel.transparent-panel .panel-button.${cls} .system-status-icon,
            .panel-light-text #panel.transparent-panel .panel-button.${cls} StIcon { color: #f6f5f4 !important;
            box-shadow: inset 0 0 0 100px transparent !important;
            }\n` +
        `.panel-light-text #panel.transparent-panel .panel-button.${cls}#panelActivities .workspace-dot { background-color: #f6f5f4 !important; }\n`
    ).join('');
    const lightTextDarkPanel = dark ? '' :
        `.panel-light-text #panel.dark-panel { background-color: rgba(30,30,33,0.50) !important; }\n` +
        `.panel-light-text #panel.gradient-panel { background-color: transparent !important;
            background-gradient-direction: vertical !important;
            background-gradient-start: rgba(0,0,0,0.48) !important;
            background-gradient-end: rgba(0,0,0,0) !important;
            }\n` +
        `.panel-light-text #panel.gradient-panel-reverse { background-color: transparent !important;
            background-gradient-direction: vertical !important;
            background-gradient-start: rgba(0,0,0,0) !important;
            background-gradient-end: rgba(0,0,0,0.48) !important;
            }\n`;
    // Preserve BMS blur, glass translucency, gradient fade-to-0, overview blur, and explicit panel styles.
    // St/libcroco does not support :not(), so cascade order separates desktop, transparent, contrasted, and BMS override modes.
    const alertScopes = [
        '#panel.transparent-panel', '#panel.gradient-panel', '#panel.gradient-panel-reverse',
        '#panel.duvar-panel-capsule', '#panel.duvar-panel-scrim',
        '#panel.contrasted-panel', '#panel.light-panel', '#panel.light-panel:overview',
        '#panel.dark-panel:overview', '.panel-light-text #panel', '.bms-panel-overview-light-theme #panel:overview',
    ];
    const panel =
        panelTint +
        `#panel.gradient-panel { background-color: transparent !important;
            background-gradient-direction: vertical !important;
            background-gradient-start: ${rgba(opt.gradientBase, opt.gradientAlpha)} !important;
            background-gradient-end: ${rgba(opt.gradientBase, 0)} !important;
            }\n` +
        `#panel.gradient-panel-reverse { background-color: transparent !important;
            background-gradient-direction: vertical !important;
            background-gradient-start: ${rgba(opt.gradientBase, 0)} !important;
            background-gradient-end: ${rgba(opt.gradientBase, opt.gradientAlpha)} !important;
            }\n` +
        `#panel.unlock-screen, #panel.login-screen { background-color: transparent !important;
            background-gradient-start: transparent !important;
            background-gradient-end: transparent !important; }\n` +
        panelStates(tokens, dark, '#panel', ' !important') +
        explicitLightPanelInDark +
        adaptiveTransparentPanel +
        // Contrasted panel pills come after panelStates so hover/active/checked pills are preserved.
        `#panel.contrasted-panel .panel-button, #panel.contrasted-panel .panel-button.clock-display .clock,
            #panel.contrasted-panel .panel-button.clock-display StIcon { background-color: transparent !important;
            color: ${text} !important; box-shadow: inset 0 0 0 100px ${pill} !important;
            }\n` +
        panelScopeRule(['#panel.contrasted-panel'], text, pillHover, pillActive, pillActiveHover) +
        // Respect BMS's explicit user toggles for forced light panel text and light-theme overview ink.
        lightTextDarkPanel +
        panelScopeRule(['.panel-light-text #panel', '.panel-light-text #panel.dark-panel',
            '.panel-light-text #panel.dark-panel:overview',
            '.panel-light-text #panel.transparent-panel'],
        '#f6f5f4', 'rgba(255,255,255,0.14)', 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0.27)') +
        lightTextPerButton +
        panelScopeRule(['.bms-panel-overview-light-theme #panel:overview'],
            opt.overviewLightInk, opt.overviewLightPills[0], opt.overviewLightPills[1], opt.overviewLightPills[2]) +
        `${alertScopes.map(p => `${p} .panel-button.screen-recording-indicator`).join(', ')} { background-color: transparent !important;
            box-shadow: inset 0 0 0 100px #c01c28 !important; color: #ffffff !important;
            }\n` +
        `${alertScopes.map(p => `${p} .panel-button.screen-sharing-indicator`).join(', ')} { background-color: transparent !important;
            box-shadow: inset 0 0 0 100px #ff7800 !important; color: #ffffff !important;
            }\n`;
    const weather = [
        'hero-summary', 'hero-sun', 'tile-caption', 'section-header', 'hour-time', 'hour-rain',
        'day-summary', 'day-rain', 'day-min', 'status-label', 'provider-row', 'offline-label',
        'forecast-loading', 'day-rain-icon', 'provider-row:hover',
    ].map(role => `.weatherpanel-menu .weatherpanel-${role}`).join(', ');
    const targets = [
        '.notification-banner', '.popup-menu-content', '.candidate-popup-content',
        '.quick-settings', '.quick-toggle-menu', '.osd-window', '.resize-popup',
        '.switcher-list', '.workspace-switcher', '.modal-dialog', '.run-dialog',
        '.clipboard-dialog', '.screenshot-ui-panel', '.bms-popup-blur-target', '.message',
    ];
    const scoped = (roots, nodes) => roots.flatMap(root => nodes.map(node => `${root} ${node}.bms-popup-blurred`)).join(', ');
    // In dark mode leave explicit BMS Light popups free; in light mode cover both
    // light and dark roots because BMS Auto emits -dark on GNOME Shell 51 "default".
    const tintedModes = dark ? ['dark'] : ['light', 'dark'];
    const tintedRoots = ['background', 'surface'].flatMap(kind => tintedModes.map(mode => `.bms-popup-${kind}-${mode}`));
    const clearRoots = ['background', 'surface'].map(kind => `.bms-popup-${kind}-transparent`);
    const activeRoots = [...tintedRoots, ...clearRoots];
    const join = (roots, nodes) => roots.flatMap(root => nodes.map(node => `${root} ${node}`)).join(', ');
    const popA = opt.popoverAlpha;
    const msgA = Math.min(0.86, Math.max(opt.cardAlpha, dark ? 0.56 : 0.64));
    const listMsgA = Math.min(0.84, Math.max(opt.cardAlpha - 0.02, dark ? 0.50 : 0.62));
    const hovA = Math.min(0.92, opt.controlAlpha + 0.16);
    const pressA = Math.min(0.95, opt.controlAlpha + 0.24);
    const selA = Math.min(0.92, opt.controlAlpha + 0.22);
    const bmsEntryHosts = [
        '.popup-menu-content', '.quick-settings', '.quick-toggle-menu', '.message',
        '.modal-dialog', '.prompt-dialog', '.run-dialog', '.clipboard-dialog',
    ];
    const bmsEntryA = Math.min(0.94, opt.controlAlpha + 0.16);
    const bmsEntryFocusBg = mix(control, tokens.accent, dark ? .08 : .06);
    const bmsDialogButtons = [
        '.modal-dialog .button',
        '.modal-dialog .modal-dialog-button-box .modal-dialog-button',
        '.notification-button',
    ];
    // Double the BMS root class so specificity strictly beats BMS's !important
    // entry/dialog rules regardless of extension enable order in St.Theme.
    const boostedActiveRoots = activeRoots.map(r => `${r}${r}`);
    const bmsEntriesAndButtons =
        `${join(boostedActiveRoots, bmsEntryHosts.map(h => `${h} StEntry`))} { background-color: ${rgba(control, bmsEntryA)} !important;
            color: ${text} !important; }\n` +
        `${join(boostedActiveRoots, bmsEntryHosts.map(h => `${h} StEntry:hover`))} { background-color: ${rgba(hover,
            Math.min(0.95, bmsEntryA + 0.05))} !important; color: ${text} !important; }\n` +
        `${join(boostedActiveRoots, bmsEntryHosts.map(h => `${h} StEntry:focus`))} { background-color: ${rgba(bmsEntryFocusBg,
            Math.min(0.96, bmsEntryA + 0.06))} !important; color: ${text} !important; box-shadow: inset 0 0 0 2px ${focus} !important; }\n` +
        `${join(boostedActiveRoots, bmsEntryHosts.map(h => `${h} StEntry:insensitive`))} { background-color: ${rgba(control,
            Math.max(0.45, bmsEntryA - 0.16))} !important; color: ${secondary} !important; }\n` +
        `${join(boostedActiveRoots, bmsEntryHosts.map(h => `${h} StEntry StLabel.hint-text`))} { color: ${secondary} !important; }\n` +
        `${join(boostedActiveRoots, bmsEntryHosts.map(h => `${h} StEntry StIcon`))} { color: ${secondary} !important; }\n` +
        `${join(boostedActiveRoots, bmsEntryHosts.map(h => `${h} StEntry StIcon:hover`))} { color: ${text} !important; }\n` +
        `${join(boostedActiveRoots, bmsDialogButtons)} { background-color: ${rgba(control, opt.controlAlpha)} !important;
            color: ${text} !important; border-color: transparent !important;
            }\n` +
        `${join(boostedActiveRoots, bmsDialogButtons.map(b => `${b}:hover`))} { background-color: ${rgba(hover, hovA)} !important;
            color: ${text} !important; }\n` +
        `${join(boostedActiveRoots, bmsDialogButtons.map(b => `${b}:focus`))} { background-color: ${rgba(hover, hovA)} !important;
            color: ${text} !important; box-shadow: inset 0 0 0 2px ${focus} !important;
            }\n` +
        `${join(boostedActiveRoots, bmsDialogButtons.flatMap(b => [`${b}:active`, `${b}:checked`]))} { background-color: ${rgba(pressed, pressA)} !important;
            color: ${text} !important; }\n` +
        `${join(boostedActiveRoots, bmsDialogButtons.map(b => `${b}:insensitive`))} { background-color: ${rgba(control,
            Math.max(0.38, opt.controlAlpha - 0.14))} !important; color: ${secondary} !important; }\n`;
    // Leave BMS's Transparent popup style transparent and Liquid Glass borderless;
    // tint blurred surfaces, unblurred fallbacks, and embedded cards/submenus.
    const bmsSurfaces =
        `${scoped(tintedRoots, targets)} { background-color: ${rgba(popover, popA)} !important; color: ${text}; border-color: ${hairline}; }\n` +
        `${scoped(tintedRoots, ['.modal-dialog', '.run-dialog', '.clipboard-dialog'])} { background-color: ${rgba(popover, opt.modalAlpha)} !important;
            color: ${text}; border-color: ${hairline}; }\n` +
        `${scoped(clearRoots, targets)} { color: ${text}; }\n` +
        `${join(tintedRoots, ['.bms-popup-unblurred'])} { background-color: ${popover} !important; color: ${text}; border-color: ${hairline}; }\n` +
        `${scoped(tintedRoots, ['.message'])} { background-color: ${rgba(card, msgA)} !important; border-color: transparent; }\n` +
        `${tintedRoots.flatMap(root => [
            `${root} .message.bms-popup-blurred:hover`,
            `${root} .message.bms-popup-blurred:focus`,
        ]).join(', ')} { background-color: ${rgba(hover, hovA)} !important; }\n` +
        `${join(tintedRoots, ['.message-list .message'])} { background-color: ${rgba(card, listMsgA)} !important;
            color: ${text}; border-color: transparent; }\n` +
        `${join(tintedRoots, ['.message-list .message:hover', '.message-list .message:focus'])} { background-color: ${rgba(hover, hovA)} !important; }\n` +
        `${join(tintedRoots, ['.message-list .message:active'])} { background-color: ${rgba(pressed, pressA)} !important; }\n` +
        `${join(tintedRoots, ['.quick-toggle-menu'])} { background-color: ${rgba(card, opt.cardAlpha)} !important;
            color: ${text}; border-color: ${hairline}; }\n` +
        `${join(activeRoots, ['.popup-sub-menu > StBoxLayout'])} { background-color: ${rgba(text, dark ? .07 : .06)} !important; }\n` +
        `${join(activeRoots, ['.popup-menu-item', '.popup-sub-menu .popup-menu-item'])} { color: ${text} !important; }\n` +
        `${join(activeRoots, ['.popup-menu-item:hover', '.popup-menu-item:selected',
            '.popup-menu-item:focus', '.popup-sub-menu .popup-menu-item:hover',
            '.popup-sub-menu .popup-menu-item:selected', '.popup-sub-menu .popup-menu-item:focus'])} { background-color: ${rgba(hover,
            hovA)} !important; color: ${text} !important; }\n` +
        `${join(activeRoots, ['.popup-menu-item:active', '.popup-sub-menu .popup-menu-item:active'])} { background-color: ${rgba(pressed, pressA)} !important;
            color: ${text} !important; }\n` +
        `${join(activeRoots, ['.popup-menu-item.popup-inactive-menu-item',
            '.popup-menu-item.popup-inactive-menu-item:hover',
            '.popup-menu-item.popup-inactive-menu-item:selected',
            '.popup-menu-item.popup-inactive-menu-item:focus',
            '.popup-menu-item.popup-inactive-menu-item:active',
            '.popup-sub-menu .popup-menu-item.popup-inactive-menu-item',
            '.popup-sub-menu .popup-menu-item.popup-inactive-menu-item:hover',
            '.popup-sub-menu .popup-menu-item.popup-inactive-menu-item:selected',
            '.popup-sub-menu .popup-menu-item.popup-inactive-menu-item:focus',
            '.popup-sub-menu .popup-menu-item.popup-inactive-menu-item:active'])} { background-color: transparent !important;
                box-shadow: none !important; }\n` +
        `${join(activeRoots, ['.popup-menu-item:insensitive', '.popup-sub-menu .popup-menu-item:insensitive'])} { color: ${secondary} !important; }\n` +
        bmsEntriesAndButtons +
        `${join(activeRoots, ['.datemenu-today-button StLabel',
            '.datemenu-today-button .date-label', '.calendar .calendar-month-header .calendar-month-label',
            '.calendar .calendar-month-header .pager-button',
            '.calendar .calendar-day'])} { color: ${text} !important; }\n` +
        `${join(activeRoots, ['.datemenu-today-button .day-label',
            '.calendar .calendar-day-heading', '.calendar .calendar-day.calendar-weekend'])} { color: ${secondary} !important; }\n` +
        `${join(activeRoots, ['.calendar .calendar-day.calendar-other-month',
            '.calendar .calendar-day.calendar-other-month.calendar-weekend'])} { color: ${rgba(text,
            .45)} !important; }\n` +
        `${join(activeRoots, ['.datemenu-today-button:hover',
            '.calendar .calendar-day:hover', '.calendar .calendar-month-header .pager-button:hover'])} { background-color: ${rgba(hover,
            hovA)} !important; color: ${text} !important; }\n` +
        `${join(activeRoots, ['.datemenu-today-button:active',
            '.datemenu-today-button:checked', '.calendar .calendar-day:selected',
            '.calendar .calendar-day:checked', '.calendar .calendar-day:active',
            '.calendar .calendar-month-header .pager-button:active'])} { background-color: ${rgba(selected,
            selA)} !important; color: ${text} !important; }\n` +
        `${join(activeRoots, ['.calendar .calendar-day.calendar-today',
            '.calendar .calendar-day.calendar-today:selected',
            '.calendar .calendar-day.calendar-today:checked'])} { background-color: ${accentBg} !important; color: ${accentFg} !important; }\n` +
        `${join(activeRoots, ['.calendar .calendar-day.calendar-today:hover',
            '.calendar .calendar-day.calendar-today:checked:hover',
            '.calendar .calendar-day.calendar-today:selected:hover'])} { background-color: ${mix(accentBg,
            accentFg, .10)} !important; color: ${accentFg} !important; }\n` +
        `${join(activeRoots, ['.datemenu-today-button:focus',
            '.calendar .calendar-day:focus', '.calendar .calendar-month-header .pager-button:focus'])} { box-shadow: inset 0 0 0 2px ${focus} !important; }\n` +
        `${join(activeRoots, ['StScrollBar > .vhandle', 'StScrollBar > .hhandle'])} { background-color: ${rgba(text, .28)}; }\n` +
        `${join(activeRoots, ['StScrollBar > .vhandle:hover', 'StScrollBar > .hhandle:hover'])} { background-color: ${rgba(text, .42)}; }\n` +
        `${activeRoots.map(root => `${root} .message-list .message-list-clear-button.button`).join(', ')} { ` +
            `background-color: ${rgba(control, opt.controlAlpha)} !important; color: ${text} !important; border-color: transparent !important; }\n` +
        `${activeRoots.map(root => `${root} .message-list .message-list-clear-button.button:hover`).join(', ')} { ` +
            `background-color: ${rgba(hover, hovA)} !important; }\n` +
        `${activeRoots.map(root => `${root} .message-list .message-list-clear-button.button:active`).join(', ')} { ` +
            `background-color: ${rgba(pressed, pressA)} !important; }\n` +
        `.bms-popup-blurred.bms-popup-blur-parent { background-color: transparent !important; }\n`;
    // Keep Overview search, App Folder dialogs, and Dash-to-Dock harmonized without
    // overriding BMS Transparent styles (or explicit Light styles when in dark mode).
    const ovClasses = tintedModes.map(m => `.overview-components-${m}`);
    const ovSearch = ovClasses.flatMap(c => [`.search-entry${c}`, `${c} #overviewGroup .search-entry`]);
    const afClasses = tintedModes.map(m => `.appfolder-dialogs-${m}`);
    const dashClasses = tintedModes.map(m => `.${m}-dash`);
    const dashBg = dashClasses.flatMap(c => [
        `${c} .dash-background`, `${c}.dash-background`, `#dash${c} > .dash-background${c}`,
        `#dash${c} .dash-background`, `StBoxLayout > StWidget > #dash${c} > .dash-background`,
        `${c} .multimonitor-dock .dash-background`, `.multimonitor-dock${c} .dash-background`,
        `${c}.plank-like-dock-bg`,
    ]);
    const overviewLight = dark ? '' :
        `${join(ovClasses, ['#overviewGroup .search-section-content',
            '#overviewGroup .search-section-content StLabel',
            '#overviewGroup .list-search-result', '#overviewGroup .list-search-result StLabel',
            '#overviewGroup .list-search-result-title', '#overviewGroup .search-provider-icon',
            '#overviewGroup .search-provider-icon StLabel',
            '#overviewGroup .list-search-provider-details',
            '#overviewGroup .page-navigation-arrow > StIcon',
            '#overviewGroup .search-section .overview-tile',
            '#overviewGroup .search-section .overview-tile StLabel',
            '#overviewGroup .search-section .grid-search-result',
            '#overviewGroup .search-section .grid-search-result StLabel'])} { color: ${text} !important; }\n` +
        `${join(ovClasses, ['#overviewGroup .list-search-result .list-search-result-description',
            '#overviewGroup .search-statusbox', '#overviewGroup .search-statusbox StIcon',
            '#overviewGroup .search-statustext'])} { color: ${secondary} !important; }\n` +
        `${join(ovClasses, ['#overviewGroup .search-section .app-grid-running-dot'])} { background-color: ${secondary} !important; }\n` +
        `${join(dashClasses, ['.dash-separator'])} { background-color: ${rgba(text, .12)} !important; }\n` +
        `${dashClasses.flatMap(c => ['.app-grid-running-dot', '.app-well-app-running-dot', '.running-dot']
            .flatMap(d => [`${c} ${d}`, `#dash${c} ${d}`, `.multimonitor-dock${c} ${d}`])).join(', ')} { ` +
            `background-color: ${text} !important; color: ${text} !important; }\n` +
        `${dashClasses.flatMap(c => ['.show-apps-icon', '.show-apps .overview-icon']
            .flatMap(s => [`${c} ${s}`, `#dash${c} ${s}`, `.multimonitor-dock${c} ${s}`])).join(', ')} { ` +
            `color: ${text} !important; }\n`;
    const appFolderLight = dark ? '' :
        `${join(afClasses, ['.folder-name-container .folder-name-entry',
            '.folder-name-container .folder-name-label', '.folder-name-entry',
            '.folder-name-entry StLabel', '.folder-name-entry StEntry',
            '.overview-tile', '.overview-tile StLabel', '.app-well-app',
            '.app-well-app StLabel'])} { color: ${text} !important; }\n` +
        `${join(afClasses, ['.edit-folder-button', '.icon-button', '.page-navigation-arrow'])} { color: ${text} !important;
            background-color: ${rgba(control, opt.controlAlpha)} !important;
            }\n` +
        `${join(afClasses, ['.edit-folder-button StIcon',
            '.icon-button StIcon', '.page-navigation-arrow StIcon',
            '.page-navigation-arrow > StIcon', '.page-navigation-arrow StWidget'])} { color: ${text} !important; }\n` +
        `${join(afClasses, ['.edit-folder-button:hover', '.icon-button:hover',
            '.page-navigation-arrow:hover'])} { background-color: ${rgba(hover,
            hovA)} !important; }\n` +
        `${join(afClasses, ['.edit-folder-button:active',
            '.icon-button:active', '.page-navigation-arrow:active'])} { background-color: ${rgba(pressed,
            pressA)} !important; }\n` +
        `${join(afClasses, ['.overview-tile:hover', '.overview-tile:focus'])} { background-color: ${rgba(hover,
            Math.min(0.84, opt.cardAlpha + 0.04))} !important; }\n` +
        `${join(afClasses, ['.overview-tile:active'])} { background-color: ${rgba(pressed, hovA)} !important; }\n`;
    const overview =
        `${ovSearch.join(', ')} { background-color: ${rgba(popover, opt.searchAlpha)} !important;
            color: ${text} !important; border: 1px solid ${rgba(text, .12)} !important;
            box-shadow: none !important; transition-duration: 180ms;
            }\n` +
        `${ovSearch.map(s => `${s}:hover`).join(', ')} { background-color: ${rgba(popover, Math.min(0.92, opt.searchAlpha + 0.10))} !important; }\n` +
        `${ovSearch.map(s => `${s}:focus`).join(', ')} { background-color: ${rgba(popover, Math.min(0.95, opt.searchAlpha + 0.16))} !important;
            border-color: ${focus} !important; box-shadow: inset 0 0 0 1px ${focus} !important;
            }\n` +
        `${ovSearch.flatMap(s => [`${s} .search-entry-icon`, `${s} StLabel.hint-text`]).join(', ')} { color: ${secondary} !important; }\n` +
        `${join(ovClasses, ['#overviewGroup .search-section-content',
            '#overviewGroup .page-navigation-arrow'])} { background-color: ${rgba(popover,
            Math.max(0.56, opt.searchAlpha - 0.04))} !important; border-color: ${hairline}; }\n` +
        `${dashBg.join(', ')} { background-color: ${rgba(panelColor, opt.dashAlpha)} !important; border-color: ${hairline}; }\n` +
        overviewLight +
        `${afClasses.map(c => `.app-folder-dialog${c}`).join(', ')} { background-color: ${rgba(popover, Math.max(0.60, opt.popoverAlpha - 0.04))} !important;
            color: ${text}; border-color: ${hairline}; }\n` +
        appFolderLight;
    return panel + `${weather} { color: ${secondary}; }\n` + bmsSurfaces + overview +
        menuRoles(tokens, dark, activeRoots.map(root => `${root} `), ' !important', true, opt);
}
