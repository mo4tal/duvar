import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {gtkCss} from './gtkCss.js';

const CSS_IMPORT = '/* Duvar palette — managed import */\n@import url("duvar-palette.css");\n';

export class AdwaitaSync {
    constructor(writeCss) {
        this._writeCss = writeCss;
        this._adwaitaPair = null;
        this._adwaitaReady = false;
    }

    invalidate() {
        this._adwaitaReady = false;
    }

    resetState() {
        this._adwaitaPair = null;
        this._adwaitaReady = false;
    }

    sync(pair) {
        const raw = pair ? JSON.stringify([pair.light, pair.dark]) : null;
        if (pair && this._adwaitaReady && this._adwaitaPair === raw)
            return true;

        const dir = GLib.build_filenamev([GLib.get_user_config_dir(), 'gtk-4.0']);
        const path = `${dir}/gtk.css`;
        const companion = `${dir}/duvar-palette.css`;
        const file = Gio.File.new_for_path(path);

        let previous = null;
        try {
            const info = file.query_info('standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
            if (info.get_file_type() !== Gio.FileType.REGULAR)
                return false;
            const [, bytes] = file.load_contents(null);
            previous = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
        } catch (error) {
            if (!(error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)))
                throw error;
        }

        const original = previous ? previous.replace(CSS_IMPORT, '') : '';
        if (!pair) {
            if (previous !== null && original !== previous) {
                if (!GLib.file_test(companion, GLib.FileTest.IS_SYMLINK))
                    this._writeCss(companion, '/* Duvar palette disabled. */\n');
                this._writeCss(path, original);
            }
            this._adwaitaPair = null;
            this._adwaitaReady = false;
            return true;
        }

        if (/rewaita/i.test(original) || original.startsWith('\uFEFF') || /^\s*@charset/i.test(original))
            return false;

        if (GLib.mkdir_with_parents(dir, 0o700) !== 0)
            throw new Error(`Cannot create ${dir}`);

        const missingCompanion = !GLib.file_test(companion, GLib.FileTest.IS_REGULAR);
        if (this._adwaitaPair !== raw || missingCompanion) {
            const rules = gtkCss(pair.light, false, true, false, false) +
                `@media (prefers-color-scheme: dark) {\n${gtkCss(pair.dark, true, true, false, false)}}\n`;
            if (GLib.file_test(companion, GLib.FileTest.IS_SYMLINK))
                return false;
            this._writeCss(companion, rules);
            this._adwaitaPair = raw;
        }

        const next = CSS_IMPORT + original;
        if (previous !== next)
            this._writeCss(path, next);

        this._adwaitaReady = true;
        return true;
    }
}
