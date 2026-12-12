import {contrast, isHex, layers, mix, rgb, validColors} from './paletteMath.js';

function assertPalette(tokens) {
    if (!validColors(tokens))
        throw new Error('Invalid palette tokens');
}

function assertPair(pair) {
    if (!validColors(pair?.light) || !validColors(pair?.dark))
        throw new Error('Invalid light/dark palette pair');
}

function readableInk(bgHex, primaryInk, secondaryInk = null, fallbackLight = '#f5f5f5', fallbackDark = '#191919') {
    if (isHex(primaryInk) && contrast(primaryInk, bgHex) >= 4.5)
        return primaryInk;
    if (isHex(secondaryInk) && contrast(secondaryInk, bgHex) >= 4.5)
        return secondaryInk;
    return contrast(fallbackLight, bgHex) >= contrast(fallbackDark, bgHex) ? fallbackLight : fallbackDark;
}

export function skColorInt32(hex) {
    if (!isHex(hex))
        throw new Error(`Invalid hex color: ${hex}`);
    const [r, g, b] = rgb(hex);
    return (0xff000000 | (r << 16) | (g << 8) | b) | 0;
}

export function chromiumColorVariant(profile) {
    switch (profile) {
        case 1:
        case 3:
        case 8:
        case 9:
            return 2; // Neutral
        case 2:
        case 7:
            return 3; // Vibrant
        case 6:
            return 4; // Expressive
        default:
            return 1; // TonalSpot
    }
}

export function chromiumPrefsSeed(pair, activeDark, useGtkSystemTheme) {
    assertPair(pair);
    const tokens = activeDark ? pair.dark : pair.light;
    return {
        systemTheme: useGtkSystemTheme ? 1 : 0,
        themeId: useGtkSystemTheme ? '' : 'user_color_theme_id',
        userColor2: skColorInt32(tokens.accent),
        colorVariant2: chromiumColorVariant(tokens.profile),
        colorScheme2: 0,
        isGrayscale2: tokens.profile === 9,
        followsSystemColors: Boolean(useGtkSystemTheme),
    };
}

export function chromiumManifestTheme(tokens, dark) {
    assertPalette(tokens);
    const l = layers(tokens, dark);
    const frameInactive = mix(l.chrome, tokens.surface, dark ? 0.5 : 0.65);
    const frameIncog = dark ? mix(l.panel, '#000000', 0.18) : mix(l.sidebar, l.chrome, 0.45);
    const frameIncogInactive = mix(frameIncog, tokens.surface, 0.45);
    const tabText = readableInk(tokens.surface, tokens.text, l.secondary);
    const tabBgText = readableInk(l.chrome, tokens.text, l.secondary);
    const tabBgTextInactive = readableInk(frameInactive, l.secondary, tokens.text);
    const ntpText = readableInk(l.view, tokens.text, l.secondary);
    const ntpLink = readableInk(l.view, tokens.accent, l.accentBg);
    const omniText = readableInk(l.control, tokens.text, l.secondary);

    const colorMap = {
        frame: rgb(l.chrome),
        frame_inactive: rgb(frameInactive),
        frame_incognito: rgb(frameIncog),
        frame_incognito_inactive: rgb(frameIncogInactive),
        toolbar: rgb(tokens.surface),
        tab_text: rgb(tabText),
        tab_background_text: rgb(tabBgText),
        tab_background_text_inactive: rgb(tabBgTextInactive),
        bookmark_text: rgb(tabText),
        ntp_background: rgb(l.view),
        ntp_text: rgb(ntpText),
        ntp_link: rgb(ntpLink),
        ntp_header: rgb(l.card),
        omnibox_background: rgb(l.control),
        omnibox_text: rgb(omniText),
        button_background: rgb(l.control),
        toolbar_button_icon: rgb(tabText),
    };

    return {
        manifest_version: 3,
        version: '1.0',
        name: dark ? 'Duvar Dark' : 'Duvar Light',
        theme: {
            colors: colorMap,
            tints: {buttons: [-1, -1, -1]},
        },
    };
}

