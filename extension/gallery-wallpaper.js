import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {applyWallpaper} from './gallery/store.js';

function canonical(path) {
    const resolved = GLib.canonicalize_filename(path, null);
    if (!resolved || !GLib.file_test(resolved, GLib.FileTest.IS_REGULAR))
        return Promise.reject(new Error('Path could not be resolved'));
    return Promise.resolve(resolved);
}

export function addWallpaperAction(group, window, settings, mode, title, isClosed, t = null) {
    const label = t ? t('colors.pick_for_theme', {title}) : `${title} için uygula`;
    const dialogTitle = t ? t('colors.choose_for_theme', {title}) : `${title} için görsel seç`;
    const action = new Adw.ButtonRow({title: label, start_icon_name: 'folder-open-symbolic'});
    action.connect('activated', () => {
        let config = {};
        try { config = JSON.parse(settings.get_string('configuration')) ?? {}; } catch {}
        const pictures = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ||
            GLib.build_filenamev([GLib.get_home_dir(), 'Pictures']);
        const folder = Gio.File.new_for_path(config.local_directory || config.download_directory ||
            GLib.build_filenamev([pictures, 'Duvar']));
        const dialog = new Gtk.FileDialog({title: dialogTitle, initial_folder: folder, accept_label: action.title});
        const filter = new Gtk.FileFilter();
        filter.add_pixbuf_formats();
        const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
        filters.append(filter);
        dialog.set_filters(filters);
        dialog.open(window, null, async (self, res) => {
            try {
                const file = self.open_finish(res);
                const [root, target] = file.get_path()
                    ? await Promise.all([canonical(folder.get_path()), canonical(file.get_path())]) : [];
                if (isClosed()) return;
                if (!root || !target.startsWith(`${root.replace(/\/$/, '')}/`)) {
                    window.add_toast(new Adw.Toast({title: t ? t('colors.err_pick_folder') : 'Choose an image inside your wallpaper folder.'}));
                    return;
                }
                const uri = Gio.File.new_for_path(target).get_uri();
                applyWallpaper(uri, mode === 'dark' ? 'dark' : 'light');
                const toastKey = mode === 'dark' ? 'lightbox.toast_dark_set' : 'lightbox.toast_light_set';
                window.add_toast(new Adw.Toast({title: t ? t(toastKey) : 'Wallpaper updated.'}));
            } catch (e) {
                if (!isClosed() && !e.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                    window.add_toast(new Adw.Toast({title: t ? t('colors.err_pick_failed') : 'Could not select image.'}));
            }
        });
    });
    group.add(action);
}
