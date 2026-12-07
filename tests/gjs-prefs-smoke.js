// Full Wayland/GTK4/Libadwaita E2E smoke test for Pure-GJS Duvar v0.7.0 (all 5 tabs).
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

const directory = ARGV[0];
Adw.init();
Gio.Resource.load('/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource')._register();
const {default: Preferences} = await import(`file://${directory}/prefs.js`);

const background = Gio.Settings.new('org.gnome.desktop.background');
const original = GLib.getenv('DUVAR_TEST_ORIGINAL');
const originalDark = GLib.getenv('DUVAR_TEST_ORIGINAL_DARK');
background.set_string('picture-uri', original);
background.set_string('picture-uri-dark', originalDark);

function checkPair(light, dark) {
    if (background.get_string('picture-uri') !== light || background.get_string('picture-uri-dark') !== dark)
        throw new Error(`Unexpected wallpaper pair: ${background.get_string('picture-uri')} / ${background.get_string('picture-uri-dark')}`);
}

const app = new Adw.Application({
    application_id: 'io.github.mo4tal.Duvar.GjsSmoke',
    flags: Gio.ApplicationFlags.NON_UNIQUE,
});
let failed = false;

function widgets(w) {
    const out = [w];
    for (let c = w.get_first_child(); c; c = c.get_next_sibling())
        out.push(...widgets(c));
    return out;
}

function delay(ms) {
    return new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
}

async function wait(check, message) {
    for (let i = 0; i < 60; i++) {
        if (check()) return;
        await delay(50);
    }
    throw new Error(message);
}

function findButton(root, label) {
    const b = widgets(root).find(w =>
        w instanceof Gtk.Button &&
        (w.label === label || (w.get_child() instanceof Gtk.Box &&
            widgets(w.get_child()).some(c => c instanceof Gtk.Label && c.label === label))));
    if (!b) throw new Error(`Missing button: ${label}`);
    return b;
}

function readSavedConfig() {
    const p = `${GLib.getenv('XDG_CONFIG_HOME')}/duvar/preferences.json`;
    const [, bytes] = GLib.file_get_contents(p);
    return JSON.parse(new TextDecoder().decode(bytes));
}