export function vivaldiThemeJson(tokens, dark) {
    assertPalette(tokens);
    const l = layers(tokens, dark);
    const colorBg = l.chrome;
    const colorFg = readableInk(colorBg, tokens.text, l.secondary);
    return {
        accentFromPage: false,
        accentOnWindow: false,
        accentSaturationLimit: 1,
        alpha: 0.95,
        backgroundImage: '',
        backgroundPosition: 'stretch',
        blur: 8,
        colorAccentBg: tokens.surface,
        colorBg,
        colorFg,
        colorHighlightBg: l.accentBg,
        colorWindowBg: l.view,
        contrast: 0,
        dimBlurred: false,
        engineVersion: 1,
        id: dark ? 'd07a4000-0000-4000-8000-000000000002' : 'd07a4000-0000-4000-8000-000000000001',
        name: dark ? 'Duvar Dark' : 'Duvar Light',
        preferSystemAccent: false,
        radius: 10,
        simpleScrollbar: true,
        transparencyTabBar: false,
        transparencyTabs: false,
        url: '',
        version: 1,
    };
}

function vivaldiVars(tokens, dark) {
    const l = layers(tokens, dark);
    const fg = readableInk(l.chrome, tokens.text, l.secondary);
    const fgMuted = readableInk(tokens.surface, l.secondary, tokens.text);
    const winFg = readableInk(l.view, tokens.text, l.secondary);
    const accentFg = readableInk(tokens.surface, tokens.text, l.secondary);
    return [
        `  --colorBg: ${l.chrome};`,
        `  --colorBgDark: ${l.sidebar};`,
        `  --colorBgDarker: ${l.view};`,
        `  --colorBgLight: ${tokens.surface};`,
        `  --colorBgLightIntense: ${l.card};`,
        `  --colorBgIntense: ${l.popover};`,
        `  --colorBgAlpha: ${l.chrome};`,
        `  --colorBgAlphaBlur: ${l.popover};`,
        `  --colorFg: ${fg};`,
        `  --colorFgSubtle: ${fgMuted};`,
        `  --colorFgFaded: ${fgMuted};`,
        `  --colorFgFadedMore: ${fgMuted};`,
        `  --colorFgIntense: ${fg};`,
        `  --colorAccentBg: ${tokens.surface};`,
        `  --colorAccentBgDark: ${l.chrome};`,
        `  --colorAccentFg: ${accentFg};`,
        `  --colorHighlightBg: ${l.accentBg};`,
        `  --colorHighlightFg: ${l.accentFg};`,
        `  --colorBorder: ${l.border};`,
        `  --colorBorderSubtle: ${l.controlEdge};`,
        `  --colorBorderIntense: ${l.frame};`,
        `  --colorWindowBg: ${l.view};`,
        `  --colorWindowFg: ${winFg};`,
        `  --colorTabBar: ${l.chrome};`,
    ].join('\n');
}

export function vivaldiThemeCss(pair) {
    assertPair(pair);
    return [
        '/* Managed by Duvar Browser Sync */',
        ':root, #browser {',
        vivaldiVars(pair.light, false),
        '  transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;',
        '}',
        '@media (prefers-color-scheme: light) {',
        '  :root, #browser {',
        vivaldiVars(pair.light, false),
        '  }',
        '}',
        '@media (prefers-color-scheme: dark) {',
        '  :root, #browser {',
        vivaldiVars(pair.dark, true),
        '  }',
        '}',
        '',
    ].join('\n');
}

