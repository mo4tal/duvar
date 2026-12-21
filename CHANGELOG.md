# Changelog

All notable changes to **Duvar** are documented in this file.

## [0.17.0] — 2026-12-21

### Added
- **Optional Horizontal Top-Bar Capsule Merging (`palette-panel-capsule-merge`):**
  - Added a live **Merge Adjacent Capsules** switch under **Colors → Top Bar and Floating Capsules** (default `false`), wired to instant zero-disk-I/O `PanelInks.sync()` updates and reflected live in the Light & Dark preview cards.
  - `PanelInks` (`extension/lib/panelInks.js`) inspects each panel box (`_leftBox`, `_centerBox`, `_rightBox`) independently, skips effectively hidden containers, respects RTL ordering (`Clutter.TextDirection.RTL`), breaks runs on alert indicators (`screen-recording-indicator`, `screen-sharing-indicator`), non-button widgets, plain-ink buttons in `smart` mode, mismatched pill polarities, or gaps `> 4px`, and assigns `duvar-pill-left`, `duvar-pill-mid`, and `duvar-pill-right` to contiguous runs of `>= 2` capsules.
  - Merged `.panel-button.clock-display` items promote their pill fill onto the outer button with `border-style: solid !important; border-color: transparent !important;` and collapse inner `.clock` padding/shadows, eliminating the 12px horizontal gap so Clock and adjacent capsules (e.g., Weather) meet seamlessly edge-to-edge.
  - Standalone capsules keep `border-radius: 999px` on all 4 corners, and `:overview`, `.unlock-screen`, `.login-screen`, and `.panel-light-text #panel.transparent-panel` cleanly reset merged geometry back to individual rounded hover pills.
- **10-Language Localization & Version Alignment:**
  - Added `colors.capsule_merge_title` and `colors.capsule_merge_desc` across all 10 built-in locales (`tr`, `en`, `es`, `de`, `fr`, `pt`, `ru`, `ja`, `zh`, `ar`), refreshed `about.whats_new_intro` / `about.whats_new_1`, regenerated `locales/CONTEXT.md` (444 keys), and aligned `metadata.json` / `APP_VERSION` with `0.17.0`.

### Changed
- **Minimal Symmetric Vertical Capsule Expansion (`extension/lib/panelCss.js`):**
  - Reduced the transparent top and bottom border inset on `#panel .panel-button`, `#panel .panel-button.clock-display .clock`, `:overview`/lock/login buttons, and alert indicators from upstream `3px` to `2px` (`border-top-width: 2px; border-bottom-width: 2px`), expanding every capsule symmetrically by **+1px upward** and **+1px downward** without altering `#panel` height.
- **Modular EGO-Compliant Top-Panel CSS (`extension/lib/panelCss.js`):**
  - Extracted `panelButtonInkRules`, `panelScopeRule`, `panelStates`, and `lightTextPanelMergeResetCss` out of `extension/lib/paletteCss.js` into a dedicated pure-JS module `extension/lib/panelCss.js` (zero GI imports), keeping every extension module well below the 850-line `ego-audit.py` limit.

## [0.16.0] — 2026-12-12

### Added
- **Universal 42-Browser Adaptive OKLab Theme Engine (`extension/lib/browserCatalog.js`, `extension/lib/browserPalettes.js`, `extension/lib/browserEngines.js`, `extension/lib/browserSync.js`):**
  - Added seamless light/dark wallpaper-derived theme synchronization across **42 Linux web browsers** (Native, Flatpak, and Snap):
    - **Chromium & Blink (20):** Helium Browser (`net.imput.helium`), Brave Browser, Chromium, Google Chrome, Ungoogled Chromium, Microsoft Edge, Opera, Thorium, Cromite, Iridium Browser, SRWare Iron, Slimjet, Yandex Browser, Naver Whale, Ulaa Browser, Sidekick, Wavebox, Supermium, Catsxp, and Tempest Browser.
    - **Vivaldi:** Live dual-mode `@media (prefers-color-scheme)` CSS injection (`duvar-palette.css` respecting existing user `custom_ui_css_dir`) plus Vivaldi JSON theme files (`Duvar-light.json` / `Duvar-dark.json`).
    - **Firefox & Gecko (13):** Mozilla Firefox, Zen Browser (`--zen-primary-color` / `--zen-themed-toolbar-bg`), Floorp (`--floorp-tab-panel-bg`), LibreWolf, Waterfox, Mullvad Browser, Tor Browser (strict privacy-safe `userChrome.css` only, zero `user.js` or `userContent.css` changes), Firedragon, Mercury Browser, GNU IceCat, Midori, Pale Moon, and Basilisk.
    - **WebKitGTK & Libadwaita (4):** GNOME Web (Epiphany) and Tangram (native + Flatpak GTK4 CSS), Nyxt (`duvar-theme.lisp`), and Luakit (`duvar_theme.lua`).
    - **QtWebEngine & Keyboard-First (4):** Qutebrowser (`duvar_theme.py` with live GNOME `color-scheme` lookup), Vieb (`colors/duvar.css`), Falkon (`themes/Duvar`), and Otter Browser (`duvar-style.css`).
- **Two-Tier Zero-Flicker Browser Transition, Algorithmic Hardening & `O(1)` Fast Path (`extension/lib/gtkCss.js`, `extension/lib/themeManager.js`, `extension/lib/browserFileUtils.js`, `extension/lib/browserSync.js`):**
  - Expanded standalone `gtkCss.js` GTK4/GTK3 browser color-mixer rules (`notebook`, `notebook tab:checked`, `menubar`, `frame > border`, `treeview.view`, `entry > text > selection`, `headerbar.header-bar.titlebar`, `popover.background.menu > contents`, `scrollbar trough`, `:backdrop`) for instant live updates across Chromium/Helium and Firefox without affecting Libadwaita `AdwSpinRow`/`AdwEntryRow` widgets.
  - Added UID-verified host `/proc/<pid>` + zombie-state checks alongside Flatpak `bwrapinfo.json` (`child-pid`) PID-namespace resolution on `SingletonLock`, with `Gio.FileMonitor` deferred completion so running Chromium/Vivaldi instances never suffer `Preferences` overwrite races and automatically finish syncing or restoring as soon as the browser exits (including individually disabled locked browsers).
  - Added `O(1)` zero-disk-I/O sync fast paths, `pairChanged`-gated dual-mode CSS updates, 16 MiB bounded UTF-8 reads preserving exact file modes, stale Chrome Web Store `Cached Theme.pak` removal/restore, UTF-8 BOM + `@charset` + `@namespace`-safe CSS insertion, Qutebrowser `config.load_autoconfig()` protection, and native Luakit `theme.lua` override/restore without shadowing `rc.lua`.
  - Added Flatpak theme-access detection (`xdg-data/themes`) with automatic `user_color_theme_id` + `user_color2` Material You fallback for isolated Flatpak Chromium browsers, plus unpacked Manifest V3 reference themes under `~/.local/share/duvar/browser-themes/`.
