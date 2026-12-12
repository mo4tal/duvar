import {layers, mix, rgba, validColors} from './paletteMath.js';

export function gtkCss(tokens, dark, gtk4, includeBase = true, allowAtRules = includeBase) {
    if (!validColors(tokens)) throw new Error('Invalid GTK palette');
    const {accent, surface, text} = tokens;
    const base = gtk4 ? `Default/gtk-${dark ? 'dark' : 'light'}.css`
        : `Adwaita/gtk-contained${dark ? '-dark' : ''}.css`;
    const {view, chrome, popover, sidebar, card, control,
        hover, pressed, selected, accentBg, accentFg, secondary,
        border, frame, focus, controlEdge} = layers(tokens,
        dark);
    const parts = {window: surface, view, headerbar: chrome, popover, dialog: popover, sidebar, card,
        'secondary-sidebar': mix(sidebar, view, .45), thumbnail: card};
    const headerBackdrop = mix(chrome, surface, .75);
    const sidebarBackdrop = mix(sidebar, surface, .45);
    const secSidebarBackdrop = mix(parts['secondary-sidebar'], surface, .45);
    const vars = Object.entries(parts).map(([part, bg]) => `--${part}-bg-color: ${bg}; --${part}-fg-color: ${text};`).join('\n');
    const defineColors = allowAtRules ? [
        ['accent_color', accent],
        ['accent_bg_color', accentBg],
        ['accent_fg_color', accentFg],
        ['window_bg_color', surface],
        ['window_fg_color', text],
        ['view_bg_color', view],
        ['view_fg_color', text],
        ['headerbar_bg_color', chrome],
        ['headerbar_fg_color', text],
        ['headerbar_border_color', border],
        ['headerbar_backdrop_color', headerBackdrop],
        ['headerbar_shade_color', rgba(border, .32)],
        ['card_bg_color', card],
        ['card_fg_color', text],
        ['card_shade_color', rgba(border, .28)],
        ['dialog_bg_color', popover],
        ['dialog_fg_color', text],
        ['popover_bg_color', popover],
        ['popover_fg_color', text],
        ['popover_shade_color', rgba(border, .30)],
        ['sidebar_bg_color', sidebar],
        ['sidebar_fg_color', text],
        ['sidebar_backdrop_color', sidebarBackdrop],
        ['sidebar_border_color', border],
        ['sidebar_shade_color', rgba(border, .28)],
        ['secondary_sidebar_bg_color', parts['secondary-sidebar']],
        ['secondary_sidebar_fg_color', text],
        ['secondary_sidebar_backdrop_color', secSidebarBackdrop],
        ['thumbnail_bg_color', card],
        ['thumbnail_fg_color', text],
    ].map(([name, val]) => `@define-color ${name} ${val};`).join('\n') + '\n' : '';
    const windowEdge = (includeBase
        ? 'window.csd:not(.popup):not(.maximized):not(.fullscreen):not(.tiled):not(.tiled-top):not(.tiled-left)' +
          ':not(.tiled-right):not(.tiled-bottom) { outline-style: solid; outline-width: 1px; outline-offset: -1px; }\n'
        : '') +
        `window.csd { outline-color: ${frame}; }\nwindow.csd:backdrop { outline-color: ${border}; }\n`;
    if (gtk4 && !includeBase) {
        const contentBar = [
            'navigation-split-view .content-pane toolbarview > .top-bar:not(.raised)',
            'overlay-split-view > widget.content-pane > toolbarview > .top-bar:not(.raised)',
        ];
        // Libadwaita natively styles entries, AdwSpinRow, AdwEntryRow, popovers, and dialogs
        // from the semantic :root tokens above. Never paint opaque backgrounds onto spinbutton
        // or entry nodes, which would create stray gray rectangles inside AdwSpinRow/AdwEntryRow.
        return defineColors +
            `:root {\n${vars}\n--dim-opacity: 76%; --headerbar-backdrop-color: ${headerBackdrop}; --sidebar-backdrop-color: ${sidebarBackdrop};\n` +
            `--secondary-sidebar-backdrop-color: ${secSidebarBackdrop};\n` +
            `--headerbar-border-color: ${rgba(border, .65)}; --headerbar-shade-color: ${rgba(border, .32)};\n` +
            `--sidebar-border-color: ${rgba(border, .65)}; --sidebar-shade-color: ${rgba(border, .28)};\n` +
            `--secondary-sidebar-shade-color: ${mix(parts['secondary-sidebar'], view, .50)};\n` +
            `--card-shade-color: ${rgba(border, .28)}; --popover-shade-color: ${rgba(border, .30)};\n` +
            `--scrollbar-outline-color: ${rgba(surface, .55)};\n` +
            `--accent-color: ${accent}; --accent-standalone-color: ${accent}; --accent-bg-color: ${accentBg}; --accent-fg-color: ${accentFg};\n}\n` +
            windowEdge +
            `${contentBar.join(', ')} { background-color: var(--headerbar-bg-color); }\n` +
            `${contentBar.map(selector => `${selector}:backdrop`).join(', ')} { background-color: var(--headerbar-backdrop-color); }\n` +
            `entry > text > placeholder, searchentry > text > placeholder { color: ${secondary}; }\n` +
            `entry:focus-visible, button:focus-visible, row:focus-visible { outline-color: ${focus}; }\n` +
            `.navigation-sidebar > row:selected:not(:disabled), .navigation-sidebar > child:selected:not(:disabled) { background-color: ${selected}; }\n` +
            `.navigation-sidebar > row:selected:hover:not(:disabled),
                .navigation-sidebar > child:selected:hover:not(:disabled) { background-color: ${mix(selected, text, .07)};
                }\n` +
            `tooltip.background { background-color: ${popover}; color: ${text}; border: 1px solid ${border}; }\n`;
    }
    // Standard GTK3 / non-libadwaita GTK4 themes: include full @define-color tokens so
    // third-party toolkits (Firefox, LibreOffice, GIMP, Inkscape, Electron, libhandy)
    // and standard GTK widgets inherit exact surface, border and accent roles.
    const gtk3CompatDefines = gtk4 ? '' : [
        ['theme_bg_color', surface],
        ['theme_fg_color', text],
        ['theme_base_color', view],
        ['theme_text_color', text],
        ['theme_selected_bg_color', accentBg],
        ['theme_selected_fg_color', accentFg],
        ['theme_unfocused_bg_color', headerBackdrop],
        ['theme_unfocused_fg_color', secondary],
        ['theme_unfocused_base_color', view],
        ['theme_unfocused_text_color', text],
        ['theme_unfocused_selected_bg_color', selected],
        ['theme_unfocused_selected_fg_color', text],
        ['insensitive_bg_color', mix(surface, control, .5)],
        ['insensitive_fg_color', secondary],
        ['insensitive_base_color', mix(view, surface, .5)],
        ['borders', border],
        ['unfocused_borders', rgba(border, .75)],
    ].map(([name, val]) => `@define-color ${name} ${val};`).join('\n') + '\n';
    const popup = gtk4 ? 'popover > contents, popover > arrow, popover.background.menu > contents' : 'popover.background, menu, .menu';
    const focusState = gtk4 ? ':focus-visible' : ':focus';
    const placeholder = gtk4 ? 'entry > text > placeholder, searchentry > text > placeholder' : 'entry placeholder';
    const checks = gtk4 ? 'checkbutton:checked > check, radiobutton:checked > radio' : 'check:checked, radio:checked';
    const headerSel = 'headerbar, headerbar.titlebar, headerbar.header-bar.titlebar, headerbar.default-decoration.titlebar';
    const headerBackdropSel = [
        'headerbar:backdrop', 'headerbar.titlebar:backdrop',
        'headerbar.header-bar.titlebar:backdrop', 'headerbar.default-decoration.titlebar:backdrop',
    ].join(', ');
    const selActive = [
        'entry selection', 'entry > text > selection', 'textview.view selection',
        'textview.view > text > selection', 'label selection', 'selection',
    ].join(', ');
    const selBackdrop = [
        'entry selection:backdrop', 'entry > text > selection:backdrop',
        'textview.view selection:backdrop', 'textview.view > text > selection:backdrop',
        'textview.view:backdrop text:backdrop selection:backdrop', 'label selection:backdrop', 'selection:backdrop',
    ].join(', ');
    const browserMixerRules = [
        `window.background:backdrop, window.background.csd:backdrop { background-color: ${headerBackdrop}; color: ${secondary}; }\n`,
        `${headerSel} { background-color: ${chrome}; color: ${text}; border-color: ${border}; }\n`,
        `${headerBackdropSel} { background-color: ${headerBackdrop}; color: ${secondary}; }\n`,
        `headerbar label.title, headerbar.header-bar.titlebar label.title { color: ${text}; }\n`,
        'headerbar:backdrop label.title, headerbar.header-bar.titlebar:backdrop label.title, ',
        `menubar:backdrop label.title { color: ${secondary}; }\n`,
        `menubar, .menubar, toolbar, .toolbar { background-color: ${chrome}; color: ${text}; border-color: ${border}; }\n`,
        `notebook, notebook > header { background-color: ${chrome}; border-color: ${border}; }\n`,
        'notebook tab, notebook > header > tabs > tab, ',
        `notebook > header tab { background-color: ${sidebar}; color: ${secondary}; border-color: ${border}; }\n`,
        'notebook tab:checked, notebook:focus tab:checked, notebook > header > tabs > tab:checked, ',
        `notebook > header tab:checked { background-color: ${surface}; color: ${text}; border-color: ${accentBg}; }\n`,
        `frame, .frame, frame > border { border-color: ${border}; }\n`,
        `${selActive} { background-image: none; background-color: ${accentBg}; color: ${accentFg}; }\n`,
        `${selBackdrop} { background-color: ${selected}; color: ${text}; }\n`,
        `modelbutton:hover, popover.background.menu modelbutton:hover, menuitem:hover, `,
        `menu > menuitem:hover { background-color: ${hover}; color: ${text}; }\n`,
        `treeview.view, treeview.view.cell { background-color: ${view}; color: ${text}; }\n`,
        'treeview.view:selected, treeview.view treeview.view.cell:selected, ',
        `placessidebar row:selected { background-color: ${selected}; color: ${text}; }\n`,
        `treeview.view treeview.view.cell:selected:focus { background-color: ${accentBg}; color: ${accentFg}; }\n`,
        `treeview.view button { background-color: ${card}; color: ${text}; border-color: ${border}; }\n`,
        `scrollbar trough { background-color: ${control}; }\n`,
        `scrollbar trough:hover { background-color: ${hover}; }\n`,
    ].join('');
    const gtk3Extras = gtk4 ? '' :
        `button:not(.flat):not(.suggested-action):not(.destructive-action):not(:disabled) { background-image: none;\n` +
        `    background-color: ${control}; color: ${text}; border-color: ${controlEdge};\n` +
        `    }\n` +
        `button:not(.flat):not(.suggested-action):not(.destructive-action):hover { background-color: ${hover}; color: ${text}; }\n` +
        `button:not(.flat):not(.suggested-action):not(.destructive-action):active,\n` +
        `    button:not(.flat):not(.suggested-action):not(.destructive-action):checked { background-color: ${pressed};\n` +
        `    color: ${text}; }\n` +
        `button:disabled { color: ${secondary}; }\n`;
    return (includeBase ? `@import url("resource:///org/gtk/libgtk/theme/${base}");\n` : '') +
        defineColors + gtk3CompatDefines +
        `window.background, window.background.csd { background-color: ${surface}; color: ${text}; }\n` +
        (gtk4 ? windowEdge : `window.csd decoration { border-color: ${frame}; }\nwindow.csd:backdrop decoration { border-color: ${border}; }\n`) +
        `.view, textview > text { background-color: ${view}; color: ${text}; }\n` +
        `.sidebar, navigation-sidebar, placessidebar { background-color: ${sidebar}; color: ${text}; border-color: ${border}; }\n` +
        `.card, .boxed-list { background-color: ${card}; color: ${text}; border-color: ${border}; }\n` +
        `${popup} { background-color: ${popover}; color: ${text}; border-color: ${border}; }\n` +
        `tooltip.background { background-color: ${popover}; color: ${text}; border-color: ${border}; }\n` +
        `separator { background-color: ${border}; }\n` +
        `row.activatable:hover:not(:selected) { background-color: ${hover}; color: ${text}; }\n` +
        `row:selected, .view:selected { background-color: ${selected}; color: ${text}; }\n` +
        `entry:not(:disabled) { background-image: none; background-color: ${control}; color: ${text}; border-color: ${controlEdge}; }\n` +
        `${placeholder} { color: ${secondary}; }\n` +
        `entry${focusState}, button${focusState} { outline-color: ${focus}; }\n` +
        `scrollbar slider { background-color: ${rgba(text, .28)}; }\n` +
        `scrollbar slider:hover { background-color: ${rgba(text, .42)}; }\n` +
        `progressbar progress, scale highlight, switch:checked,\n` +
        `    ${checks} { background-image: none; background-color: ${accentBg};\n` +
        `    color: ${accentFg}; }\n` +
        `button.suggested-action:not(:disabled) { background-image: none; background-color: ${accentBg}; color: ${accentFg}; }\n` +
        browserMixerRules +
        gtk3Extras;
}