function geckoVars(tokens, dark, flavor) {
    const l = layers(tokens, dark);
    const lwtText = readableInk(l.chrome, tokens.text, l.secondary);
    const toolbarText = readableInk(tokens.surface, tokens.text, l.secondary);
    const tabSelectedText = readableInk(l.card, tokens.text, l.secondary);
    const fieldText = readableInk(l.control, tokens.text, l.secondary);
    const panelText = readableInk(l.popover, tokens.text, l.secondary);
    const sidebarText = readableInk(l.sidebar, tokens.text, l.secondary);
    const lines = [
        `  --lwt-accent-color: ${l.chrome} !important;`,
        `  --lwt-text-color: ${lwtText} !important;`,
        `  --toolbar-bgcolor: ${tokens.surface} !important;`,
        `  --toolbar-color: ${toolbarText} !important;`,
        `  --toolbar-field-background-color: ${l.control} !important;`,
        `  --toolbar-field-color: ${fieldText} !important;`,
        `  --toolbar-field-border-color: ${l.controlEdge} !important;`,
        `  --toolbar-field-focus-background-color: ${l.popover} !important;`,
        `  --toolbar-field-focus-color: ${panelText} !important;`,
        `  --toolbar-field-focus-border-color: ${l.focus} !important;`,
        `  --tab-selected-bgcolor: ${l.card} !important;`,
        `  --tab-selected-textcolor: ${tabSelectedText} !important;`,
        `  --tab-loading-fill: ${l.accentBg} !important;`,
        `  --tabs-border-color: ${l.border} !important;`,
        `  --urlbar-box-bgcolor: ${l.control} !important;`,
        `  --urlbar-box-focus-bgcolor: ${l.selected} !important;`,
        `  --urlbar-box-hover-bgcolor: ${l.hover} !important;`,
        `  --arrowpanel-background: ${l.popover} !important;`,
        `  --arrowpanel-color: ${panelText} !important;`,
        `  --arrowpanel-border-color: ${l.border} !important;`,
        `  --sidebar-background-color: ${l.sidebar} !important;`,
        `  --sidebar-text-color: ${sidebarText} !important;`,
        `  --sidebar-border-color: ${l.border} !important;`,
        `  --chrome-content-separator-color: ${l.border} !important;`,
        `  --focus-outline-color: ${l.focus} !important;`,
        `  --button-bgcolor: ${l.control} !important;`,
        `  --button-hover-bgcolor: ${l.hover} !important;`,
        `  --button-active-bgcolor: ${l.pressed} !important;`,
        `  --button-primary-bgcolor: ${l.accentBg} !important;`,
        `  --button-primary-color: ${l.accentFg} !important;`,
    ];
    if (flavor === 'zen') {
        lines.push(
            `  --zen-primary-color: ${l.accentBg} !important;`,
            `  --zen-colors-primary: ${l.chrome} !important;`,
            `  --zen-colors-secondary: ${l.sidebar} !important;`,
            `  --zen-colors-tertiary: ${l.card} !important;`,
            `  --zen-colors-border: ${l.border} !important;`,
            `  --zen-themed-toolbar-bg: ${tokens.surface} !important;`,
            `  --zen-main-browser-background: ${l.chrome} !important;`,
            `  --zen-navigator-toolbox-background: ${l.chrome} !important;`,
            `  --zen-dialog-background: ${l.popover} !important;`,
        );
    } else if (flavor === 'floorp') {
        lines.push(
            `  --floorp-tab-panel-bg: ${l.sidebar} !important;`,
            `  --sidebar-box-background: ${l.sidebar} !important;`,
        );
    }
    return lines.join('\n');
}

export function geckoChromeCss(pair, flavor = 'standard') {
    assertPair(pair);
    return [
        '/* Managed by Duvar Browser Sync */',
        ':root, :root[lwtheme] {',
        geckoVars(pair.light, false, flavor),
        '}',
        '#navigator-toolbox, #TabsToolbar, #nav-bar, #PersonalToolbar {',
        '  transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;',
        '}',
        '@media (prefers-color-scheme: light) {',
        '  :root, :root[lwtheme] {',
        geckoVars(pair.light, false, flavor),
        '  }',
        '}',
        '@media (prefers-color-scheme: dark) {',
        '  :root, :root[lwtheme] {',
        geckoVars(pair.dark, true, flavor),
        '  }',
        '}',
        '',
    ].join('\n');
}

function geckoContentVars(tokens, dark) {
    const l = layers(tokens, dark);
    const ink = readableInk(l.view, tokens.text, l.secondary);
    return [
        `    --newtab-background-color: ${l.view} !important;`,
        `    --newtab-background-color-secondary: ${l.card} !important;`,
        `    --newtab-text-primary-color: ${ink} !important;`,
        `    --newtab-primary-action-background: ${l.accentBg} !important;`,
    ].join('\n');
}

export function geckoContentCss(pair) {
    assertPair(pair);
    return [
        '/* Managed by Duvar Browser Sync */',
        '@-moz-document url-prefix("about:home"), url-prefix("about:newtab"), url-prefix("about:blank") {',
        '  @media (prefers-color-scheme: light) {',
        '    :root {',
        geckoContentVars(pair.light, false),
        '    }',
        '  }',
        '  @media (prefers-color-scheme: dark) {',
        '    :root {',
        geckoContentVars(pair.dark, true),
        '    }',
        '  }',
        '}',
        '',
    ].join('\n');
}