- **Framing Studio 10× Faster PNG Export & Version Alignment (`extension/prefs/gallery/cropper.js`, `extension/prefs/gallery/model.js`):**
  - Switched Framing Studio PNG encoding to lossless zlib compression level `3`, accelerating 4K/1800px crop export by up to 10×, added explicit error logging on framing promise rejections, and aligned `APP_VERSION` with `0.16.0`.
- **Browser Sync Preferences UI, CLI Bridge & 10-Language Localization (`extension/prefs/browserRows.js`, `extension/prefs/palettePage.js`, `integrations/browser-sync.js`, `locales/*.json`):**
  - Added `palette-browsers` and `palette-browsers-disabled` GSettings keys, an expandable `Adw.ExpanderRow` listing detected browsers with live/pending lock status, and a searchable 42-browser catalog dialog.
  - Added `gjs -m integrations/browser-sync.js` (`--list`, `--status`, `--print`, `--once`, `--restore`) and comprehensive unit/integration tests (`tests/browser-sync-test.js`, `tests/palette-roles.js`).

## [0.15.0] — 2026-12-07

### Added
- **7 New WSelector/Wallhaven Live Feeds (`extension/prefs/gallery/sourcesCatalog.js`, `extraAdaptersA.js`, `dialogs.js`, `model.js`):**
  - Inspected `io.github.Cookiiieee.WSelector` and added dedicated Wallhaven feeds: `Wallhaven · Latest (WSelector)`, `Wallhaven · Hot`, `Wallhaven · Favorites`, `Wallhaven · Most Viewed`, `Wallhaven · General HD/4K`, `Wallhaven · Anime`, and `Wallhaven · People` (**206+ built-in sources** total).
  - Added automatic monitor-resolution `atleast=<W>x<H>` filtering (`wallhaven_auto_res`, enabled by default) and expanded Wallhaven sorting in Sources dialog to all 6 API modes (`toplist`, `hot`, `date_added`, `views`, `favorites`, `random`).
- **GPU-Accelerated High-Precision Pro Canvas & Redesigned Lightbox (`extension/prefs/gallery/canvasWidget.js`, `canvasMath.js`, `canvasRender.js`, `lightbox.js`, `lightboxHud.js`):**
  - Built `DuvarProCanvas` (`Gtk.Widget` + `Gsk.Transform` + `append_scaled_texture` + `add_tick_callback` VSync animation): smooth spring zoom (`0.05×`–`12.0×`), inertial fling panning, Spacebar Hand tool, middle-mouse pan, double-click Fit↔100%, crossfade slide transitions, pixel grid at `>=6×` zoom, live cursor pixel coordinates `(x, y)`, and an interactive **Navigator Minimap**.
  - Added 90° clockwise/counter-clockwise rotation (`R`/`Shift+R`), horizontal/vertical flip (`H`/`V`), checkerboard transparency toggle (`T`), and monitor-compatibility metadata in the Info Drawer.
- **Screen-Resolution Framing Studio (`extension/prefs/gallery/cropper.js`, `discovery.js`, `store.js`):**
  - Added `detectAllMonitors()` with fractional-scale awareness and multi-monitor spanned bounding box support.
  - Added an interactive 8-handle aspect-locked cropper with magnetic center/edge snap guides, 4 smart presets (`Fit Max`, `Center`, `Top Focus`, `1:1 Pixel`), composition guides (`Rule of Thirds`, `Golden Ratio`, `Center & Safe Zone`, `Diagonals`), live GNOME Shell top-bar safe-zone preview, sharpness telemetry (`Super Sharp` / `Exact 1:1` / `Good` / `Upscaled`), and lossless `GdkPixbuf` export into `~/.local/share/duvar/framed/` with automatic pruning (`pruneFramedWallpapers`).
- **Aesthetic "Apply for Both" Controls (`extension/prefs/gallery/exploreCards.js`, `lightbox.js`, `palettePage.js`, `wallpaperPicker.js`):**
  - Added linked **Light / Dark / Both** action pills across Explore cards, Pro Lightbox, Downloads rows, and the Colors tab.

### Changed & EGO Compliance
- **Modular EGO-Compliant Architecture:**
  - Refactored the extension into minimal entrypoints (`extension/extension.js`, `extension/prefs.js`), isolated GNOME Shell modules (`extension/lib/*`), Preferences core (`extension/prefs/*`), and 25 focused gallery modules (`extension/prefs/gallery/*`) with strict Shell/Prefs process separation and full `disable()` cleanup.
- **Native App Theme Sync (`extension/lib/appSync.js`):**
  - Integrated opt-in (`default: false`), detection-aware, symlink-safe **Antigravity + Ghostty** theme syncing directly into the extension, using async `Gio.DBus.session` (`org.freedesktop.systemd1.Manager.ReloadUnit`) for Ghostty reload with zero subprocesses.
- **EGO Review Guidelines Hygiene:**
  - Removed the `org.gnome.desktop.a11y.interface` `high-contrast` toggle (`palette-adwaita-refresh`) and local TCP loopback OAuth server (`127.0.0.1`), retaining App-Only OAuth2 + libsecret + Arctic Shift and fail-closed SFW defaults.
  - Added ESLint flat config (`eslint.config.mjs`) and automated EGO static review audit (`tests/ego-audit.py`).

### Fixed
- Fixed Wallhaven `sorting=latest` not mapping to `sorting=date_added` in `extension/prefs/gallery/coreAdapters.js` and `model.js`.

## [0.14.2] — 2026-12-07

### Fixed
- **Non-Blocking Infinite Scroll & Shared Search Scheduler (`ui.js`):**
  - Replaced per-call local worker state with a shared `pumpSearchQueue` scheduler so one slow or rate-limited source no longer blocks idle sources from fetching subsequent pages on scroll or **Load More**.
  - Added `maybeTriggerAutoLoad()` with underfill auto-paging (`MAX_AUTO_SKIP_ROUNDS = 5`) and scroll-settle triggers so pagination never stalls when hitting the bottom during `suppressScrollUntilMs` or when an initial page is filtered down.
- **Pure Client-Side Sort Reordering (`ui.js`):**
  - Changing the **Explore** sort dropdown now reorders already-loaded wallpapers in place (`renderExploreGrid(true)`) instead of clearing caches and re-fetching new remote pages; `searchFetchOrder` stays pinned per search session so server cursors remain consistent.
- **Zero Top-Spawning Cards (`ui.js`):**
  - Once `exploreStore` has items, `flushPendingBatches()` always appends deduplicated new arrivals (`displayedIdSet` / `displayedUrlSet` / `displayedHashSet`) cleanly to the tail instead of splicing above the viewport; background inventory refreshes (`refreshOwnedMatches`) update ownership badges in place without re-sorting the grid.
