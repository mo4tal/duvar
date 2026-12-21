<div align="center">

<a href="https://github.com/mo4tal/duvar">
  <img src="docs/banner.svg" alt="Duvar — Adaptive OKLab Color Engine & Pure-GJS Wallpaper Gallery for GNOME" width="100%" />
</a>

<br /><br />

**English** · [**Türkçe**](README.tr.md)

<br />

[![CI](https://img.shields.io/github/actions/workflow/status/mo4tal/duvar/ci.yml?style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/mo4tal/duvar/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/mo4tal/duvar?style=for-the-badge&color=3584e4&label=Release)](https://github.com/mo4tal/duvar/releases)
[![GNOME Shell 51](https://img.shields.io/badge/GNOME%20Shell-51-4a86cf?style=for-the-badge&logo=gnome&logoColor=white)](https://extensions.gnome.org/)
[![Pure GJS + GTK 4](https://img.shields.io/badge/Pure%20GJS%20%2B%20GTK%204-Zero%20Binaries-2ec27e?style=for-the-badge&logo=javascript&logoColor=white)](extension/prefs.js)
[![10 Languages](https://img.shields.io/badge/Languages-10%20Built--in-a855f7?style=for-the-badge)](locales/README.md)
[![GPL-3.0-or-later](https://img.shields.io/badge/License-GPL--3.0--or--later-f97316?style=for-the-badge)](LICENSE)

<br />

[Quick Install](#-quick-install) · [Recommended Desktop Setup](#-recommended-gnome-desktop-bundle) · [Features](#-highlights) · [42-Browser Sync](#-universal-42-browser-oklab-theme-engine) · [Sources](#-206-official-sources--custom-reddit) · [Languages](#-10-built-in-languages) · [Build from Source](#-build-from-source)

</div>

<br />

> **Duvar** brings a fast, **pure-GJS (GTK 4 + Libadwaita + Soup 3)** multi-source wallpaper gallery and an **OKLab adaptive color engine** directly into GNOME’s own extension preferences window — with **zero compiled binaries**, **zero background daemons**, **zero tray icons**, and **crystal-clear floating glass top-bar capsules** that stay legible on any wallpaper. Ready for **extensions.gnome.org** across every CPU architecture.

<br />

<div align="center">
  <img src="docs/screenshots/en/explore.png" alt="Duvar Explore Gallery (English UI)" width="920" />
</div>

<br />

---

## ✨ Highlights

### 🎨 OKLab Color Engine & Floating Glass Top-Bar Capsules

Ever switched to a pitch-black wallpaper in Light Mode (or a bright wallpaper in Dark Mode) only to watch your GNOME top bar become unreadable? Duvar solves this from first principles.

<div align="center">
  <img src="docs/screenshots/en/colors.png" alt="Duvar Colors Tab — Live Light & Dark Top-Bar Capsule Previews" width="900" />
</div>

- **Perceptual OKLab clustering & 16-slice luminance profiling:** Analyzes light and dark wallpapers independently in an isolated subprocess (`palette-worker.js`) using perceptual `sqrt`-luminance histograms, gamut-safe centroid hue mapping, and minimal AMOLED neon accent preservation.
- **Floating glass top-bar capsules:** Wraps top-bar items in subtle, ambient-tinted glass pills with balanced symmetric vertical bounds (`2px` top/bottom inset) in both Light and Dark modes. Switch live between **Floating Capsule**, **Smart Capsule**, **Top Scrim**, and **Plain Ink** — plus **Subtle**, **Balanced**, or **Crisp** glass density, and an optional **Merge Adjacent Capsules** toggle that seamlessly joins neighboring capsules in the same panel section (RTL-aware, Overview/Lock-safe).
- **Works with or without User Themes:** Loads GNOME Shell CSS directly via `St.Theme.load_stylesheet`, and seamlessly cooperates when User Themes or Blur my Shell are active.
- **10 curated palette characters & layered theming:** Styles GNOME Shell, GTK 3/4, optional Libadwaita (`@media (prefers-color-scheme: dark)`), **42 Linux web browsers**, native Ghostty terminal themes (`palette-ghostty`), and optional Antigravity App live themes (`palette-antigravity`).
- **Flicker-free, low-latency Dark/Light switching:** Synchronizes `gtk-theme` synchronously at `0 ms` with `color-scheme` (eliminating Dark→Light flashes in Chromium/Helium, Firefox, Electron, Qt, and GTK apps), pre-stages Direct Shell stylesheets, uses zero-disk-I/O mode-switch fast paths, schedules Shell updates at `PRIORITY_HIGH_IDLE`, and keeps vanilla Libadwaita `AdwSpinRow`/`AdwEntryRow` rows free of stray background boxes.

### 🌐 Universal 42-Browser OKLab Theme Engine

Enable **Colors → Theme Web Browsers (42 browsers)** (`palette-browsers`) to harmonize your Light & Dark wallpaper palettes across **42 Linux browsers** (Native, Flatpak, and Snap) with zero background daemon and **100% lossless restore**:

- **Chromium & Blink (20 browsers):** Helium Browser, Brave, Chromium, Google Chrome, Ungoogled Chromium, Microsoft Edge, Opera, Thorium, Cromite, Iridium, SRWare Iron, Slimjet, Yandex Browser, Naver Whale, Ulaa, Sidekick, Wavebox, Supermium, Catsxp, and Tempest — receives live `< 50 ms` GTK4/GTK3 color-mixer updates (`notebook`, `headerbar`, `menubar`, `treeview`, `selection`, `scrollbar`), automatically falls back to Material You `user_color2` + `color_variant2` on isolated Flatpak installs lacking `xdg-data/themes`, clears stale Web Store `Cached Theme.pak` entries, and exports unpacked Manifest V3 reference themes under `~/.local/share/duvar/browser-themes/`.
- **PID-Namespace & Lock-Safe Transitions:** Verifies both host PID/UID (`/proc/<pid>`) and Flatpak `bwrapinfo.json` (`child-pid`) before touching `Preferences` (`0600`). Running browsers are never corrupted by shutdown overwrite races — a `Gio.FileMonitor` on `SingletonLock` completes pending syncs or restores automatically the instant the browser exits, while repeated identical syncs take an `O(1)` zero-disk-I/O fast path.
- **Vivaldi:** Live dual-mode `@media (prefers-color-scheme)` CSS (`duvar-palette.css`, respecting existing `custom_ui_css_dir`) plus importable `Duvar-light.json` / `Duvar-dark.json` theme manifests.
- **Firefox & Gecko (13 browsers):** Mozilla Firefox, Zen Browser (`--zen-primary-color` / `--zen-themed-toolbar-bg`), Floorp (`--floorp-tab-panel-bg`), LibreWolf, Waterfox, Mullvad Browser, Tor Browser (strict privacy isolation: `userChrome.css` only, never writes `user.js` or `userContent.css`), Firedragon, Mercury, GNU IceCat, Midori, Pale Moon, and Basilisk — preserving existing CSS with BOM/`@charset`/`@namespace`-safe ordering.
- **WebKitGTK, Libadwaita, QtWebEngine & Keyboard-First (8 browsers):** GNOME Web (Epiphany) and Tangram (native + Flatpak GTK4 CSS), Qutebrowser (`duvar_theme.py` with live GNOME `color-scheme` lookup + `autoconfig.yml` safety), Vieb (`colors/duvar.css`), Nyxt (`duvar-theme.lisp`), Luakit (native `theme.lua` without shadowing `rc.lua`), Falkon (`themes/Duvar`), and Otter Browser (`duvar-style.css`).
- **Per-Browser Controls & Searchable Catalog:** Toggle detected browsers individually under the expandable row or search all 42 browsers by name/engine in the **All supported browsers (42)** dialog, or inspect/sync via `gjs -m integrations/browser-sync.js [--list | --status | --once | --restore]`.

<br />

### 🔍 Loupe-Grade Pro Canvas Lightbox & Screen-Resolution Framing Studio

<div align="center">
  <img src="docs/screenshots/en/lightbox.png" alt="Duvar Pro Lightbox Preview" width="900" />
</div>

- **GPU-accelerated `DuvarProCanvas`:** Smooth VSync spring zoom (`0.05×`–`12.0×`) anchored under your cursor, inertial fling panning, Spacebar hand tool, middle-mouse pan, double-click Fit↔`100%`, pixel grid at `>=6×` zoom, interactive **Navigator minimap**, `90°` rotation (`R`/`Shift+R`), horizontal/vertical flip (`H`/`V`), checkerboard transparency toggle (`T`), and slide-in metadata/monitor-compatibility drawer (`I`).
- **Screen-Resolution Framing Studio (`C` or Apply Both):** Multi-monitor & fractional-scale aware 8-handle aspect-locked cropper with magnetic center/edge snap guides, 4 smart presets (`Fit Max`, `Center`, `Top Focus`, `1:1 Pixel`), composition guides (`Rule of Thirds`, `Golden Ratio`, `Center & Safe Zone`, `Diagonals`), live GNOME top-bar safe-zone preview, sharpness telemetry, and fast lossless PNG/JPEG export into `~/.local/share/duvar/framed/`.
- **Independent Light, Dark & Both targets:** Set any wallpaper specifically for Light Mode, Dark Mode, or both themes in one click — and revert instantly with **Settings → Undo Last Wallpaper**.

<br />

### ⚡ Built for Speed, Privacy & Adwaita Minimalism

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>🚀 Async Pure-GJS + Soup 3 Engine</h4>
      Separated 8-net / 3-decode LIFO thumbnail pipeline with request deduplication, pre-scaled async disk thumbnails (remote & local + Freedesktop reuse), 400-item RAM LRU, 5-minute RAM + 2-hour privacy-safe disk search cache, and zero-splice incremental appending.
    </td>
    <td width="50%" valign="top">
      <h4>🔒 Fail-Closed Safety & Clean Disk</h4>
      Starts strictly in <b>SFW</b> mode. Sensitive ratings are separate opt-in switches. Metadata stays inside <code>~/.local/share/duvar/metadata/</code> (zero JSON sidecars in your picture folders). Wallhaven keys live exclusively in your system keyring.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🧭 200 Topics, 5 GB Discovery Memory &amp; Display-Aware Ranking</h4>
      Ultra-compact (~34 bytes/item, up to 5 GB) Discovery Memory tracks seen wallpapers and local tag/provider affinity so unseen, monitor-matched 4K desktop picks rise to the top across all 5 sort modes — with a one-click <b>Hide Seen</b> toggle and cross-source deduplication.
    </td>
    <td width="50%" valign="top">
      <h4>🛡️ Single Universal EGO Package</h4>
      One ~160 KB zero-binary <code>duvar@mo4tal.github.io.shell-extension.zip</code> works identically on <code>x86_64</code>, <code>aarch64</code>, and every GNOME 51 distribution — installable directly from <b>extensions.gnome.org</b> or GitHub Releases.
    </td>
  </tr>
</table>

<details>
<summary><b>Preview the redesigned Settings & About dialog</b></summary>
<br />
<div align="center">
  <img src="docs/screenshots/en/about.png" alt="Duvar About Dialog with Adwaita App Icon" width="780" />
</div>
</details>

<br />

---

## 🚀 Quick Install

### Option 1 — Single Unified ZIP *(All 5 Tabs · Zero Binaries · EGO-Ready)*

Download `duvar@mo4tal.github.io.shell-extension.zip` (~160 KB) from [**GitHub Releases**](https://github.com/mo4tal/duvar/releases/latest) (or install directly from **extensions.gnome.org** once approved):

```sh
curl -fsSL https://github.com/mo4tal/duvar/releases/latest/download/duvar@mo4tal.github.io.shell-extension.zip -o duvar@mo4tal.github.io.shell-extension.zip
gnome-extensions install --force duvar@mo4tal.github.io.shell-extension.zip
```

Then enable **Duvar** in GNOME Extensions and click its settings gear.
*(A one-time logout/login may be required for GNOME Shell to load newly installed extension code.)*

### Option 2 — Pack Locally from Source

```sh
git clone https://github.com/mo4tal/duvar.git
cd duvar
bash distribution/pack-store.sh
gnome-extensions install --force dist/duvar@mo4tal.github.io.shell-extension.zip
```

<br />

---

## 🧩 Recommended GNOME Desktop Bundle

Want the complete glass-and-adaptive-color GNOME 51 experience out of the box? We provide an optional, **zero-sudo, rollback-safe** setup script that installs and dynamically harmonizes **5 extensions** to work seamlessly together:

1. **Duvar** (`duvar@mo4tal.github.io`) — adaptive OKLab palette + balanced floating glass top-bar capsules
2. **Blur my Shell** (`blur-my-shell@aunetx`) — dynamic Dual-Kawase blur, gradient panel, rounded blurred popups & apps
3. **User Themes** (`user-theme@gnome-shell-extensions.gcampax.github.com`) — Shell theme integration
4. **User Avatar In Quick Settings** (`quick-settings-avatar@d-go`) — clean frameless user header in Quick Settings
5. **Rounded Window Corners Native** (`rounded-window-corners@ztrahmet.github.io`) — dynamically follows Libadwaita & `gtk.css`

```sh
# Preview every action first (touches nothing):
curl -fsSL https://raw.githubusercontent.com/mo4tal/duvar/main/scripts/setup-recommended-desktop.sh | bash -s -- --dry-run

# Run interactive installation & dynamic preset setup (auto-backs up your current dconf):
curl -fsSL https://raw.githubusercontent.com/mo4tal/duvar/main/scripts/setup-recommended-desktop.sh | bash
```

> **Safety guarantees:** No `sudo`, no personal data, no hardcoded usernames/paths/tokens, preserves all of your existing extensions, and writes an automatic dconf backup with one-command `--rollback <backup-dir>`. See [scripts/setup-recommended-desktop.sh](scripts/setup-recommended-desktop.sh).

<br />

---

## 🌐 206+ Official Sources & Custom Reddit

Duvar connects exclusively to documented open APIs and curated repositories, scaling smoothly with a 12-lane concurrent search queue, per-host rate limiting, cross-mirror MD5 deduplication, Imgur removed-image filtering, and freeze-free progressive thumbnail loading:

- **Live Photography, 4K Desktop, Space & Bluesky (26 sources):** Wallhaven, Openverse, Lorem Picsum, Windows Spotlight 4K, Peapix Spotlight & Bing, Bing Daily (US / Japan / Germany UHD), iNaturalist, GBIF Wildlife, NASA Images, ESA Hubble, ESA James Webb, ESO Astronomy, Polyhaven 4K Skies & HDRI, Flickr Public Landscapes, Wikimedia Featured / Landscapes / Astrophotography / Architecture, Wikimedia Commons, Bluesky Photography / Nature / Landscape / Astrophotography
- **Live Communities & Digital Art (22 sources):** ArtStation Trending & Latest, DeviantArt (Wallpapers / Digital Art / Sci-Fi / Photography), Bluesky Art: What's Hot, Lemmy (`!wallpapers`, `!earthporn`, `!photography`, `!architecture`, `!digitalart`, `!astrophotography`, `lemmy.ml !wallpapers`), Mastodon (`#wallpaper`, `#landscape`), Fosstodon (`#photography`), E-Shuushuu (SFW), Nekos.best (SFW), e926 (SFW), Konachan (SFW), Safebooru (SFW)
- **Curated GitHub Desktop Collections (20 static repos · 7-day tree cache):** `dharmx/walls`, `whoisYoges/lwalpapers`, `BitterSweetCandyShop/wallpapers`, `Gruvbox`, `Nordic`, `FrenzyExists`, `Makccr`, `Minimalistic`, `Catppuccin Mocha`, `Linux Dynamic`, `Aesthetic`, `ML4W Hyprland`, `JaKooLit`, `Archcraft`, `Nord CTT`, `KDE Plasma`, `Catppuccin`, `Rosé Pine`, `Dracula`, `Everforest`
- **Reddit Communities (50 SFW + 50 NSFW + Unlimited Custom `r/...`):** 50 live-verified SFW desktop subreddits (`r/wallpaper`, `r/EarthPorn`, `r/WidescreenWallpaper`, `r/MinimalWallpaper`, `r/SpacePorn`, `r/CityPorn`, `r/AnimeWallpapersSFW`, `r/ImaginaryLandscapes`, …) + 50 live-verified opt-in NSFW subreddits + user-added custom `r/subreddits`. Works **without login** via the Arctic Shift public archive (no Reddit account needed; optional OAuth2 slot remains for pre-approved/registered Data API clients under Reddit's Responsible Builder Policy, stored encrypted in GNOME Keyring).
- **NSFW-Capable Live Boorus, Fediverse & Bluesky *(26 total · all opt-in, fail-closed & tag-protected)*:** Civitai, Yande.re, AIBooru, NekosAPI, Danbooru, e621, XBooru, TBIB, Hypnohub, Rule34 Paheal, Derpibooru, Ponybooru, Twibooru, Ponerpics, Tantabus AI, Nekos.moe, Bluesky (`NSFW Art`, `Best NSFW Art 18+`, `R18 Illustrations`), Misskey (`#nsfw`, `#R18`), Pawoo (`#R18`), Mastodon (`#nsfw`, `#hentai`, `#nudeart`, `#pinup`)
- **Open-Access Museums & Local (5 sources):** Cleveland Museum of Art (CC0), The Met (Public Domain), Victoria & Albert Museum (IIIF), SMK National Gallery of Denmark (CC0 IIIF), Local Folder (recursive async index)

Full capability matrix & safety contracts: [**docs/SOURCES.md**](docs/SOURCES.md)

<br />

---

## 🌍 10 Built-in Languages

Duvar defaults to **Turkish (`tr`)** and includes **10 complete languages** selectable under **Settings → Appearance & Privacy → Language** (`ui-language`):

`Türkçe (Default)` · `English` · `Español` · `Deutsch` · `Français` · `Português (Brasil)` · `Русский` · `日本語` · `简体中文` · `العربية`

All UI strings live in a single clean directory — [**`locales/`**](locales/README.md) — paired with a complete key-by-key screen & widget reference in [**`locales/CONTEXT.md`**](locales/CONTEXT.md) and automated CI placeholder/parity tests.

<br />

---

## 🛠️ Build from Source

**Requirements:** `gjs`, GTK 4, Libadwaita, `libsoup3`, `gdk-pixbuf2`, `glib-compile-schemas`, `gnome-extensions` (zero Rust compilation required).

```sh
git clone https://github.com/mo4tal/duvar.git
cd duvar
bash distribution/pack-store.sh
gnome-extensions install --force dist/duvar@mo4tal.github.io.shell-extension.zip
```

```sh
# Full verification suite:
eslint extension/ && python3 tests/ego-audit.py
gjs -m tests/gallery-unit.js && gjs -m tests/yin-yang-audit.js && gjs -m tests/palette-roles.js && gjs -m tests/browser-sync-test.js && gjs -m tests/antigravity-sync-test.js && bash tests/palette-worker.sh
python3 tests/run-gjs-smoke.py && DUVAR_STORE_ZIP=dist/store/duvar@mo4tal.github.io.shell-extension.zip bash tests/palette-shell-smoke.sh
```

---

## 📁 Documentation & Architecture

| Document | Purpose |
| :--- | :--- |
| [**locales/CONTEXT.md**](locales/CONTEXT.md) | Key-by-key translation guide showing exact screen, file & widget context |
| [**docs/DISTRIBUTION.md**](docs/DISTRIBUTION.md) | Packaging, release verification & EGO store instructions (TR / EN) |
| [**docs/SOURCES.md**](docs/SOURCES.md) | All 206+ wallpaper provider API contracts & fail-closed safety policies |
| [**CHANGELOG.md**](CHANGELOG.md) | Version history and release highlights |
| [**integrations/**](integrations/) | Optional CLI bridges: 42-browser sync (`browser-sync.js`), Ghostty D-Bus/systemd sync (`ghostty-sync.py`), and `antigravity-sync.js` |

---

<div align="center">
<sub>
Duvar 0.17.0 is packaged as 100% pure GJS (GTK 4 + Libadwaita + Soup 3) with zero compiled binaries across all 5 tabs, the OKLab color engine, and 42-browser sync.<br />
Functionally inspired by <a href="https://github.com/Cookiiieee/WSelector">WSelector</a> · Licensed under <a href="LICENSE">GPL-3.0-or-later</a>.
</sub>
</div>
