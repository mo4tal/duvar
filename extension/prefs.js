import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {populateGallery} from './prefs/gallery/index.js';
import {addPalettePage} from './prefs/palettePage.js';
import {addWallpaperAction} from './prefs/wallpaperPicker.js';

export default class DuvarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const display = Gdk.Display.get_default();
        if (display)
            Gtk.IconTheme.get_for_display(display).add_search_path(`${this.path}/icons`);
        window.set_icon_name('io.github.mo4tal.Duvar');
        window.set_default_size(1060, 760);
        const settings = this.getSettings();
        populateGallery(window, settings, this.path);
        addPalettePage(window, settings, this.path, addWallpaperAction);
    }
}