- **Faster Search & Non-Blocking Media Pipeline (`providers.js`, `adapters-extra.js`, `ui.js`):**
  - Isolated `_mediaSession` (thumbnails, previews, originals, downloads) from `_session` (10s fast-fail JSON/RSS/HEAD APIs) so thumbnail loading and scrolling never contend with slow search feeds.
  - Added wall-clock-budgeted `filterAliveItems(..., 10, 1800)` + 1.5s `probeImageAlive()`, removed blocking HEAD sweeps on reliable live feeds (`Openverse`, `ArtStation`, `DeviantArt RSS`, `Space RSS`, `Flickr`, `Mastodon`, `Misskey`), parallelized `The Met` object fetches (4-way), capped Arctic Shift retry to 1 quick retry, and lowered search debounce to `220 ms`.
- **Reliable "Hide Already-Seen" & Lightbox Seen Tracking (`ui.js`, `discovery.js`, `lightbox.js`):**
  - Toggling **Hide already-seen wallpapers** (`hideSeenCheck`) now commits session-seen items immediately (`beginBrowseSession()` + `flush(false)`) and triggers underfill paging if needed; Lightbox `←`/`→` browsing records seen items via `onViewed`, and `DiscoveryMemory.recordEngagement()` tracks new entries in `_sessionNewKeys`.

## [0.14.1] — 2026-12-03

### Fixed
- **Live Favorite Visual Sync Between Lightbox & Explore Cards (`ui.js`, `lightbox.js`):**
  - Tracked active bound `Gtk.ListItem` cards and added in-place favorite synchronization (`syncBoundCards`) so toggling favorites inside the Pro Lightbox (including across `←`/`→` slides) immediately updates the star toggle, icon (`starred-symbolic` / `non-starred-symbolic`), and gold `.duvar-fav-active` highlight on Explore cards without splicing or losing scroll position.
  - Fixed a card-recycling bug in **Favorites** view where unfavoriting card `N` caused `exploreStore.splice()` to recycle that widget onto the next favorite card `N+1` and then overwrite its star icon with `non-starred-symbolic`.
  - Wrapped `syncFavoriteBtn()` inside `favSyncing` re-entrancy protection and added the missing favorite tooltip to Explore cards.
- **Live Download / "On Disk" Badge & Lightbox Action Sync (`ui.js`, `lightbox.js`):**
  - Added a live UI state subscription (`state.subscribeUiState`) so finishing a download, trashing, or restoring a wallpaper immediately updates the Explore card's **"On disk"** (`ownedBadge`) badge and live-toggles the open Lightbox's Download / Trash / Open Folder buttons.
  - Fixed `resolveLocalRecord()` in `lightbox.js` passing the `item._ownedLocal` object (instead of `item._ownedLocal.path`) to `GLib.file_test()` and restoring a raw string on trash Undo; also enabled Trash support for manual-drop files opened from the Downloads tab.
  - Updated Lightbox right-click context menu to check `resolveLocalRecord()` + active download state and show the downloading toast consistently, prevented duplicate download toast spam while in-flight, and routed async download/apply toasts to the active Lightbox overlay when open.
  - Updated Explore card resolution subtitles in place once Lightbox decodes originals whose source omitted dimensions (`onLoaded`), tracked Downloads-tab Lightbox dialogs for clean window teardown, and refreshed local inventory + ownership badges on Downloads refresh.
- **Explore Favorites Mode, Filters Reset & Dialog State Hygiene (`ui.js`, `dialogs.js`):**
  - Fixed changing search query or sort order while in **Favorites** mode not marking Explore dirty (`exploreDirtyWhileFav = true`), which previously left stale Explore results upon exiting Favorites.
  - Guarded `searchByTag()` against firing a redundant intermediate render/search when leaving Favorites mode, and guarded Filters' **Reset to safe defaults** (`resetSafeBtn`) with `syncingFilters` + timer cancellation to prevent a 10× cascading reload storm.
  - Refreshed the Settings **Undo** button sensitivity when switching to the Settings tab (so wallpapers applied from the Colors tab are reflected immediately).
  - Hardened `openSourcesDialog()` with a `syncingWhCats` rollback guard and `dialogClosed` guards for async keyring/OAuth callbacks.

## [0.14.0] — 2026-12-03

### Added
- **199+ Live-Verified Wallpaper Sources (`sources-catalog.js`, `adapters-extra.js`):**
  - Audited all 187 previous sources live; removed broken/dead/banned feeds (`Manebooru`, 7 dead SFW subreddits, and 16 banned/dead NSFW subreddits including `r/HentaiWallpaper`).
  - Added **13 new keyless 2026 sources**: 8 Bluesky feeds (`BskyPhoto`, `BskyNature`, `BskyLandscape`, `BskyAstro`, `BskyArtHot`, `BskyNSFWArt`, `BskyBestNSFW18`, `BskyR18Illust`), `LemmyDigitalArt`, `LemmyAstro`, `e926`, `NekosBest`, and `SMK` (National Gallery of Denmark CC0), plus 7 SFW and 16 NSFW live-verified replacement subreddits (**199 built-in sources** + unlimited custom `r/subreddits`).
- **Universal Multi-Image Post Expansion (`adapters-extra.js`, `providers.js`):**
  - Posts containing 2, 3, 4+ images/slides now expand into individual browsable cards (`#2`, `#3`, … with `(1/N)` titles) across **7 platforms**: Reddit galleries, Bluesky multi-image posts, Mastodon / Fosstodon / Pawoo attachments, Misskey notes, iNaturalist observations, GBIF occurrences, and The Met `additionalImages`.
- **Live Lightbox Pagination & Auto-Skip Dead Slides (`lightbox.js`, `ui.js`):**
  - Lightbox now syncs live with `exploreStore`, proactively fetches subsequent pages (`requestMore`) within 5 slides of the end, auto-advances when pressing `→` at the tail while pages load, and uses `CAPTURE`-phase key handling so `←` / `→` arrows always work regardless of button focus.
  - Permanent 404/deleted originals in Lightbox automatically skip to the next live wallpaper and prune the dead card from Explore simultaneously.

### Fixed
- **4-Layer Deleted/404 Image & Placeholder Elimination (`providers.js`, `adapters-extra.js`, `ui.js`, `lightbox.js`):**
  - Added header-level image dimension parsing (`readImageHeaderDims` for PNG/JPEG/WebP/GIF) so tiny deleted placeholders (Imgur `161×81` `removed.png`, Reddit `130×60` stubs) are rejected *before* `GdkPixbuf` upscaling — both live and when purging poisoned disk cache entries.
  - Added parallel HTTP HEAD liveness probing (`filterAliveItems`) across Reddit, Lemmy, GBIF, Openverse, Flickr, Mastodon, Misskey, ArtStation, DeviantArt RSS, and ESA/ESO Space RSS, plus `HTTP 400/401` fallback chaining and strict MIME/status checks.