function qutebrowserPaletteBlock(tokens, dark) {
    const l = layers(tokens, dark);
    const fg = readableInk(tokens.surface, tokens.text, l.secondary);
    const dim = readableInk(l.chrome, l.secondary, tokens.text);
    const barFg = readableInk(l.chrome, tokens.text, l.secondary);
    const selFg = readableInk(l.selected, tokens.text, l.secondary);
    return {
        bg: tokens.surface,
        chrome: l.chrome,
        sidebar: l.sidebar,
        card: l.card,
        control: l.control,
        selected: l.selected,
        border: l.border,
        fg,
        dim,
        barFg,
        selFg,
        accent: tokens.accent,
        accentBg: l.accentBg,
        accentFg: l.accentFg,
        insertBg: l.accentBg,
        insertFg: l.accentFg,
    };
}

export function qutebrowserThemePy(pair, activeDark = false) {
    assertPair(pair);
    const light = qutebrowserPaletteBlock(pair.light, false);
    const dark = qutebrowserPaletteBlock(pair.dark, true);
    return [
        '# Managed by Duvar Browser Sync',
        'def _duvar_use_dark():',
        `    default_dark = ${activeDark ? 'True' : 'False'}`,
        '    try:',
        '        from gi.repository import Gio',
        '        return Gio.Settings.new("org.gnome.desktop.interface").get_string("color-scheme") == "prefer-dark"',
        '    except Exception:',
        '        return default_dark',
        '',
        `_DUVAR_LIGHT = ${JSON.stringify(light)}`,
        `_DUVAR_DARK = ${JSON.stringify(dark)}`,
        '_P = _DUVAR_DARK if _duvar_use_dark() else _DUVAR_LIGHT',
        '',
        'c.colors.completion.bg = _P["bg"]',
        'c.colors.completion.fg = _P["fg"]',
        'c.colors.completion.even.bg = _P["bg"]',
        'c.colors.completion.odd.bg = _P["sidebar"]',
        'c.colors.completion.category.bg = _P["chrome"]',
        'c.colors.completion.category.fg = _P["barFg"]',
        'c.colors.completion.category.border.top = _P["border"]',
        'c.colors.completion.category.border.bottom = _P["border"]',
        'c.colors.completion.item.selected.bg = _P["selected"]',
        'c.colors.completion.item.selected.fg = _P["selFg"]',
        'c.colors.completion.item.selected.border.top = _P["accentBg"]',
        'c.colors.completion.item.selected.border.bottom = _P["accentBg"]',
        'c.colors.completion.item.selected.match.fg = _P["accent"]',
        'c.colors.completion.match.fg = _P["accent"]',
        'c.colors.completion.scrollbar.bg = _P["sidebar"]',
        'c.colors.completion.scrollbar.fg = _P["dim"]',
        'c.colors.statusbar.normal.bg = _P["chrome"]',
        'c.colors.statusbar.normal.fg = _P["barFg"]',
        'c.colors.statusbar.insert.bg = _P["insertBg"]',
        'c.colors.statusbar.insert.fg = _P["insertFg"]',
        'c.colors.statusbar.command.bg = _P["bg"]',
        'c.colors.statusbar.command.fg = _P["fg"]',
        'c.colors.statusbar.passthrough.bg = _P["selected"]',
        'c.colors.statusbar.passthrough.fg = _P["selFg"]',
        'c.colors.statusbar.url.fg = _P["barFg"]',
        'c.colors.statusbar.url.success.http.fg = _P["dim"]',
        'c.colors.statusbar.url.success.https.fg = _P["accent"]',
        'c.colors.tabs.bar.bg = _P["chrome"]',
        'c.colors.tabs.even.bg = _P["sidebar"]',
        'c.colors.tabs.even.fg = _P["dim"]',
        'c.colors.tabs.odd.bg = _P["chrome"]',
        'c.colors.tabs.odd.fg = _P["dim"]',
        'c.colors.tabs.selected.even.bg = _P["card"]',
        'c.colors.tabs.selected.even.fg = _P["fg"]',
        'c.colors.tabs.selected.odd.bg = _P["card"]',
        'c.colors.tabs.selected.odd.fg = _P["fg"]',
        'c.colors.tabs.indicator.start = _P["accentBg"]',
        'c.colors.tabs.indicator.stop = _P["accent"]',
        'c.colors.hints.bg = _P["accentBg"]',
        'c.colors.hints.fg = _P["accentFg"]',
        'c.colors.hints.match.fg = _P["fg"]',
        'c.colors.downloads.bar.bg = _P["chrome"]',
        'c.colors.downloads.start.bg = _P["accentBg"]',
        'c.colors.downloads.start.fg = _P["accentFg"]',
        'c.colors.downloads.stop.bg = _P["card"]',
        'c.colors.downloads.stop.fg = _P["fg"]',
        'c.colors.messages.info.bg = _P["card"]',
        'c.colors.messages.info.fg = _P["fg"]',
        'c.colors.messages.info.border = _P["border"]',
        'c.colors.prompts.bg = _P["bg"]',
        'c.colors.prompts.fg = _P["fg"]',
        'c.colors.prompts.border = f\'1px solid {_P["border"]}\'',
        'c.colors.prompts.selected.bg = _P["selected"]',
        'c.colors.prompts.selected.fg = _P["selFg"]',
        'c.colors.keyhint.bg = _P["card"]',
        'c.colors.keyhint.fg = _P["fg"]',
        'c.colors.keyhint.suffix.fg = _P["accent"]',
        'c.colors.contextmenu.menu.bg = _P["bg"]',
        'c.colors.contextmenu.menu.fg = _P["fg"]',
        'c.colors.contextmenu.selected.bg = _P["selected"]',
        'c.colors.contextmenu.selected.fg = _P["selFg"]',
        '',
    ].join('\n');
}

