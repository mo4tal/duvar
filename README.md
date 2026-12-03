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

[Quick Install](#-quick-install) · [Recommended Desktop Setup](#-recommended-gnome-desktop-bundle) · [Features](#-highlights) · [Sources](#-199-official-sources--custom-reddit) · [Languages](#-10-built-in-languages) · [Build from Source](#-build-from-source)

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
- **Floating glass top-bar capsules:** Wraps top-bar items in subtle, ambient-tinted glass pills in both Light and Dark modes. Switch live between **Floating Capsule**, **Smart Capsule**, **Top Scrim**, and **Plain Ink** — plus **Subtle**, **Balanced**, or **Crisp** glass density.
- **Works with or without User Themes:** Loads GNOME Shell CSS directly via `St.Theme.load_stylesheet`, and seamlessly cooperates when User Themes or Blur my Shell are active.
- **10 curated palette characters & layered theming:** Styles GNOME Shell, GTK 3/4, optional Libadwaita (`@media (prefers-color-scheme: dark)`), **native Antigravity App live themes**, and optional Ghostty terminal themes (`integrations/`).
- **Flicker-free, low-latency Dark/Light switching:** Synchronizes `gtk-theme` synchronously at `0 ms` with `color-scheme` (eliminating Dark→Light flashes in Electron/Antigravity, Qt, and GTK apps), pre-stages Direct Shell stylesheets, uses zero-disk-I/O mode-switch fast paths, schedules Shell updates at `PRIORITY_HIGH_IDLE`, and keeps vanilla Libadwaita `AdwSpinRow`/`AdwEntryRow` rows free of stray background boxes.
- **Native Antigravity App OKLCH color engine:** Enable **Colors → Theme Antigravity App** (`palette-antigravity`) to live-sync `customThemeSeedsLight` and `customThemeSeedsDark` in `~/.gemini/config/config.json` with zero background daemon. A closed-loop contrast solver models Antigravity’s Onyx derived surfaces (`--sidebar`, `--card`, `--secondary`, `--muted-foreground`) across all **10 Duvar characters** (7,220 verified palettes in both Default and Strong contrast), writes atomically with `0600` permissions while preserving sibling config keys, and cleanly restores prior seeds when disabled.

<br />

### 🔍 Loupe-Grade Pro Lightbox

<div align="center">
  <img src="docs/screenshots/en/lightbox.png" alt="Duvar Pro Lightbox Preview" width="900" />
</div>

- **Instant progressive reveal:** Cached thumbnails appear with zero latency while full native pixels decode smoothly in the background.
- **Effortless inspection:** Mouse-wheel zoom anchored directly under your cursor, left-click drag-to-pan, touch pinch zoom, `100%` / fit toggles, right-click menu, `←` / `→` browsing, and a slide-in metadata & tags inspector (`I`).
- **Independent Light & Dark targets:** Set any wallpaper specifically for Light Mode or Dark Mode in one click — and revert instantly with **Settings → Undo Last Wallpaper**.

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

## 🌐 199+ Official Sources & Custom Reddit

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
gjs -m tests/gallery-unit.js && gjs -m tests/palette-roles.js && gjs -m tests/antigravity-sync-test.js && bash tests/palette-worker.sh
python3 tests/run-gjs-smoke.py && DUVAR_STORE_ZIP=dist/duvar@mo4tal.github.io.shell-extension.zip bash tests/palette-shell-smoke.sh
```

---

## 📁 Documentation & Architecture

| Document | Purpose |
| :--- | :--- |
| [**AGENTS.md**](AGENTS.md) | Complete codebase map, invariants & version contracts for developers & AI assistants |
| [**locales/CONTEXT.md**](locales/CONTEXT.md) | Key-by-key translation guide showing exact screen, file & widget context |
| [**docs/DISTRIBUTION.md**](docs/DISTRIBUTION.md) | Packaging, release verification & EGO store instructions (TR / EN) |
| [**docs/SOURCES.md**](docs/SOURCES.md) | All 199+ wallpaper provider API contracts & fail-closed safety policies |
| [**CHANGELOG.md**](CHANGELOG.md) | Version history and release highlights |
| [**integrations/**](integrations/) | Optional Antigravity CLI seed helper (`antigravity-sync.js`) & Ghostty terminal palette sync (`ghostty-sync.py` + systemd unit) |

---

<div align="center">
<sub>
Duvar 0.14.0 is packaged as 100% pure GJS (GTK 4 + Libadwaita + Soup 3) with zero compiled binaries across all 5 tabs and the OKLab color engine.<br />
Functionally inspired by <a href="https://github.com/Cookiiieee/WSelector">WSelector</a> · Designed and verified through an AI-assisted development (vibe coding) workflow · Licensed under <a href="LICENSE">GPL-3.0-or-later</a>.
</sub>
</div>