- **Critical Persistence & Reliability Fixes (`store.js`, `model.js`, `providers.js`, `ui.js`, `dialogs.js`, `matcher.js`, `reddit-auth.js`, `extension.js`):**
  - Fixed `schema_version` write-lock mismatch in `store.js` (`CURRENT_SCHEMA_VERSION = 3`) so preferences always remain writable across restarts.
  - Fixed `config.remember_sensitive` lookup in `_canDiskCacheSearch`, Bluesky page-2 cursor disk caching, cancelled search cache poisoning, and `loadThumbnail` rapid-scroll cancel race.
  - Fixed Local-source Explore reset on own downloads (`lastInternalDownloadMs` guard in `syncDirectoryWatchers`), double-search races on tag/history click, `LocalInventoryIndex` duplicate dHash bucket entries, ghost `downloading` queue recovery on restart, and `reddit-auth.js` loopback `/favicon.ico` handling.
  - Updated Reddit OAuth2 guidance across all 10 locales and docs to reflect Reddit's 2026 Responsible Builder Policy (`developers.reddit.com/app-registration` + zero-login Arctic Shift default).
  - Avoided unnecessary `~/.gemini/config/config.json` reads in `extension.js` when Antigravity sync is disabled, and guarded `_syncAdwaita(null)` file writes with `_writingFiles`.

## [0.13.1] — 2026-12-03

### Fixed
- **All 10 Locales Nested Structure & Raw Key Regression (`locales/*.json`, `tests/gallery-unit.js`):** Fixed 35 keys that were inadvertently serialized as flat top-level dotted keys (`sources.group_reddit_sfw_title`, `sources.badge_live`, `sources.reddit_custom_title`, `explore.owned_local`, etc.) across all 10 languages so every label resolves cleanly at runtime. Hardened `tests/gallery-unit.js` with real `createI18n()` runtime resolution checks across all 10 languages and strict zero-dotted-key validation.
- **Custom Subreddit Row Layout (`extension/gallery/dialogs.js`):** Replaced the cramped `Adw.ActionRow` + 3-widget suffix box with a dedicated `Adw.EntryRow` (`r/wallpaper` + compact `NSFW` toggle + `Add` button), completely eliminating squished vertical text wrapping.
- **HTTP 404 / 403 / 422 Elimination Across All 187+ Sources (`providers.js`, `adapters-extra.js`, `sources-catalog.js`, `ui.js`):**
  - Added automatic multi-URL fallback chains (`fetchBytesWithFallback`) for thumbnails (`thumbnail → preview_url → image`), Lightbox originals, and downloads (`image → preview_url → thumbnail`) on HTTP 403/404/410/5xx, plus dead-URL caching and a clean `image-missing-symbolic` fallback state (cards never stay stuck invisible).
  - Updated `parseRedditPost` to preserve full-resolution `preview.redd.it` backups in `preview_url` (saving deleted `i.redd.it` HTTP 404 posts in Lightbox/downloads) and skip dead/video-only hosts (`v.redd.it`, `gfycat`, `redgifs`).
  - Fixed `parseArtStationItem` timestamp-prefixed cover URLs (`/2026.../small_square/` → `/large/` without timestamp) eliminating ArtStation HTTP 403s.
  - Fixed `AIBooru` default tag query (`order:id_desc`) so page 1 returns clean items under strict client-side safety filtering.
  - Audited all 100 built-in Reddit subreddits live and replaced 8 empty/non-image subreddits with live-verified image-rich communities (`LandscapePhotography`, `CuteLittleButts`, `HonkaiStarRail34`, `Rule34LoL`, `HentaiDrawings`, `SensualArt`, `Nude_Selfie`, `ThiccAnimeGirls`).
  - Widened Arctic Shift pacing (`950 ms` gap + dynamic 422 backoff + noise-free alert bar suppression while other sources stream cleanly).

### Performance
- **12-Lane Per-Host-Aware Search Scheduler (`ui.js`, `providers.js`):** Raised search concurrency from 6 to 12 lanes while capping throttled hosts (`arctic-shift.photon-reddit.com`, `backend.deviantart.com`) to 1 dedicated lane and normal hosts to 2 lanes — fast independent CDNs now stream immediately without waiting behind serial rate-limited feeds.
- **2-Hour Privacy-Safe Disk Search Cache (`providers.js`, `store.js`):** Persists slow/throttled feed pages on disk (`~/.cache/duvar/search-cache/`) for 2 hours (sub-millisecond `~0.5 ms` warm loads, zero repeat 422s) while strictly refusing to write NSFW/sensitive pages to disk when `remember_sensitive` is disabled.
- **2× Faster Smooth Visual Loading (`providers.js`, `ui.js`):** Upgraded Soup session (`48` max conns / `8` per host), `8` concurrent thumbnail downloads, `3` off-thread pixbuf decoders, `400`-item texture LRU, `4`-card/frame idle reveal budget, `75 ms` scroll-settle trigger, and automatic 8-card below-viewport prefetch.

## [0.13.0] — 2026-12-03

### Added
- **Yin-Yang Ultra-Fast Semantic Enrichment & 64-bit Perceptual dHash Engine (`extension/gallery/matcher.js`):**
  - Extracts a 64-bit perceptual difference hash (`dhash64`), brightness mood (`amoled` / `dark` / `mid` / `light`), dominant color family, and exact aspect ratio directly from already-decoded thumbnail pixbufs (~0.05 ms, zero extra I/O).
  - Enriches sparse-metadata wallpapers (GitHub repos, Lemmy, ArtStation, Reddit, NASA/ESA, Picsum, Local folders) via a precompiled O(1) bilingual TR↔EN concept ontology, source-domain priors, and dimension hints — without mutating verified pixel facts or weakening fail-closed NSFW safety.
- **O(1) Local Inventory Matcher & Live Folder Watchers (`matcher.js`, `providers.js`, `ui.js`):**
  - Indexes both `local_directory` and `download_directory` across 5 O(1) tiers (exact `remoteId`, canonical filename/provider tokens like `wallhaven-xxxxxx`, MD5/SHA1 hashes, normalized stem+dimensions, and 8×8-bit pigeonhole 64-bit dHash buckets for Hamming ≤ 6).
  - Watches `local_directory` and `download_directory` live with `Gio.FileMonitor` (450 ms debounce): manually dropping, renaming, or deleting wallpapers automatically updates Explore ownership badges, Local results, and the Downloads tab (zero sidecar `.json` files written into user folders).
  - Deduplicates remote/local overlaps when Local is active (merging rich remote tags onto the instant local card), or displays an **"On disk" / "Yerelde var"** badge and applies the local file instantly without re-downloading.
