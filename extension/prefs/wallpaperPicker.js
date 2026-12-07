import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {openWallpaperCropper} from './gallery/cropper.js';
import {applyWallpaper, defaultDownloadDir, loadConfig, saveConfigAsync} from './gallery/store.js';

function canonicalPath(path, testFlag) {
    const resolved = GLib.canonicalize_filename(path, null);
    if (!resolved || !GLib.file_test(resolved, testFlag))
        return null;
    return resolved;
}

export function addWallpaperAction(group, window, settings, mode, title, cancellable, t = null) {
    const targetMode = mode === 'both' ? 'both' : mode === 'dark' ? 'dark' : 'light';
    const label = targetMode === 'both'
        ? (t ? t('colors.pick_for_both') : `${title} için uygula`)
        : (t ? t('colors.pick_for_theme', {title}) : `${title} için uygula`);
    const dialogTitle = targetMode === 'both'
        ? (t ? t('colors.choose_for_both') : `${title} için görsel seç`)
        : (t ? t('colors.choose_for_theme', {title}) : `${title} için görsel seç`);
    const iconName = targetMode === 'both'
        ? 'preferences-desktop-wallpaper-symbolic'
        : 'folder-open-symbolic';

    const action = new Adw.ButtonRow({
        title: label,
        start_icon_name: iconName,
        css_classes: targetMode === 'both' ? ['suggested-action'] : [],
    });

    action.connect('activated', () => {
        const config = loadConfig();
        const defaultFolderPath = config.local_directory || config.download_directory || defaultDownloadDir();
        const initialDir = GLib.file_test(defaultFolderPath, GLib.FileTest.IS_DIR)
            ? Gio.File.new_for_path(defaultFolderPath)
            : Gio.File.new_for_path(
                GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) || GLib.get_home_dir()
            );
        const dialog = new Gtk.FileDialog({
            title: dialogTitle,
            initial_folder: initialDir,
            accept_label: action.title,
        });
        const filter = new Gtk.FileFilter();
        filter.add_pixbuf_formats();
        const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
        filters.append(filter);
        dialog.set_filters(filters);

        dialog.open(window, cancellable, (self, res) => {
            try {
                const file = self.open_finish(res);
                if (cancellable.is_cancelled())
                    return;
                const rawPath = file?.get_path();
                const target = rawPath ? canonicalPath(rawPath, GLib.FileTest.IS_REGULAR) : null;
                if (!target) {
                    window.add_toast(new Adw.Toast({
                        title: t ? t('colors.err_pick_failed') : 'Could not select image.',
                    }));
                    return;
                }
                const uri = Gio.File.new_for_path(target).get_uri();
                if (config.behavior?.crop_on_apply !== false && t) {
                    const minimalState = {
                        t,
                        config,
                        toast: msg => window.add_toast(new Adw.Toast({title: String(msg), timeout: 3})),
                        onConfigChanged: () => saveConfigAsync(config).catch(err => console.error(err)),
                    };
                    openWallpaperCropper(window, minimalState, uri, targetMode);
                    return;
                }
                applyWallpaper(uri, targetMode);
                const toastKey = targetMode === 'dark'
                    ? 'lightbox.toast_dark_set'
                    : targetMode === 'both' ? 'lightbox.toast_both_set' : 'lightbox.toast_light_set';
                window.add_toast(new Adw.Toast({title: t ? t(toastKey) : 'Wallpaper updated.'}));
            } catch (error) {
                if (cancellable.is_cancelled())
                    return;
                if (error instanceof GLib.Error && error.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                    return;
                window.add_toast(new Adw.Toast({
                    title: t ? t('colors.err_pick_failed') : 'Could not select image.',
                }));
            }
        });
    });

    group.add(action);
}