function viebVars(tokens, dark) {
    const l = layers(tokens, dark);
    const fg = readableInk(tokens.surface, tokens.text, l.secondary);
    return [
        `  --bg: ${tokens.surface};`,
        `  --fg: ${fg};`,
        `  --tab-background: ${l.chrome};`,
        `  --tab-split: ${l.border};`,
        `  --tab-audio: ${tokens.accent};`,
        `  --tab-suspended: ${l.sidebar};`,
        `  --link-color: ${tokens.accent};`,
        `  --url-default: ${fg};`,
        `  --url-search: ${tokens.accent};`,
        `  --url-url: ${tokens.accent};`,
        `  --url-file: ${l.secondary};`,
        `  --suggestions-bg: ${l.popover};`,
        `  --suggestions-selected: ${l.selected};`,
        `  --suggestions-border: ${l.border};`,
        `  --notification-border: ${l.accentBg};`,
        `  --accent: ${l.accentBg};`,
    ].join('\n');
}

export function viebThemeCss(pair) {
    assertPair(pair);
    return [
        '/* Managed by Duvar Browser Sync */',
        ':root {',
        viebVars(pair.light, false),
        '}',
        '@media (prefers-color-scheme: light) {',
        '  :root {',
        viebVars(pair.light, false),
        '  }',
        '}',
        '@media (prefers-color-scheme: dark) {',
        '  :root {',
        viebVars(pair.dark, true),
        '  }',
        '}',
        '',
    ].join('\n');
}

export function nyxtThemeLisp(tokens, dark) {
    assertPalette(tokens);
    const l = layers(tokens, dark);
    const onBg = readableInk(tokens.surface, tokens.text, l.secondary);
    const onSec = readableInk(l.sidebar, tokens.text, l.secondary);
    return [
        ';; Managed by Duvar Browser Sync',
        '(in-package #:nyxt-user)',
        '',
        '(define-configuration browser',
        '  ((theme (make-instance \'theme:theme',
        `           :dark-p ${dark ? 't' : 'nil'}`,
        `           :background-color "${tokens.surface}"`,
        `           :on-background-color "${onBg}"`,
        `           :primary-color "${l.accentBg}"`,
        `           :on-primary-color "${l.accentFg}"`,
        `           :secondary-color "${l.sidebar}"`,
        `           :on-secondary-color "${onSec}"`,
        `           :accent-color "${tokens.accent}"`,
        `           :on-accent-color "${l.accentFg}"))))`,
        '',
    ].join('\n');
}