- **Full Local Folder Feature Parity (`discovery.js`, `catalog.js`, `providers.js`, `ui.js`):**
  - Local wallpapers now participate fully in `DiscoveryMemory` (persisted seen-decay, Hide seen, and local affinity), bilingual TR↔EN search, 200-topic filtering, and monitor-aware ranking.
- **Exhaustive Audit & Latency Benchmark Suite (`tests/yin-yang-audit.js`):** Added to GitHub Actions CI, verifying dHash resize invariance, 5-tier Local Inventory matching, live `Gio.FileMonitor`, bilingual local parity, and low-millisecond scale performance on 2,000 items.

## [0.12.0] — 2026-12-02

### Added
- **100 Built-in Reddit Wallpaper Communities (50 SFW + 50 NSFW) & Custom User Subreddits (`sources-catalog.js`, `adapters-extra.js`, `dialogs.js`):**
  - Added 50 desktop-first public SFW subreddits (`r/wallpapers`, `r/EarthPorn`, `r/WidescreenWallpaper`, `r/MinimalWallpaper`, `r/SpacePorn`, `r/CityPorn`, `r/UHDwallpapers`, `r/ImaginaryLandscapes`, `r/astrophotography`, etc.) and 50 opt-in public NSFW subreddits (`r/nsfw_wallpapers`, `r/ecchi`, `r/NSFW_Art`, `r/FineArtNudes`, etc.), bringing total built-in sources to **187**.
  - Added **Custom Reddit Subreddit Manager** right inside the Sources dialog so users can add, toggle, and remove any public `r/<subreddit>` (SFW or NSFW).
  - Dual Reddit backend: works **out-of-the-box without login** via Arctic Shift (`arctic-shift.photon-reddit.com`) + `i.redd.it` & multi-image Reddit gallery extraction, and supports optional **official Reddit OAuth2 account integration** (`reddit-auth.js`, stored strictly encrypted in GNOME Keyring via `libsecret`, using `oauth.reddit.com` at 100 req/min).
- **Clear, Detailed Per-Source Descriptions:** Every one of the 187+ sources now displays a human-readable localized description alongside Live/Static and SFW/NSFW badges.

### Fixed
- **Exact Card-to-Lightbox Mapping (`ui.js`):** `Gtk.GridView::activate` now reads directly from `exploreStore` instead of re-sorting on click, eliminating mismatches where clicking image A could open image B.
- **Smooth, Freeze-Free Scrolling & Stable Infinite Scroll (`ui.js`, `providers.js`, `discovery.js`):**
  - Froze `DiscoveryMemory` novelty evaluation per browse session (`beginBrowseSession()`) so cards seen while scrolling never re-rank or jump out from under your viewport mid-scroll.
  - Coalesced incoming source batches (340 ms) and switched to **tail-append-only** updates while scrolled down (`vadj.value > 60`), preventing up/down scroll lockups and focus jumps.
  - Eliminated main-thread JPEG/PNG re-encode freezes for compact remote thumbnails (≤ 768 KiB written asynchronously raw to disk), paused large thumbnail re-encoding while scrolling (`setScrolling`), deferred offscreen binds during fast flick-scrolling, and added a 2-card/frame progressive opacity reveal queue.
- **Cleaner Aesthetic Summaries & Mirror Deduplication (`model.js`, `discovery.js`, `providers.js`):**
  - Collapsed long active-source lists in Settings, Filters, and Explore compatibility banners into concise 1–2 line summaries (`summarizeSourceNames`).
  - Added cross-provider MD5 content-hash deduplication (`contentHashFingerprint`), replaced `FurryBooru` (exact `TBIB` mirror) with `Mastodon #hentai`, and added per-host throttling (`backend.deviantart.com`, `arctic-shift.photon-reddit.com`, etc.) fixing DeviantArt concurrent HTTP 403 bursts.

## [0.11.0] — 2026-12-02

### Added
- **70 New Keyless Wallpaper Sources (87 Total, Desktop-First):**
  - **30 Continuously Updated SFW/Desktop Feeds (`sources-catalog.js`, `adapters-extra.js`):** Windows Spotlight 4K, Peapix Spotlight & Bing, Bing Daily Japan & Germany UHD, ArtStation Trending & Latest, DeviantArt (Wallpapers, Digital Art, Sci-Fi, Photography), ESA Hubble, ESA James Webb, ESO Astronomy, Polyhaven 4K Skies & HDRI, Flickr Public Landscapes, Wikimedia Featured / Landscapes / Astrophotography / Architecture, GBIF Wildlife, Lemmy (`!wallpapers`, `!earthporn`, `!photography`, `!architecture`, `lemmy.ml !wallpapers`), Mastodon (`#wallpaper`, `#landscape`), Fosstodon (`#photography`), and E-Shuushuu (SFW).
  - **20 Curated Static GitHub Desktop Repositories (≤ 20 cap, 7-day disk tree cache + `raw.githubusercontent.com` CDN):** `dharmx/walls` (1.5K), `whoisYoges/lwalpapers` (1.3K), `BitterSweetCandyShop/wallpapers`, `Gruvbox`, `Nordic`, `FrenzyExists`, `Makccr`, `Minimalistic`, `Catppuccin Mocha`, `Linux Dynamic`, `Aesthetic`, `ML4W Hyprland`, `JaKooLit`, `Archcraft`, `Nord CTT`, `KDE Plasma`, `Catppuccin`, `Rosé Pine`, `Dracula`, and `Everforest`.
  - **20 Continuously Updated NSFW-Capable Feeds (all opt-in, fail-closed, tag-verified):** Danbooru, e621, XBooru, TBIB, Hypnohub, FurryBooru, Rule34 Paheal, Derpibooru, Ponybooru, Manebooru, Twibooru, Ponerpics, Tantabus AI, Nekos.moe, Misskey.io (`#nsfw`, `#R18`), Pawoo (`#R18`), and Mastodon (`#nsfw`, `#nudeart`, `#pinup`).
- **Ultra-Compact Discovery Memory & Local Affinity Engine (`extension/gallery/discovery.js`):**
  - Records seen wallpapers in a dedicated ~34-byte/record TSV store (`discovery-memory.tsv`) with a separate configurable disk quota (**64 MiB – 5120 MiB / 5 GB**, default 1024 MiB) and raises thumbnail/original cache cap to **5 GB** as well.
  - Builds a 100% local interest profile (`discovery-affinity.json`) from Lightbox opens, downloads, favorites, and wallpaper applications while keeping sensitive impressions RAM-only unless `remember_sensitive` is explicitly enabled.
  - Added **Hide already-seen wallpapers** toggle in Explore’s tools menu and **Clear discovery memory** + live stats in Settings.
- **Redesigned Sources Dialog (`extension/gallery/dialogs.js`):** Added instant search across all 87 sources, 6 category filters, and bulk enable/disable/reset controls.

