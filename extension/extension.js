import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ThemeManager} from './lib/themeManager.js';

export default class Duvar extends Extension {
    enable() {
        this._manager = new ThemeManager(this.getSettings(), this.path);
        this._manager.enable();
    }

    disable() {
        this._manager.disable();
        this._manager = null;
    }
}