export function luakitThemeLua(tokens, dark) {
    assertPalette(tokens);
    const l = layers(tokens, dark);
    const fg = readableInk(tokens.surface, tokens.text, l.secondary);
    const tabFg = readableInk(l.chrome, l.secondary, tokens.text);
    const selFg = readableInk(l.selected, tokens.text, l.secondary);
    return [
        '-- Managed by Duvar Browser Sync',
        'local theme = {}',
        'theme.font = "12px monospace"',
        `theme.fg = "${fg}"`,
        `theme.bg = "${tokens.surface}"`,
        `theme.sbar_fg = "${fg}"`,
        `theme.sbar_bg = "${l.chrome}"`,
        `theme.loaded_sbar_fg = "${tokens.accent}"`,
        `theme.ibar_fg = "${fg}"`,
        `theme.ibar_bg = "${l.control}"`,
        `theme.tab_fg = "${tabFg}"`,
        `theme.tab_bg = "${l.chrome}"`,
        `theme.selected_fg = "${selFg}"`,
        `theme.selected_bg = "${l.card}"`,
        `theme.menu_fg = "${fg}"`,
        `theme.menu_bg = "${l.popover}"`,
        `theme.menu_selected_fg = "${l.accentFg}"`,
        `theme.menu_selected_bg = "${l.accentBg}"`,
        `theme.menu_title_bg = "${l.sidebar}"`,
        `theme.hint_bg = "${l.accentBg}"`,
        `theme.hint_color = "${l.accentFg}"`,
        `theme.notif_fg = "${fg}"`,
        `theme.notif_bg = "${l.card}"`,
        'return theme',
        '',
    ].join('\n');
}

export function falkonThemeFiles(tokens, dark) {
    assertPalette(tokens);
    const l = layers(tokens, dark);
    const fg = readableInk(tokens.surface, tokens.text, l.secondary);
    const tabFg = readableInk(l.chrome, l.secondary, tokens.text);
    const ctrlFg = readableInk(l.control, tokens.text, l.secondary);
    const metadataDesktop = [
        '[Desktop Entry]',
        'Type=Service',
        'Name=Duvar',
        'Comment=Managed by Duvar Browser Sync',
        'X-Falkon-Theme-Version=1.0',
        '',
    ].join('\n');
    const mainCss = [
        '/* Managed by Duvar Browser Sync */',
        `QMainWindow, QDialog { background-color: ${tokens.surface}; color: ${fg}; }`,
        `QToolBar, /*NavigationBar*/ { background-color: ${l.chrome}; color: ${fg}; border-bottom: 1px solid ${l.border}; }`,
        `QTabBar::tab { background-color: ${l.chrome}; color: ${tabFg}; border-right: 1px solid ${l.border}; padding: 5px 10px; }`,
        `QTabBar::tab:selected { background-color: ${l.card}; color: ${fg}; border-top: 2px solid ${l.accentBg}; }`,
        `QLineEdit { background-color: ${l.control}; color: ${ctrlFg}; border: 1px solid ${l.controlEdge}; border-radius: 6px; padding: 3px 6px; }`,
        `QLineEdit:focus { border: 1px solid ${l.focus}; }`,
        `QMenu { background-color: ${l.popover}; color: ${fg}; border: 1px solid ${l.border}; }`,
        `QMenu::item:selected { background-color: ${l.accentBg}; color: ${l.accentFg}; }`,
        `QStatusBar { background-color: ${l.chrome}; color: ${fg}; border-top: 1px solid ${l.border}; }`,
        '',
    ].join('\n');
    return {metadataDesktop, mainCss};
}

export function otterThemeCss(tokens, dark) {
    assertPalette(tokens);
    const l = layers(tokens, dark);
    const fg = readableInk(tokens.surface, tokens.text, l.secondary);
    const tabFg = readableInk(l.chrome, l.secondary, tokens.text);
    const ctrlFg = readableInk(l.control, tokens.text, l.secondary);
    return [
        '/* Managed by Duvar Browser Sync */',
        `QMainWindow, QWidget { background-color: ${tokens.surface}; color: ${fg}; }`,
        `QToolBar { background-color: ${l.chrome}; color: ${fg}; border-bottom: 1px solid ${l.border}; }`,
        `QTabBar::tab { background-color: ${l.chrome}; color: ${tabFg}; border-right: 1px solid ${l.border}; }`,
        `QTabBar::tab:selected { background-color: ${l.card}; color: ${fg}; border-bottom: 2px solid ${l.accentBg}; }`,
        `QLineEdit { background-color: ${l.control}; color: ${ctrlFg}; border: 1px solid ${l.controlEdge}; }`,
        `QLineEdit:focus { border-color: ${l.focus}; }`,
        `QMenu { background-color: ${l.popover}; color: ${fg}; border: 1px solid ${l.border}; }`,
        `QMenu::item:selected { background-color: ${l.accentBg}; color: ${l.accentFg}; }`,
        '',
    ].join('\n');
}