### Changed
- **Display-Aware & Novelty-Driven Ranking (`extension/gallery/model.js`, `ui.js`):**
  - Detects the active monitor’s native resolution and aspect ratio (`Gdk.Display`) to prioritize true desktop-grade wallpapers matching your screen.
  - Applies seen-decay penalties (`-48` within 24h, `-36` within 7d, extra repeat penalties) and unseen novelty boosts (`+28`) across **Recommended**, **Latest** (within hourly buckets), **Resolution** (tie-breaks), **Landscape**, and **Random** (unseen-first shuffling).
  - Added cross-source URL/ID deduplication (`dedupeWallpapers`) and a 6-wide concurrent search queue (`MAX_CONCURRENT_SEARCHES = 6`) so enabling dozens of sources never saturates the network or UI.

## [0.10.0] — 2026-12-02

### Added
- **4 New Keyless SFW Wallpaper Sources (17 Total):**
  - **Lorem Picsum (`picsum`, enabled by default):** Curated high-resolution Unsplash SFW photography up to 5K with keyless list/random paging.
  - **iNaturalist (`inaturalist`):** Research-grade, CC-licensed nature and wildlife photography using the compact `v2` field-filtered API (~30 KB per 24 observations) with keyword search, vote/date sorting, and original high-res AWS S3 URLs.
  - **Konachan SFW (`konachan`):** Strictly SFW (`konachan.net`, `rating:s`) curated HD/4K anime & scenery wallpapers with tag search and `order:mpixels` / `order:score` / `order:id` / `order:random`.
  - **Safebooru (`safebooru`):** Strictly SFW keyless illustration archive with tag search and score/newest sorting.

### Changed
- **Flicker-Free, Faster Dark↔Light Theme Transitions (`extension/extension.js`):**
  - Synchronizes `gtk-theme` immediately (`0 ms`, ~5 ms cost) inside `changed::color-scheme` so Electron/Antigravity, Qt (`qgtk3`/`QGnomePlatform`), and GTK 3 never see a light `color-scheme = 'default'` (portal `0`) paired with a `-dark` GTK theme.
  - Eliminated disk reads, JSON parses, and redundant `stat()` calls on pure Dark↔Light switches via cached readiness fast paths for Antigravity (`config.json`), Libadwaita (`@media (prefers-color-scheme: dark)`), GTK slots, and live Shell themes.
  - Pre-stages both light and dark Direct Shell stylesheets (`duvar-shell-direct-{slot}-{light|dark}.css`) for zero-write mode switches when User Themes is disabled, schedules scheme updates at `GLib.PRIORITY_HIGH_IDLE`, decouples GNOME Shell’s heavy `accent-color` restyle from `Main.loadTheme()` to avoid stacking compositor stalls, and removes redundant post-apply `_schedulePanelInks()` passes.
- **Overhauled Explore Search & Sorting Engine (`extension/gallery/model.js`, `providers.js`, `ui.js`):**
  - Changing the **Explore** sort dropdown now always re-queries active remote providers server-side (instead of only re-sorting the already-fetched 24 items).
  - Fixed **Wallhaven** search to use full-index `sorting=relevance` when a query or topic is active (instead of `toplist&topRange=1M`), `favorites` + `atleast=1920x1080` for Resolution sort, and `ratios=landscape` for Wide sort.
  - Improved **Openverse** (`category=photograph,illustration`, `size=large`, `aspect_ratio=wide`), **Wikimedia Commons** (`filewidth:>1280`, `gsrsort=create_timestamp_desc`), **Civitai** (multi-token prompt matching), and **NASA** (random space topic rotation).
  - Upgraded **Recommended** (`source`) sorting to rank by query-token relevance + HD/4K desktop wallpaper quality weighting and interleave multiple active sources fairly via round-robin instead of raw network arrival order.
  - Added immediate Enter (`activate`) search submission without waiting for debounce.

### Fixed
- **Vanilla Libadwaita `AdwSpinRow` / `AdwEntryRow` Styling (`extension/palette.js`):** Removed the opaque `background-color` override on `spinbutton:not(:disabled)` / `entry:not(:disabled)` in Libadwaita CSS that painted an unintended gray box inside `AdwSpinRow` cards, plus added a regression guard in `tests/palette-roles.js`.

## [0.9.0] — 2026-12-02

### Added
- **Native Antigravity App OKLCH Color Engine (`palette-antigravity`):** Added opt-in live theme synchronization for **Antigravity App** right inside **Colors → Application Layers & Automation** (`palette-prefs.js` + `extension.js`), with zero background daemon. Computes character-faithful `customThemeSeedsLight` and `customThemeSeedsDark` (`background`, `primary`, `foregroundOverride`, `primaryForegroundOverride`, `codeForegroundOverride`, `preset`) for `~/.gemini/config/config.json` across all **10 Duvar characters** (`Dengeli` through `Mono`).
- **Closed-Loop Antigravity Onyx Contrast Solver (`antigravitySeeds` / `antigravityDerived`):** Models Antigravity’s exact `color-mix()` Onyx elevation & typography formulas (`--sidebar`, `--card`, `--secondary`, `--onyx-key`, `--secondary-foreground`, `--muted-foreground`) in both Default and Strong contrast modes, enforcing WCAG AAA body contrast (`>= 12:1` on canvas, `>= 10.5:1` on cards), AA+ muted text (`>= 4.5:1`), AA+ primary accents (`>= 4.8:1` on canvas, `>= 5.2:1` with button text), and AA+ inline code legibility (`>= 4.8:1` on code pills) across **7,220 verified palettes** (`360 hues + neutral × 10 characters × 2 modes`).
- **Safe, Reversible Config Synchronization:** Uses atomic `0600` writes with symlink refusal, preserves all sibling `config.json` entries (`plugins`, `sidecars`, `permissionGrants`, etc.), detects key-order changes from Go’s `encoding/json` via canonical comparison, respects manual theme switches made inside Antigravity Settings, and cleanly restores prior user seeds when disabled.
- **Optional CLI Companion (`integrations/antigravity-sync.js`):** Lightweight pure-GJS CLI sharing `extension/palette.js` as single source of truth (`--print`, `--once`, `--restore`).
- **Expanded Verification Suite:** Added `tests/antigravity-sync-test.js`, extended `tests/palette-roles.js` with full 7,220-palette Antigravity contrast assertions, added AMOLED minimal-accent and dark-slice monotonicity tests to `tests/palette-worker.sh`, and added live Antigravity sync/restore checks inside headless GNOME Shell 51 (`tests/palette-shell-smoke.sh`).