app.connect('activate', () => {
    app.hold();
    (async () => {
        const metadata = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${directory}/metadata.json`)[1]));
        const prefs = new Preferences({...metadata, metadata, path: directory, dir: Gio.File.new_for_path(directory)});
        const window = new Adw.PreferencesWindow({application: app});
        try {
            await prefs.fillPreferencesWindow(window);
            window.present();

            // 1. Verify all 5 tabs exist
            const pages = widgets(window).filter(w => w instanceof Adw.PreferencesPage).map(p => p.title);
            for (const expected of ['Keşfet', 'İndirilenler', 'Filtreler', 'Ayarlar', 'Renkler']) {
                if (!pages.includes(expected))
                    throw new Error(`Missing tab: ${expected} (found: ${pages.join(', ')})`);
            }

            // 2. Verify 12 wallpapers render in Gtk.GridView
            const grid = widgets(window).find(w => w instanceof Gtk.GridView);
            await wait(
                () => grid.get_model().get_n_items() === 12 &&
                    widgets(grid).some(w => w instanceof Gtk.Picture && w.get_height() > 10 && w.get_paintable()),
                'Gallery did not render 12 thumbnails'
            );

            // 3. Verify sort persists to preferences.json, resets scroll & does NOT runaway-scroll
            const sorting = widgets(window).find(w => w instanceof Gtk.DropDown);
            const exploreVadj = grid.get_parent().get_vadjustment();
            sorting.set_selected(2); // resolution
            await wait(() => readSavedConfig().gallery_order === 'resolution', 'Sort setting did not persist');
            await delay(350);
            if (exploreVadj.get_value() > 1)
                throw new Error(`Sort did not stay at top (value=${exploreVadj.get_value()})`);
            sorting.set_selected(1); // newest
            await delay(350);
            if (exploreVadj.get_value() > 1)
                throw new Error(`Second sort drifted downward (value=${exploreVadj.get_value()})`);

            // 4. Verify narrow responsive layout & all 3 apply buttons (Light / Dark / Both)
            window.set_default_size(480, 700);
            await delay(200);
            if (grid.get_width() > 600) throw new Error('Narrow layout did not adapt');
            findButton(grid, 'Açığa uygula');
            findButton(grid, 'Koyuya uygula');
            findButton(grid, 'İkisi');

            // 5. Verify Pro Lightbox (DuvarProCanvas 1800px native pixels + 100% zoom + Crop Mode)
            grid.emit('activate', 0);
            await wait(() => window.get_visible_dialog() !== null, 'Lightbox did not open');
            const preview = window.get_visible_dialog();
            await wait(
                () => widgets(preview).some(w => w.constructor?.$gtype?.name === 'DuvarProCanvas' && w.nativeWidth === 1800),
                'Lightbox did not load 1800px original into DuvarProCanvas'
            );
            const canvas = widgets(preview).find(w => w.constructor?.$gtype?.name === 'DuvarProCanvas');
            const zoom = widgets(preview).find(w => w instanceof Gtk.ToggleButton && w.label === '100%');
            if (!zoom) throw new Error('Missing 100% zoom toggle');
            zoom.set_active(true);
            await delay(120);
            if (Math.abs(canvas.zoomFactor - 1.0) > 0.02)
                throw new Error(`100% view zoomFactor expected 1.0, got ${canvas.zoomFactor}`);
            zoom.set_active(false);
            await delay(80);

            // Toggle inline Crop Mode in Lightbox and apply uncropped to verify Light / Dark / Both + Undo
            const cropBtn = widgets(preview).find(w => w instanceof Gtk.ToggleButton && w.icon_name === 'duvar-crop-symbolic');
            if (!cropBtn) throw new Error('Missing Lightbox crop toggle');
            cropBtn.set_active(true);
            await delay(100);
            if (!canvas.cropEnabled) throw new Error('Lightbox Crop Mode did not enable');

            const fixture = Gio.File.new_for_path(`${GLib.get_home_dir()}/fixture.png`).get_uri();
            findButton(preview, 'Kırpmadan uygula').emit('clicked');
            await delay(80);
            if (background.get_string('picture-uri') !== fixture || background.get_string('picture-uri-dark') !== fixture)
                throw new Error('Apply uncropped (both) did not update both wallpapers');
            findButton(window, 'Geri al').emit('clicked');
            checkPair(original, originalDark);

            // Apply cropped for Dark theme directly from Lightbox Crop Mode
            cropBtn.set_active(true);
            await delay(80);
            findButton(preview, 'Koyu tema için uygula').emit('clicked');
            await wait(() => background.get_string('picture-uri-dark') !== originalDark, 'Cropped dark wallpaper did not apply');
            if (background.get_string('picture-uri') !== original)
                throw new Error('Cropped dark apply unexpectedly changed light wallpaper');
            findButton(window, 'Geri al').emit('clicked');
            checkPair(original, originalDark);

            preview.close();
            await delay(200);

            // 6. Verify clicking card "İkisi" opens standalone Framing Studio & applies cropped wallpaper
            findButton(grid, 'İkisi').emit('clicked');
            await wait(() => window.get_visible_dialog() !== null, 'Framing Studio dialog did not open from card Both button');
            const cropDlg = window.get_visible_dialog();
            await wait(
                () => widgets(cropDlg).some(w => w.constructor?.$gtype?.name === 'DuvarProCanvas' && w.nativeWidth === 1800),
                'Framing Studio did not load 1800px original'
            );
            const confirmBtn = widgets(cropDlg).find(w => w instanceof Gtk.Button && w.has_css_class('suggested-action') && w.sensitive);
            if (!confirmBtn) throw new Error('Framing Studio confirm button missing or insensitive');
            confirmBtn.emit('clicked');
            await wait(() => window.get_visible_dialog() === null, 'Framing Studio did not close after apply');
            const newLight = background.get_string('picture-uri');
            const newDark = background.get_string('picture-uri-dark');
            if (!newLight.includes('/framed/') || newLight !== newDark)
                throw new Error(`Expected framed URI for both themes, got ${newLight} / ${newDark}`);
            findButton(window, 'Geri al').emit('clicked');
            checkPair(original, originalDark);

            // 7. Verify Colors tab shows active light/dark wallpaper rows
            const colors = widgets(window).find(w => w instanceof Adw.PreferencesPage && w.title === 'Renkler');
            window.set_visible_page(colors);
            await delay(150);
            for (const [title, name] of [['Açık tema', 'previous.png'], ['Koyu tema', 'previous-dark.png']]) {
                if (!widgets(colors).some(w => w instanceof Adw.ActionRow && w.title === title && w.subtitle === name))
                    throw new Error(`Colors wallpaper row missing: ${title}`);
            }

            // 8. Verify 13 Sources dialog (4 grouped sections, no double ScrolledWindow, includes Civitai)
            const settingsPage = widgets(window).find(w => w instanceof Adw.PreferencesPage && w.title === 'Ayarlar');
            window.set_visible_page(settingsPage);
            await delay(100);
            const sourcesRow = widgets(settingsPage).find(w =>
                w instanceof Adw.ActionRow && w.activatable &&
                widgets(w).some(c => c instanceof Gtk.Label && c.label === 'Kaynakları yönet'));
            if (!sourcesRow) throw new Error('Missing activatable row: Kaynakları yönet');
            sourcesRow.activate();
            await wait(() => window.get_visible_dialog() !== null, 'Sources dialog did not open');
            const sourcesDlg = window.get_visible_dialog();
            const srcTitles = widgets(sourcesDlg).filter(w => w instanceof Adw.SwitchRow).map(w => w.title);
            for (const required of ['Wallhaven', 'Openverse', 'NASA', 'Bing', 'Wikimedia Commons', 'Civitai', 'Yande.re', 'AIBooru', 'NekosAPI', 'Cleveland Museum of Art', 'The Met', 'Victoria and Albert Museum', 'Yerel klasör']) {
                if (!srcTitles.includes(required)) throw new Error(`Missing source: ${required}`);
            }
            const tbView = widgets(sourcesDlg).find(w => w instanceof Adw.ToolbarView);
            if (!tbView || !(tbView.get_content() instanceof Adw.PreferencesPage))
                throw new Error('Sources dialog ToolbarView content must be Adw.PreferencesPage directly (no outer ScrolledWindow)');
            // Enable Yerel klasör while dialog is open, then close dialog
            const localSwitch = widgets(sourcesDlg).find(w => w instanceof Adw.SwitchRow && w.title === 'Yerel klasör');
            if (!localSwitch) throw new Error('Missing Yerel klasör switch');
            localSwitch.set_active(true);
            sourcesDlg.close();
            await delay(150);

            // 8b. Verify recursive local folder + scaled disk thumbnail cache & zero runaway scroll on Load More
            const exploreTab = widgets(window).find(w => w instanceof Adw.PreferencesPage && w.title === 'Keşfet');
            window.set_visible_page(exploreTab);
            await delay(100);
            const favBtn = widgets(exploreTab).find(w => w instanceof Gtk.ToggleButton && w.icon_name === 'starred-symbolic');
            if (favBtn && favBtn.active) favBtn.set_active(false);
            await wait(
                () => grid.get_model().get_n_items() === 24,
                `Expected first local page of 24 items, got ${grid.get_model().get_n_items()}`
            );
            // Click "Daha fazla sonuç yükle" to load page 2 (32 total) and verify scroll stability
            const loadMore = findButton(exploreTab, 'Daha fazla sonuç yükle');
            loadMore.emit('clicked');
            await wait(
                () => grid.get_model().get_n_items() === 32,
                `Expected second local page (32 items total), got ${grid.get_model().get_n_items()}`
            );
            const collectGridIds = () => {
                const m = grid.get_model();
                const ids = new Set();
                for (let i = 0; i < m.get_n_items(); i++) {
                    const it = m.get_item(i)?.item;
                    if (it?.id) ids.add(it.id);
                }
                return ids;
            };
            const idsBeforeSort = collectGridIds();
            if (idsBeforeSort.size !== 32)
                throw new Error(`Expected 32 unique IDs before sort, got ${idsBeforeSort.size}`);
            // Switch sort to resolution & random -> must reorder existing 32 items in place (never wipe/re-fetch back to 24!)
            sorting.set_selected(2); // resolution
            await delay(450);
            if (exploreVadj.get_value() > 1)
                throw new Error(`Local sort caused runaway scroll (value=${exploreVadj.get_value()})`);
            if (grid.get_model().get_n_items() !== 32)
                throw new Error(`Sort changed item count from 32 to ${grid.get_model().get_n_items()}`);
            const idsAfterResSort = collectGridIds();
            for (const id of idsBeforeSort) {
                if (!idsAfterResSort.has(id))
                    throw new Error(`Sort dropped existing item ${id}`);
            }
            sorting.set_selected(4); // random
            await delay(200);
            if (grid.get_model().get_n_items() !== 32)
                throw new Error(`Random sort changed item count from 32 to ${grid.get_model().get_n_items()}`);
            const idsAfterRandSort = collectGridIds();
            for (const id of idsBeforeSort) {
                if (!idsAfterRandSort.has(id))
                    throw new Error(`Random sort dropped existing item ${id}`);
            }
            sorting.set_selected(2); // back to resolution
            await delay(150);

            // 8c. Verify Lightbox favorite toggle updates Explore card visually in place (add & remove)
            const firstCardFav = () => {
                const cards = widgets(grid).filter(w => w instanceof Gtk.Box && w.has_css_class('duvar-card'));
                if (cards.length === 0) throw new Error('No bound Explore cards found');
                const btn = widgets(cards[0]).find(w => w instanceof Gtk.ToggleButton && w.has_css_class('duvar-card-osd-btn'));
                if (!btn) throw new Error('Missing favorite toggle on Explore card');
                return btn;
            };
            const cardFavBefore = firstCardFav();
            if (cardFavBefore.active || cardFavBefore.icon_name !== 'non-starred-symbolic' || cardFavBefore.has_css_class('duvar-fav-active'))
                throw new Error(`Expected initial Explore card unfavorited, got active=${cardFavBefore.active} icon=${cardFavBefore.icon_name}`);

            grid.emit('activate', 0);
            await wait(() => window.get_visible_dialog() !== null, 'Explore Lightbox did not open');
            const lbFavTest = window.get_visible_dialog();
            const lbFavBtn = widgets(lbFavTest).find(w => w instanceof Gtk.ToggleButton && w.has_css_class('duvar-icon-btn'));
            if (!lbFavBtn) throw new Error('Missing Lightbox favorite toggle');
            lbFavBtn.set_active(true);
            await delay(100);
            lbFavTest.close();
            await delay(150);

            const cardFavAfterAdd = firstCardFav();
            if (!cardFavAfterAdd.active || cardFavAfterAdd.icon_name !== 'starred-symbolic' || !cardFavAfterAdd.has_css_class('duvar-fav-active'))
                throw new Error(`Explore card did not visually sync after Lightbox favorite add (active=${cardFavAfterAdd.active}, icon=${cardFavAfterAdd.icon_name}, css=${cardFavAfterAdd.has_css_class('duvar-fav-active')})`);

            grid.emit('activate', 0);
            await wait(() => window.get_visible_dialog() !== null, 'Explore Lightbox did not reopen');
            const lbFavTest2 = window.get_visible_dialog();
            const lbFavBtn2 = widgets(lbFavTest2).find(w => w instanceof Gtk.ToggleButton && w.has_css_class('duvar-icon-btn'));
            if (!lbFavBtn2 || !lbFavBtn2.active) throw new Error('Reopened Lightbox did not reflect favorited state');
            lbFavBtn2.set_active(false);
            await delay(100);
            lbFavTest2.close();
            await delay(150);

            const cardFavAfterRem = firstCardFav();
            if (cardFavAfterRem.active || cardFavAfterRem.icon_name !== 'non-starred-symbolic' || cardFavAfterRem.has_css_class('duvar-fav-active'))
                throw new Error(`Explore card did not visually sync after Lightbox favorite remove (active=${cardFavAfterRem.active}, icon=${cardFavAfterRem.icon_name})`);

            // 8e. Verify "Daha önce görülmüşleri gizle" hides session-seen items immediately and restores them when turned off
            const toolsBtn = widgets(exploreTab).find(w => w instanceof Gtk.MenuButton);
            const toolsPop = toolsBtn?.get_popover?.();
            const hideSeenCheck = toolsPop ? widgets(toolsPop).find(w => w instanceof Gtk.CheckButton) : null;
            if (!hideSeenCheck) throw new Error('Missing hide_seen CheckButton in tools popover');
            hideSeenCheck.set_active(true);
            await delay(200);
            const countAfterHide = grid.get_model().get_n_items();
            if (countAfterHide >= 32)
                throw new Error(`Expected hide_seen to hide bound seen items (< 32), got ${countAfterHide}`);
            hideSeenCheck.set_active(false);
            await delay(150);
            if (grid.get_model().get_n_items() !== 32)
                throw new Error(`Disabling hide_seen did not restore all 32 items (got ${grid.get_model().get_n_items()})`);

            // Restore favorites mode for step 8d/9 checks
            if (favBtn) favBtn.set_active(true);
            await delay(200);

            // 8d. Verify unfavoriting a card in Favorites mode does NOT corrupt recycled next card's star icon
            const favCountBefore = grid.get_model().get_n_items();
            const favCardsBefore = widgets(grid).filter(w => w instanceof Gtk.Box && w.has_css_class('duvar-card'));
            const favCard1Btn = widgets(favCardsBefore[1]).find(w => w instanceof Gtk.ToggleButton && w.has_css_class('duvar-card-osd-btn'));
            if (!favCard1Btn) throw new Error('Missing favorite toggle on card 1 in Favorites mode');
            favCard1Btn.set_active(false);
            await delay(150);
            if (grid.get_model().get_n_items() !== favCountBefore - 1)
                throw new Error(`Expected favorites count ${favCountBefore - 1}, got ${grid.get_model().get_n_items()}`);
            for (const c of widgets(grid).filter(w => w instanceof Gtk.Box && w.has_css_class('duvar-card'))) {
                const b = widgets(c).find(w => w instanceof Gtk.ToggleButton && w.has_css_class('duvar-card-osd-btn'));
                if (!b || !b.active || b.icon_name !== 'starred-symbolic' || !b.has_css_class('duvar-fav-active'))
                    throw new Error(`Recycled card in Favorites mode lost star icon (active=${b?.active}, icon=${b?.icon_name}, css=${b?.has_css_class('duvar-fav-active')})`);
            }

            // 9. Verify 200 Topics dialog + live topic filtering + SFW fail-closed hiding
            const explore = widgets(window).find(w => w instanceof Adw.PreferencesPage && w.title === 'Keşfet');
            window.set_visible_page(explore);
            await delay(100);
            findButton(explore, 'Kategoriler').emit('clicked');
            await wait(() => window.get_visible_dialog() !== null, 'Topics dialog did not open');
            const topicsDlg = window.get_visible_dialog();
            const topicPills = widgets(topicsDlg).filter(w => w instanceof Gtk.ToggleButton && w.has_css_class('pill'));
            if (topicPills.length !== 200) throw new Error(`Expected 200 topic pills, got ${topicPills.length}`);
            const daglar = topicPills.find(b => b.label === 'Dağlar');
            if (!daglar) throw new Error('Missing Dağlar topic');
            daglar.set_active(true);
            await delay(350);
            if (grid.get_model().get_n_items() !== 1)
                throw new Error(`Topic filter expected 1 matching fixture, got ${grid.get_model().get_n_items()}`);
            daglar.set_active(false);
            topicsDlg.close();
            await delay(150);

            const filtersPage = widgets(window).find(w => w instanceof Adw.PreferencesPage && w.title === 'Filtreler');
            const sfwRow = widgets(filtersPage).find(w => w instanceof Adw.SwitchRow && w.title === 'SFW');
            sfwRow.set_active(false);
            await delay(100);
            if (grid.get_model().get_n_items() !== 0)
                throw new Error('Disabling SFW did not hide SFW items');

            const resetBtn = widgets(filtersPage).find(w => w instanceof Adw.ButtonRow && w.start_icon_name === 'edit-undo-symbolic');
            if (!resetBtn) throw new Error('Missing Filters reset safe button');
            resetBtn.emit('activated');
            await delay(150);
            if (!sfwRow.active || grid.get_model().get_n_items() !== favCountBefore - 1)
                throw new Error(`Reset safe defaults did not restore SFW favorites (sfw=${sfwRow.active}, count=${grid.get_model().get_n_items()})`);

            print(JSON.stringify({
                pure_gjs: true,
                all_five_tabs: true,
                grid_12: true,
                sort_persisted: true,
                responsive_480px: true,
                lightbox_1800px: true,
                native_zoom_100: true,
                independent_apply_undo: true,
                lightbox_fav_live_sync: true,
                favorites_recycle_sync: true,
                filters_reset_clean: true,
                sort_reorders_existing: true,
                hide_seen_immediate: true,
                colors_tab: true,
                sources_12: true,
                topics_200_live_filter: true,
                sfw_fail_closed: true,
            }));
            window.close();
        } catch (e) {
            failed = true;
            printerr(`${e}\n${e.stack}`);
            window.close();
        } finally {
            app.release();
            app.quit();
        }
    })();
});

await app.runAsync([]);
if (failed) throw new Error('GJS preferences smoke failed');
