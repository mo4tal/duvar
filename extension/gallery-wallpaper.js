import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {applyWallpaper, defaultDownloadDir, loadConfig} from './gallery/store.js';

function canonicalPath(path, testFlag) {
    const resolved = GLib.canonicalize_filename(path, null);
    if (!resolved || !GLib.file_test(resolved, testFlag))
        return null;
    return resolved;
}

export function addWallpaperAction(group, window, settings, mode, title, isClosed, t = null) {
    const label = t ? t('colors.pick_for_theme', {title}) : `${title} için uygula`;
    const dialogTitle = t ? t('colors.choose_for_theme', {title}) : `${title} için görsel seç`;
    const action = new Adw.ButtonRow({title: label, start_icon_name: 'folder-open-symbolic'});
    action.connect('activated', () => {
        const config = loadConfig();
        const defaultFolderPath = config.local_directory || config.download_directory || defaultDownloadDir();
        const initialDir = GLib.file_test(defaultFolderPath, GLib.FileTest.IS_DIR)
            ? Gio.File.new_for_path(defaultFolderPath)
            : Gio.File.new_for_path(GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) || GLib.get_home_dir());
        const dialog = new Gtk.FileDialog({title: dialogTitle, initial_folder: initialDir, accept_label: action.title});
        const filter = new Gtk.FileFilter();
        filter.add_pixbuf_formats();
        const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
        filters.append(filter);
        dialog.set_filters(filters);
        dialog.open(window, null, (self, res) => {
            try {
                const file = self.open_finish(res);
                if (isClosed()) return;
                const rawPath = file?.get_path();
                const target = rawPath ? canonicalPath(rawPath, GLib.FileTest.IS_REGULAR) : null;
                if (!target) {
                    window.add_toast(new Adw.Toast({title: t ? t('colors.err_pick_failed') : 'Could not select image.'}));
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