### Changed
- **Upgraded General OKLab Palette Algorithm (`paletteRevision = 13`):**
  - Replaced linear luminance histogram bins in `extension/palette-worker.js` with perceptual `sqrt(luma)` histograms (`128` scene/top bins, `64` per-slice bins) clamped by tracked per-slice `min`/`max`, eliminating low-luma quantile overestimation (`p15 > mean`) on dark wallpapers.
  - Made `oklabToHslHue` gamut-aware via binary-search chroma reduction only when averaged centroids fall outside sRGB, preventing hue rotation on extreme dark/bright wallpapers while keeping in-gamut hues exact.
  - Preserved vivid minimal/AMOLED dark wallpaper accents (`>= 0.8%` area with `meanChromaticC >= 0.09`) instead of collapsing them to neutral gray.
  - Added explicit safety bounds to the contrast loop in `colors()` and lifted dark-mode blue/indigo `accentFillFor()` fills above WCAG `3:1` UI component contrast against dark surfaces while preserving `>= 4.55:1` white label contrast.
- **Documentation & Localization:** Updated all 10 locale catalogs (`333 keys × 10 languages`), refreshed `README.md` and `README.tr.md` (including fixing the 13-source count and documenting Antigravity App integration).

## [0.8.2] — 2026-12-02

### Fixed
- **Double-Hover & Focus Wrapper Outlines (GTK4/Libadwaita & GNOME Shell):** Eliminated outer ghost-box highlights around clickable controls across the entire UI — hardened `flowbox.duvar-clean-flow > flowboxchild` and `.duvar-gallery-grid > child` CSS across all states (`:hover`, `:active`, `:hover:active`, `:focus`, `:focus-visible`, `:selected`, `:drop(active)`), disabled implicit `GtkFlowBoxChild` focus and `activate_on_single_click` in the 200-topic selector and Lightbox tag/topic drawers, disabled `GtkListItem` `selectable`/`focusable` on GridView cards and Rust ListView topic rows, removed the redundant nested `.flat` button inside the activatable **Sources** row, stripped implicit `GtkListBoxRow` wrappers inside `AdwExpanderRow`, and added St-compatible `.popup-inactive-menu-item` resets in `extension/palette.js` so non-reactive extension popup containers never receive double hover highlights.

## [0.8.1] — 2026-12-01

### Fixed
- **Pure Adwaita Icon Compliance (CI Fix):** Replaced `external-link-symbolic` (which is not part of stock `adwaita-icon-theme` on clean GNOME installations) with `web-browser-symbolic` in `extension/gallery/lightbox.js` so all 53 unique symbolic/app icons resolve cleanly out of the box with zero third-party icon packs.

## [0.8.0] — 2026-12-01

### Added
- **Civitai Official Public API (13th Source):** Opt-in, keyless REST API (`https://civitai.com/api/v1/images`) with native `SFW` / `Sketchy` / `Adult` (`None` / `Soft` / `Mature` / `X`) ratings, dimensions, and prompt tag extraction.
- **Quick Explore Controls:** Added a one-click **Sources** button with active count, Wallhaven **General / Anime / People** quick-filter chips, active rating summary pill, and actionable provider error / API key banners directly inside **Explore**.
- **Configurable Cache Limit & Thumbnail-Backed Downloads:** Added a 64–1024 MiB `AdwSpinRow` cache cap in **Settings**, real `64×40` async thumbnail previews on every downloaded wallpaper row, localized queue statuses, and a working **Retry Failed** button.
- **Automated Icon Audit:** Added an automated test verifying every symbolic and app icon across `extension/` against GNOME 51 `Adwaita` + bundled `extension/icons`.

### Changed
- **Real-People NSFW & Server-Side Topic Queries:** Fixed **Wallhaven** startup keyring race condition, eliminated the 35-second N+1 `/w/<id>` detail fetch loop by pushing topics/tags directly to server search queries (with lazy Lightbox tag loading), added graceful keyless `SFW`/`Sketchy` fallback with an inline **Add Key** prompt, and added `topRange` selection. Fixed **Openverse** to send `mature=true` and return real-human mature CC photography when Adult is enabled. Fixed **AIBooru** 2-tag truncation so `rating:` is never dropped and added `-rating:g`/`-rating:safe` when Sketchy+Adult are active.
- **Freeze-Free Async Cache & Optimization Pipeline:** Replaced synchronous main-thread disk writes, `sensitive.json` fsync spam, and sync `walkFiles`/`cacheStats`/`trimCache` with non-blocking async Gio I/O, separated network (6) and decode (3) pools, request deduplication (`_thumbPending`), 240-item RAM LRU, 3-minute RAM search TTL cache, per-host HTTP 429 (`Retry-After`) & 5xx cooldowns, and pre-scaled `480px` JPEG/PNG disk thumbnails for both remote and local images.
- **Async Recursive Local Folder Indexer:** Replaced synchronous flat directory scanning with an async recursive scanner (up to depth 4, 10,000 files, `.jpg/.png/.webp/.avif/.jxl/.bmp/.gif`), persistent `local-index.json` dimension cache, Freedesktop `~/.cache/thumbnails/` reuse, streaming scaled decode, sort-before-slice ordering, and direct visibility when the user enables **Local folder**.
- **Adwaita HIG Layout Discipline:** Removed double-nested `ScrolledWindow` on **Explore** and **Sources** dialog, grouped 13 sources into 4 clean categories with 1-line capability summaries, replaced 3 bulky format switches with a single compact `JPG | PNG | WEBP` bar, exposed `allow_missing_dimensions`, debounced tag inputs (420 ms), batched topic bulk selection, moved diagnostics export to `Gtk.FileDialog.save()`, and enabled `Ctrl+1–5` tab shortcuts.

### Fixed
- **Runaway Infinite Auto-Scroll Lockup:** Eliminated full `exploreStore.splice(0, N, ...)` rebuilds during pagination via zero-splice incremental append, added downward-only scroll detection with programmatic update suppression, idle scroll-to-top anchor clearing on sort changes, and an empty-page circuit breaker.
- **Broken GNOME 51 Adwaita Icons & Missing Pack Asset:** Replaced removed Adwaita icons (`funnel-symbolic` → `duvar-filter-symbolic`, `emblem-default-symbolic` → `object-select-symbolic`, `emblem-ok-symbolic` → `document-save-symbolic`), bundled `scalable/actions/*.svg` in `distribution/pack-store.sh`, and restored sun/moon icons on Explore card apply buttons.
- **Colors Wallpaper Picker (`gallery-wallpaper.js`):** Fixed directory check (`IS_REGULAR` on a folder path) that previously caused manual wallpaper selection on the Colors tab to fail.

## [0.7.1] — 2026-11-28

