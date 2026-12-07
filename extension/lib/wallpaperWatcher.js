import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {
    colors, paletteRevision, profiles, validAnalysis, validHues, wallpaperPair,
} from './paletteMath.js';

export class WallpaperWatcher {
    constructor(settings, bgSettings, extPath, onUpdateRequested) {
        this._settings = settings;
        this._bg = bgSettings;
        this._extPath = extPath;
        this._onUpdateRequested = onUpdateRequested;
        this._wallpaperTimer = 0;
        this._workerTimer = 0;
        this._worker = null;
        this._wallpaperJob = null;
        this._cancellable = new Gio.Cancellable();
    }

    wallpapers() {
        const fallback = this._bg.get_string('primary-color');
        return wallpaperPair(
            this._bg.get_string('picture-uri'),
            this._bg.get_string('picture-uri-dark'),
            fallback
        );
    }

    hasPendingTimer() {
        return this._wallpaperTimer !== 0;
    }

    schedule() {
        if (this._wallpaperTimer) {
            GLib.Source.remove(this._wallpaperTimer);
            this._wallpaperTimer = 0;
        }
        this._wallpaperTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._wallpaperTimer = 0;
            this._onUpdateRequested();
            return GLib.SOURCE_REMOVE;
        });
    }

    sync() {
        const s = this._settings;
        if (!s.get_boolean('palette-enabled') || !s.get_boolean('palette-follow')) {
            this.stopWorker();
            this._wallpaperJob = null;
            return;
        }
        if (this._wallpaperTimer)
            return;

        let saved = null;
        const rawColors = s.get_string('palette-colors');
        if (rawColors) {
            try {
                saved = JSON.parse(rawColors);
            } catch (error) {
                console.error('Duvar palette-colors parse:', error);
            }
        }

        const uris = this.wallpapers();
        const job = JSON.stringify(uris);
        if (job === this._wallpaperJob)
            return;

        this.stopWorker();
        this._wallpaperJob = job;

        if (saved?.revision === paletteRevision && uris.every((uri, i) => uri === saved.wallpapers?.[i]))
            return;

        if (uris.some(uri => !uri || (!uri.startsWith('file:') && !uri.startsWith('color:')))) {
            s.set_string('palette-status', 'status:no_local');
            return;
        }

        const worker = this._worker = Gio.Subprocess.new(
            ['gjs', '-m', `${this._extPath}/lib/wallpaperWorker.js`, ...uris],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE
        );

        if (this._workerTimer) {
            GLib.Source.remove(this._workerTimer);
            this._workerTimer = 0;
        }
        this._workerTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
            this._workerTimer = 0;
            worker.force_exit();
            return GLib.SOURCE_REMOVE;
        });

        worker.communicate_utf8_async(null, this._cancellable, (_worker, result) => {
            if (this._cancellable.is_cancelled() || worker !== this._worker)
                return;
            if (this._workerTimer) {
                GLib.Source.remove(this._workerTimer);
                this._workerTimer = 0;
            }
            this._worker = null;

            if (!s.get_boolean('palette-enabled') || !s.get_boolean('palette-follow') ||
                job !== JSON.stringify(this.wallpapers())) {
                this._wallpaperJob = null;
                return;
            }

            try {
                const [, output] = worker.communicate_utf8_finish(result);
                if (!worker.get_successful())
                    throw new Error('Worker failed');
                const parsed = JSON.parse(output);
                if (!validAnalysis(parsed) && !validHues(parsed))
                    throw new Error('Invalid palette worker result');

                const hues = parsed.map(item => (item && typeof item === 'object' ? item.hue : item));
                let latest = null;
                const latestRaw = s.get_string('palette-colors');
                if (latestRaw) {
                    try {
                        latest = JSON.parse(latestRaw);
                    } catch (error) {
                        console.error('Duvar latest palette-colors parse:', error);
                    }
                }

                const profile = Number.isInteger(latest?.profile) && profiles[latest.profile] ? latest.profile : 0;
                const payload = {
                    light: colors(parsed[0], profile, false),
                    dark: colors(parsed[1], profile, true),
                    profile,
                    hues,
                    ...(validAnalysis(parsed) ? {analysis: parsed} : {}),
                    wallpapers: uris,
                    revision: paletteRevision,
                };
                if (!s.set_string('palette-colors', JSON.stringify(payload)))
                    throw new Error('Palette settings are locked');
            } catch (error) {
                console.error('Duvar wallpaper palette:', error);
                s.set_string('palette-status', 'status:analyze_failed');
            }
        });
    }

    stopWorker() {
        if (this._workerTimer) {
            GLib.Source.remove(this._workerTimer);
            this._workerTimer = 0;
        }
        const worker = this._worker;
        this._worker = null;
        if (worker)
            worker.force_exit();
    }

    destroy() {
        this._cancellable.cancel();
        if (this._wallpaperTimer) {
            GLib.Source.remove(this._wallpaperTimer);
            this._wallpaperTimer = 0;
        }
        this.stopWorker();
        this._wallpaperJob = null;
        this._settings = null;
        this._bg = null;
        this._onUpdateRequested = null;
    }
}