### Changed
- **Complete 10-Language Dynamic Localization (310 keys × 10 locales):** Eliminated all remaining hardcoded Turkish UI strings across GNOME Shell theme status (`status:*` codes with zero Shell file I/O), `palette-prefs.js` errors, `gallery-wallpaper.js` toasts, all 12 source capability summaries (`describeSource`), compatibility notes (`compatibilityNotes`), Filters orientation/tag inputs, Lightbox metadata labels, and all 20 topic groups + topic labels.
- **Zero External Shell Subprocess in Wallpaper Picker:** Replaced `realpath` subprocess in `extension/gallery-wallpaper.js` with native `GLib.canonicalize_filename` and wired wallpaper selection directly to the pure-GJS `applyWallpaper()` helper.

## [0.7.0] — 2026-11-28

### Added
- **Unified Pure-GJS Architecture (Zero Binaries, EGO-Ready):** Rebuilt the entire wallpaper gallery, 12-source async provider engine (`libsoup 3`), 200-topic catalog, Pro Lightbox, persistent download queue, trash/restore, wallpaper undo, diagnostics, and GNOME Keyring (`libsecret`) integration in pure GJS (`extension/gallery/*.js`).
- **Single Universal Package:** One ~160 KB `duvar@mo4tal.github.io.shell-extension.zip` now delivers all 5 tabs (`Explore`, `Downloads`, `Filters`, `Settings`, `Colors`) across all CPU architectures (`x86_64`, `aarch64`, etc.) with zero compiled `.so` binaries — ready for direct upload to **extensions.gnome.org (EGO)** and one-command `gnome-extensions install`.
- **Pure-GJS Automated Verification:** Added `tests/gallery-unit.js` (200 topics, 12 sources, fail-closed policy, URL validation, parsers, sorting, trash/restore, 10 locales × 234 keys) and `tests/run-gjs-smoke.py` + `tests/gjs-prefs-smoke.js` (Wayland/GTK4/Libadwaita 5-tab E2E smoke test).

### Changed
- **EGO Review Guidelines Compliance:** Replaced deprecated `logError()` calls with `console.error()`, split `disable()` reference cleanup onto explicit `= null` lines (`shexli` `EGO-L-005` resolved), adopted non-intrusive `user-theme-policy.js` (`return false`), and localized **What's New** across all 10 languages for `0.7.0`.

## [0.6.0] — 2026-11-23

### Added
- **Floating glass top-panel capsules:** Ambient-tinted glass pills around top-bar items in both light and dark modes (`capsule`, `smart`, `scrim`, `plain`) with selectable intensity (`subtle`, `balanced`, `crisp`) and live top-bar previews in **Renkler**.
- **Direct Shell stylesheet loading:** Applies GNOME Shell theme styles via `St.Theme.load_stylesheet` even when the User Themes extension is not installed or enabled, while staying compatible when User Themes is active.
- **OKLab dominant color & 16-slice contrast engine:** Perceptual OKLab clustering paired with spatial top-bar luminance profiling to preserve legibility across opposite-brightness wallpapers (e.g. pitch-black wallpaper in light mode or bright wallpaper in dark mode).
- **Pro Lightbox preview:** Instant progressive transition from cached thumbnail to native pixels, cursor-anchored mouse-wheel zoom, left-click drag-to-pan, touch pinch zoom, right-click context popover, `←/→` navigation, and an `AdwOverlaySplitView` metadata/tags drawer.
- **Original GNOME / Adwaita app icon:** Full-color scalable SVG (`io.github.mo4tal.Duvar.svg`) and monochrome symbolic SVG (`io.github.mo4tal.Duvar-symbolic.svg`), bundled in both the full and EGO store packages.
- **10-language localization (`locales/`):** Turkish default (`tr`) plus English (`en`), Spanish (`es`), German (`de`), French (`fr`), Portuguese (`pt`), Russian (`ru`), Japanese (`ja`), Chinese (`zh`), and Arabic (`ar`), selectable in Settings (`ui-language`), backed by a documented `locales/CONTEXT.md` catalog for humans and AI assistants.
- **Recommended GNOME desktop preset script (`scripts/setup-recommended-desktop.sh`):** One-command, sudo-free, rollback-safe setup for Duvar + Blur My Shell + User Themes + Quick Settings Avatar + Rounded Window Corners with dynamic GNOME Shell version discovery.
- **Redesigned About dialog & bilingual documentation:** Full `AdwAboutDialog` with release notes, technical debug info, GitHub repository/issue links, custom hero banner, English-first `README.md`, Turkish `README.tr.md`, and synchronized `0.6.0` package contracts.

### Changed
- **Complete Adwaita HIG UI redesign:** Streamlined all 5 tabs (`Keşfet`, `İndirilenler`, `Filtreler`, `Ayarlar`, `Renkler`), removed double-hitbox `FlowBox`/`GridView` hover artifacts, tightened action bars and dropdowns, and aligned button proportions across wide and narrow (480 px) layouts.
- **6-lane Rust async engine:** 8 LIFO thumbnail workers with unbind cancellation, 2 dedicated preview/metadata workers, lock-free thumbnail decode, 180-item in-memory LRU cache, zero-splice in-place card painting (eliminating scroll jumps), and throttled disk cache trimming.
- **Server-side sorting & source honesty:** Real server-side sort/filter mapping for Wallhaven, Openverse, Yande.re, and AIBooru; real dates/dimensions for Bing, NASA, Wikimedia Commons, and local folders; clear source compatibility indicators in the UI.

### Fixed
- **Polkit & Shell dialog styling:** Removed unintended background fill on `.prompt-dialog-null-label` (fixing the empty grey box under Polkit password fields) and `.dialog-list-item`; preserved warning colors on root/error labels.
- **Scroll & download stability:** Downloading a wallpaper no longer resets scroll position to the top of `Keşfet` or alters active filter selections.

## [0.5.x] — 2026-11-22

- Added dynamic wallpaper-driven palette engine (`palette.js`, `palette-worker.js`, `palette-prefs.js`) with 10 theme profiles, GTK 3/4 and optional Libadwaita styling, Blur My Shell compatibility, and pure-JS EGO store packaging (`distribution/pack-store.sh`).
- Added self-contained distribution pipeline (`duvar-package`, `duvar-install`, `duvar-doctor`) with SHA-256 manifests, `dlopen` preflight checks, and rollback checkpoints.
- Added optional Ghostty palette sync integration (`integrations/ghostty-sync.py`).

## [0.4.0] — 2026-11-15

- Added native-resolution original preview, 200-topic searchable catalogue (100 general + 100 sensitive), and museum open-access sources (Cleveland Museum of Art, The Met, Victoria and Albert Museum).
- Removed unreliable unauthenticated booru providers and split UI into `Keşfet`, `İndirilenler`, `Filtreler`, and `Ayarlar`.

## [0.1.0 – 0.3.0] — 2026-11-13

- Initial Rust + GTK 4 + Libadwaita extension architecture loaded via GObject Introspection into GNOME Shell 51's preferences window.
- Added persistent download queue, sidecar-free metadata storage, fail-closed SFW defaults, and keyring-backed Wallhaven API support.
