# Duvar Localization Context Map

Complete reference of all **444 translation keys** across 10 languages (`tr` default + `en`, `es`, `de`, `fr`, `pt`, `ru`, `ja`, `zh`, `ar`).
Never use raw `&` in values (GTK/Libadwaita rows parse Pango markup). Keep `{placeholder}` tokens unchanged.

| Key | Section | Turkish (`tr`, default) | English (`en`) |
| :--- | :--- | :--- | :--- |
| `_meta.code` | `_meta` | tr | en |
| `_meta.direction` | `_meta` | ltr | ltr |
| `_meta.english_name` | `_meta` | Turkish | English |
| `_meta.native_name` | `_meta` | Türkçe | English |
| `about.ack_body` | `about` | Yapay zekâ destekli geliştirme (vibe coding) akışıyla tasarlandı ve doğrulandı | Designed and verified through an AI-assisted development (vibe coding) workflow |
| `about.ack_title` | `about` | Üretim notu | Build Note |
| `about.comments` | `about` | GNOME için çok kaynaklı duvar kâğıdı galerisi ve duvar kâğıdına uyarlanan dinamik renk motoru. | Multi-source wallpaper gallery and adaptive OKLab color engine for GNOME. |
| `about.credits_title` | `about` | Esinlenme ve ekosistem | Inspiration and Ecosystem |
| `about.row_subtitle` | `about` | Sürüm {version} · Sürüm notları ve lisans | Version {version} · Release notes and license |
| `about.row_title` | `about` | Duvar hakkında | About Duvar |
| `about.whats_new_1` | `about` | Üst panel kapsüllerinin dikey sınırları üstten ve alttan eşit ve minimal (+1 px) genişletildi; yan yana duran kapsüller tek birleşik kapsül grubu olarak bağlanabilir. | Symmetrically expanded top-bar capsules vertically by a minimal +1 px top and bottom, with an optional switch to merge side-by-side capsules into unified pill groups. |
| `about.whats_new_2` | `about` | Chromium ve Firefox GTK4/GTK3 renk seçicileriyle sıfır titremeli anlık açık/koyu tema geçişi. | Zero-flicker live Light/Dark switching via expanded GTK4/GTK3 browser color-mixer selectors without altering Libadwaita rows. |
| `about.whats_new_3` | `about` | Flatpak bwrap PID ad alanı ve UID doğrulamalı SingletonLock koruması + Gio.FileMonitor ile kapanışta otomatik senkronizasyon ve geri yükleme. | Flatpak bwrap PID-namespace and UID-verified SingletonLock protection with Gio.FileMonitor deferred apply/restore on browser exit. |
| `about.whats_new_4` | `about` | O(1) sıfır disk I/O özet hızlı yolu ve Renkler sekmesinde aramalı 42 tarayıcı kataloğu penceresi. | O(1) zero-disk-I/O digest fast path plus a searchable 42-browser catalog dialog under Colors. |
| `about.whats_new_5` | `about` | Tor Browser gizlilik yalıtımı, Vivaldi CSS mod koruması, Qutebrowser autoconfig ve Luakit theme.lua uyumuyla %100 kayıpsız geri yükleme. | Strict Tor privacy isolation, Vivaldi custom CSS dir preservation, Qutebrowser autoconfig safety, Luakit theme.lua injection, and 100% lossless restore. |
| `about.whats_new_6` | `about` | Kadraj Stüdyosunda 10 kata kadar daha hızlı kayıpsız PNG dışa aktarma ve Ghostty/Antigravity uyumu. | Up to 10x faster lossless PNG encoding in Framing Studio alongside native Antigravity and Ghostty D-Bus sync. |
| `about.whats_new_intro` | `about` | Duvar 0.17.0; daha dengeli üst panel kapsül sınırlarını, isteğe bağlı yan yana kapsül birleştirmeyi ve 42 tarayıcılı OKLab uyumunu sunar: | Duvar 0.17.0 refines top-bar capsule bounds, adds optional adjacent capsule merging, and keeps full 42-browser OKLab theme sync: |
| `colors.adwaita_desc` | `colors` | GTK 4.20+ · Açık/Koyu geçişleri anında uygulanır; yeni duvar kâğıdı veya profil renkleri yeni açılan pencerelerde geçerli olur. | GTK 4.20+ · Light/Dark transitions apply immediately; new wallpaper or profile colors take effect in newly opened windows. |
| `colors.adwaita_title` | `colors` | Libadwaita uygulamalarını renklendir | Theme Libadwaita Applications |
| `colors.analyzing` | `colors` | Açık ve koyu görseller inceleniyor… | Analyzing light and dark wallpapers… |
| `colors.antigravity_desc` | `colors` | ~/.gemini/config/config.json · 10 renk karakteri ve kontrast garantisiyle açık/koyu tema tohumlarını canlı eşitler. | ~/.gemini/config/config.json · Live-syncs light and dark theme seeds across all 10 color characters with contrast guarantees. |
| `colors.antigravity_title` | `colors` | Antigravity App’i renklendir | Theme Antigravity App |
| `colors.app_not_detected` | `colors` | Yapılandırma dizini algılanmadı; uygulama kuruluysa ayarlandıktan sonra kullanılabilir. | Configuration directory not detected; once the app is installed and configured, syncing activates automatically. |
| `colors.both_themes` | `colors` | Açık ve koyu tema | Light and dark theme |
| `colors.browsers_catalog_desc` | `colors` | Algılama durumunu incele veya tarayıcıları tek tek seç | Inspect detection state or toggle individual browsers |
| `colors.browsers_catalog_title` | `colors` | Desteklenen tüm tarayıcılar ({total}) | All supported browsers ({total}) |
| `colors.browsers_desc` | `colors` | {count}/{total} kurulu tarayıcı algılandı ({names}) · Açık/koyu tema duvar kâğıdına göre canlı senkronize edilir. | {count}/{total} installed browsers detected ({names}) · Light and dark themes stay synced with your wallpaper. |
| `colors.browsers_detected_badge` | `colors` | Algılandı | Detected |
| `colors.browsers_dialog_title` | `colors` | Desteklenen Tarayıcılar ({total}) | Supported Browsers ({total}) |
| `colors.browsers_group_chromium` | `colors` | Chromium ve Blink (20) | Chromium and Blink (20) |
| `colors.browsers_group_gecko` | `colors` | Firefox ve Gecko (13) | Firefox and Gecko (13) |
| `colors.browsers_group_qt_vim` | `colors` | QtWebEngine ve Klavye Odaklı (4) | QtWebEngine and Keyboard-First (4) |
| `colors.browsers_group_vivaldi` | `colors` | Vivaldi | Vivaldi |
| `colors.browsers_group_webkit` | `colors` | WebKitGTK ve Libadwaita (4) | WebKitGTK and Libadwaita (4) |
| `colors.browsers_none_detected` | `colors` | {total} tarayıcı desteklenir · Henüz kurulu tarayıcı profili algılanmadı; tarayıcı kurulduğunda otomatik etkinleşir. | {total} browsers supported · No installed browser profiles detected yet; activates once installed. |
| `colors.browsers_not_installed` | `colors` | Kurulu profil algılanmadı | No installed profile detected |
| `colors.browsers_search_placeholder` | `colors` | Tarayıcı adı veya motor ara… | Search browser name or engine… |
| `colors.browsers_status_live` | `colors` | Canlı GTK geçişi etkin | Live GTK transition active |
| `colors.browsers_status_pending` | `colors` | Tarayıcı açık — kapatıldığında geçiş tamamlanacak | Browser running — transition finishes when closed |
| `colors.browsers_status_synced` | `colors` | Tema senkronize edildi | Theme synchronized |
| `colors.browsers_title` | `colors` | Tarayıcıları renklendir (42 tarayıcı) | Theme Web Browsers (42 browsers) |
| `colors.capsule_merge_desc` | `colors` | Aynı panel kutusunda yan yana duran cam kapsülleri tek bir birleşik kapsül grubu olarak bağlar. | Joins side-by-side glass capsules within the same top-bar section into a single unified capsule. |
| `colors.capsule_merge_title` | `colors` | Yan yana kapsülleri birleştir | Merge Adjacent Capsules |
| `colors.capsule_strength_title` | `colors` | Kapsül cam yoğunluğu | Capsule Glass Density |
| `colors.card_label` | `colors` | Kart | Card |
| `colors.card_secondary` | `colors` | İkincil | Secondary |
| `colors.character_group_title` | `colors` | Renk karakteri | Palette Character |
| `colors.chip_focus` | `colors` | Odak | Focus |
| `colors.chip_passive` | `colors` | Pasif | Idle |
| `colors.chip_selected` | `colors` | Seçim | Selected |
| `colors.choose_for_both` | `colors` | Açık ve koyu tema için görsel seç | Choose image for light and dark themes |
| `colors.choose_for_theme` | `colors` | {title} için görsel seç | Choose image for {title} |
| `colors.compare_prompt` | `colors` | Üstteki açık ve koyu önizlemeleri karşılaştırıp istediğin karakteri kaydet. | Compare the light and dark previews above, then save your preferred character. |
| `colors.dark_preview` | `colors` | Koyu görünüm | Dark Appearance |
| `colors.dark_theme` | `colors` | Koyu tema | Dark Theme |
| `colors.enable_desc` | `colors` | User Themes olmadan da çalışır; başka bir Shell tema yöneticisiyle birlikte kullanma. | Works even without User Themes; avoid running alongside another Shell theme manager. |
| `colors.enable_title` | `colors` | Duvar temasını kullan | Use Duvar Theme |
| `colors.err_analyze_failed` | `colors` | Görsel okunamadı veya analiz zaman aşımına uğradı. Yerel bir görsel seçip tekrar dene. | Image could not be read or timed out. Choose a local image and try again. |
| `colors.err_pick_failed` | `colors` | Görsel seçilemedi. | Could not select image. |
| `colors.err_pick_folder` | `colors` | Duvar klasörünün içinden bir görsel seç. | Choose an image inside your wallpaper folder. |
| `colors.err_save_readonly` | `colors` | Palet kaydedilemedi; ayar yazmaya kapalı. | Could not save palette; settings are read-only. |
| `colors.err_wallpaper_changed` | `colors` | Duvar kâğıdı değişti. Önce paletleri yeniden hazırla. | Wallpaper changed. Generate palettes again first. |
| `colors.err_worker_start` | `colors` | Renk analiz aracı başlatılamadı. | Could not start the color analyzer. |
| `colors.follow_desc` | `colors` | Yeni görsel seçildiğinde mevcut palet karakteriyle renkleri otomatik yeniler. | Automatically re-extracts colors using your saved character whenever a wallpaper changes. |
| `colors.follow_title` | `colors` | Duvar kâğıdı değişince renkleri güncelle | Update Colors When Wallpaper Changes |
| `colors.ghostty_desc` | `colors` | ~/.config/ghostty/themes · Duvar-light / Duvar-dark temalarını yazar (theme = light:Duvar-light,dark:Duvar-dark) ve açık Ghostty’yi D-Bus ile yeniler. | ~/.config/ghostty/themes · Writes Duvar-light / Duvar-dark themes (theme = light:Duvar-light,dark:Duvar-dark) and reloads running Ghostty via D-Bus. |
| `colors.ghostty_title` | `colors` | Ghostty Terminal’i renklendir | Theme Ghostty Terminal |
| `colors.group_theme_desc` | `colors` | Açık ve koyu duvar kâğıtlarından GNOME Shell, üst panel ve uygulamalar için canlı renk üretir. | Generates adaptive colors for GNOME Shell, the top bar, and apps from your light and dark wallpapers. |
| `colors.group_theme_title` | `colors` | Duvar kâğıdından tema | Wallpaper-Driven Theme |
| `colors.gtk_desc` | `colors` | GTK 3 ve klasik GTK 4 uygulamalarına uyumlu palet uygular. | Applies matching light and dark palettes to GTK 3 and classic GTK 4 apps. |
| `colors.gtk_title` | `colors` | GTK uygulamalarını da renklendir | Theme GTK Applications |
| `colors.last_saved` | `colors` | Son kayıt | Saved Palette |
| `colors.layers_group_desc` | `colors` | Renklerin hangi masaüstü katmanlarına yansıtılacağını belirle. | Choose which desktop layers receive your adaptive wallpaper palette. |
| `colors.layers_group_title` | `colors` | Uygulama katmanları ve takip | Desktop Layers and Sync |
| `colors.light_preview` | `colors` | Açık görünüm | Light Appearance |
| `colors.light_theme` | `colors` | Açık tema | Light Theme |
| `colors.no_image` | `colors` | Görsel yok | No image |
| `colors.palette_row` | `colors` | Palet | Palette |
| `colors.panel_group_desc` | `colors` | Hem açık hem koyu temada üst panel öğelerinin okunabilirlik stilini anlık olarak seç. | Instantly adjust top-bar readability in both light and dark modes. |
| `colors.panel_group_title` | `colors` | Üst panel ve kapsül görünümü | Top Bar and Floating Capsules |
| `colors.panel_style_title` | `colors` | Üst panel stili | Top Bar Style |
| `colors.pick_for_both` | `colors` | Her iki tema için görsel seç ve uygula | Choose and apply image for both themes |
| `colors.pick_for_theme` | `colors` | {title} için uygula | Apply for {title} |
| `colors.prepare_palettes` | `colors` | 10 paleti hazırla | Generate 10 Palettes |
| `colors.prepare_prompt` | `colors` | Bu duvar kâğıtlarına ait renkleri görmek için paletleri hazırla. | Generate palettes to preview colors from your current wallpapers. |
| `colors.preview_title` | `colors` | Önizleme | Preview |
| `colors.profile_0_desc` | `colors` | Görselin ana tonu, ölçülü renk ve net katmanlar. | Main wallpaper hue with measured saturation and crisp surfaces. |
| `colors.profile_0_name` | `colors` | Dengeli | Balanced |
| `colors.profile_1_desc` | `colors` | Sütlü yüzeyler, pudra tonlu kartlar ve yumuşak seçimler. | Soft milky surfaces, powdery cards, and gentle selections. |
| `colors.profile_1_name` | `colors` | Pastel | Pastel |
| `colors.profile_2_desc` | `colors` | Doygun vurgu, renkli kenarlar ve belirgin etkileşimler. | Rich accent color, tinted borders, and expressive states. |
| `colors.profile_2_name` | `colors` | Canlı | Vibrant |
| `colors.profile_3_desc` | `colors` | Kil ve taş tonları; sıcak, mat yüzeyler. | Clay and stone tones with warm matte surfaces. |
| `colors.profile_3_name` | `colors` | Toprak | Earth |
| `colors.profile_4_desc` | `colors` | Maviye yaklaşan kenarlar ve soğuk, ferah yüzeyler. | Blue-leaning edges with crisp, airy cool surfaces. |
| `colors.profile_4_name` | `colors` | Serin | Cool |
| `colors.profile_5_desc` | `colors` | Kehribara yaklaşan detaylar ve krem tonlu yüzeyler. | Amber-leaning details with creamy warm surfaces. |
| `colors.profile_5_name` | `colors` | Sıcak | Warm |
| `colors.profile_6_desc` | `colors` | Komşu ton: yüzeyde görselin rengi, odakta yan tonu. | Neighboring hue: wallpaper tint on surfaces, adjacent hue on focus. |
| `colors.profile_6_name` | `colors` | Analog | Analogous |
| `colors.profile_7_desc` | `colors` | Daha koyu taban, tok vurgu ve güçlü katman ayrımı. | Deeper base, grounded accent, and bold layer separation. |
| `colors.profile_7_name` | `colors` | Derin | Deep |
| `colors.profile_8_desc` | `colors` | Soluk taş tonları ve daha sakin geçişler. | Subdued stone tones and calmer transitions. |
| `colors.profile_8_name` | `colors` | Yumuşak | Muted |
| `colors.profile_9_desc` | `colors` | Renksiz yüzey ve kontroller; ayrımı ton farkı sağlar. | Neutral surfaces and controls separated purely by luminance. |
| `colors.profile_9_name` | `colors` | Mono | Monochrome |
| `colors.save_palette` | `colors` | Seçili paleti kaydet | Save Selected Palette |
| `colors.status_title` | `colors` | Tema durumu | Theme Status |
| `colors.strength_balanced` | `colors` | Dengeli cam | Balanced Glass |
| `colors.strength_balanced_desc` | `colors` | Yüksek okunabilirlik ve zarif yarı saydamlık dengesi. | Balanced contrast and refined translucency for everyday wallpapers. |
| `colors.strength_crisp` | `colors` | Belirgin kapsül | Crisp Capsule |
| `colors.strength_crisp_desc` | `colors` | Çok hareketli duvar kâğıtlarında en net ayrım ve maksimum kontrast. | Strongest separation and maximum contrast over very detailed wallpapers. |
| `colors.strength_subtle` | `colors` | Hafif cam | Subtle Glass |
| `colors.strength_subtle_desc` | `colors` | Daha geçirgen, duvar kâğıdını öne çıkaran ince cam kapsüller. | More translucent glass pills that keep the wallpaper front and center. |
| `colors.style_capsule` | `colors` | Yüzen kapsül | Floating Capsule |
| `colors.style_capsule_desc` | `colors` | Açık ve koyu temada her üst panel öğesini uyumlu cam kapsül içine alır. | Ambient-tinted glass pills in both light and dark modes. |
| `colors.style_plain` | `colors` | Sade mürekkep | Plain Ink |
| `colors.style_plain_desc` | `colors` | Kapsül ve perde olmadan her öğenin rengini arka plana göre ayarlar. | Adjusts each item’s ink color directly against the wallpaper without capsules or scrim. |
| `colors.style_scrim` | `colors` | Üst perde | Top Scrim |
| `colors.style_scrim_desc` | `colors` | Şeffaf üst panelde arka planı dengeleyen yumuşak geçiş perdesi uygular. | Applies a soft gradient scrim behind the transparent top bar to balance contrast. |
| `colors.style_smart` | `colors` | Akıllı kapsül | Smart Capsule |
| `colors.style_smart_desc` | `colors` | Temiz bölgelerde uyarlanabilir mürekkep, karmaşık bölgelerde otomatik kapsül kullanır. | Uses adaptive ink over clean regions and automatic capsules over busy regions. |
| `colors.toast_saved` | `colors` | Renk karakteri kaydedildi. | Palette character saved. |
| `colors.toast_saved_enable` | `colors` | Karakter kaydedildi. Kullanmak için Duvar temasını aç. | Palette saved. Enable Use Duvar Theme to apply it. |
| `colors.wallpapers_desc_gallery` | `colors` | Her düğme yalnızca adını taşıdığı temanın görselini değiştirir. | Each button updates only the theme mode shown on its label. |
| `colors.wallpapers_desc_store` | `colors` | Duvar kâğıtlarını GNOME Ayarları üzerinden değiştirdiğinde palet otomatik yenilenir. | Change your wallpapers in GNOME Settings and Duvar updates palettes automatically. |
| `colors.wallpapers_group` | `colors` | Duvar kâğıtları | Active Wallpapers |
| `common.active` | `common` | Etkin | Active |
| `common.all` | `common` | Tümü | All |
| `common.apply` | `common` | Uygula | Apply |
| `common.apply_both` | `common` | İki tema için uygula | Apply for both themes |
| `common.apply_both_short` | `common` | İkisi | Both |
| `common.apply_dark` | `common` | Koyu tema için uygula | Set for Dark Theme |
| `common.apply_dark_short` | `common` | Koyuya uygula | Set Dark |
| `common.apply_light` | `common` | Açık tema için uygula | Set for Light Theme |
| `common.apply_light_short` | `common` | Açığa uygula | Set Light |
| `common.apply_uncropped` | `common` | Kırpmadan uygula | Apply uncropped |
| `common.cancel` | `common` | Vazgeç | Cancel |
| `common.canceled` | `common` | İptal edildi | Canceled |
| `common.categories` | `common` | Kategoriler | Categories |
| `common.clear` | `common` | Temizle | Clear |
| `common.confirm_apply` | `common` | Onayla ve uygula | Confirm and apply |
| `common.done` | `common` | Tamamlandı | Completed |
| `common.download` | `common` | İndir | Download |
| `common.downloaded` | `common` | İndirildi | Downloaded |
| `common.downloading` | `common` | İndiriliyor… | Downloading… |
| `common.failed` | `common` | Başarısız | Failed |
| `common.favorite_toggle` | `common` | Favoriye ekle / çıkar | Toggle Favorite |
| `common.filter` | `common` | Süz | Filter |
| `common.manage_sources` | `common` | Kaynakları yönet | Manage Sources |
| `common.off` | `common` | Kapalı | Off |
| `common.open_folder` | `common` | Klasörü aç | Open Folder |
| `common.open_source` | `common` | Kaynağı tarayıcıda aç | Open Source Page |
| `common.open_viewer` | `common` | Görüntüleyicide aç | Open in Viewer |
| `common.paused` | `common` | Duraklatıldı | Paused |
| `common.queued` | `common` | Sırada | Queued |
| `common.ready` | `common` | Hazır | Ready |
| `common.refresh` | `common` | Yeniden yükle | Reload |
| `common.reset` | `common` | Sıfırla | Reset |
| `common.retry` | `common` | Tekrar dene | Retry |
| `common.source` | `common` | Kaynak | Source |
| `common.trash` | `common` | Çöp kutusuna taşı | Move to Trash |
| `common.undo` | `common` | Geri al | Undo |
| `compat.no_dates` | `compat` | Tarih bilgisi sunmayan kaynaklar ({sources}) listenin sonunda gruplanır. | Sources without dates ({sources}) are grouped at the end. |
| `compat.no_dims_hidden` | `compat` | Ön boyut verisi sunmayan kaynaklar ({sources}) boyut filtresinde gizlenir. | Sources without pre-fetched dimensions ({sources}) are hidden by size filters. |
| `compat.no_dims_tail` | `compat` | Ön boyut verisi sunmayan kaynaklar ({sources}) sondan listelenir. | Sources without pre-fetched dimensions ({sources}) are listed at the end. |
| `compat.no_sources` | `compat` | Hiçbir kaynak etkin değil; Kaynaklar penceresinden en az bir kaynak aç. | No sources enabled; turn on at least one source in Wallpaper Sources. |
| `compat.no_tags` | `compat` | Etiket verisi olmayan kaynaklar ({sources}) konu ve etiket kuralında elenir. | Sources without tags ({sources}) are excluded by topic or tag rules. |
| `compat.unknown_blocked` | `compat` | Etiketsiz içerik izni kapalı olduğu için {sources} gizlenir. | {sources} hidden because Unrated Content permission is off. |
| `compat.wh_adult_key_needed` | `compat` | Wallhaven yetişkin (NSFW) sınıfı için ücretsiz API anahtarı gerekir; şimdilik SFW/Şüpheli sonuçlar gösterilir. | Wallhaven Adult (NSFW) requires a free API key; showing SFW/Sketchy results in the meantime. |
| `cropper.apply_target_with_res` | `cropper` | {target} uygula ({width}×{height}) | Apply {target} ({width}×{height}) |
| `cropper.desktop_preview` | `cropper` | Üst Çubuk Önizleme | Top Bar Preview |
| `cropper.grid_center` | `cropper` | Merkez ve Güvenli Alan | Center and Safe Zone |
| `cropper.grid_diagonal` | `cropper` | Çapraz Çizgiler | Diagonals |
| `cropper.grid_golden` | `cropper` | Altın Oran | Golden Ratio |
| `cropper.grid_label` | `cropper` | Kompozisyon kılavuzu (G) | Composition guide (G) |
| `cropper.grid_none` | `cropper` | Kılavuz Yok | No Guide |
| `cropper.grid_thirds` | `cropper` | Üçler Kuralı (3×3) | Rule of Thirds (3×3) |
| `cropper.monitor_template` | `cropper` | Ekran {index} | Display {index} |
| `cropper.output_native` | `cropper` | Özgün Kırpım Pikseli | Native Crop Pixels |
| `cropper.output_screen` | `cropper` | Ekran Çözünürlüğü ({width}×{height}) | Screen Resolution ({width}×{height}) |
| `cropper.preset_1to1` | `cropper` | 1:1 Piksel | 1:1 Pixel |
| `cropper.preset_center` | `cropper` | Ortala | Center |
| `cropper.preset_max` | `cropper` | Tam Sığdır | Fit Max |
| `cropper.preset_top` | `cropper` | Üst Odak | Top Focus |
| `cropper.quality_exact` | `cropper` | Tam 1:1 | Exact 1:1 |
| `cropper.quality_good` | `cropper` | İyi | Good |
| `cropper.quality_super` | `cropper` | Süper Net | Super Sharp |
| `cropper.quality_upscale` | `cropper` | Büyütülecek | Upscaled |
| `cropper.spanned_monitors` | `cropper` | Tüm ekranlar (Geniş) | All displays (Spanned) |
| `cropper.title` | `cropper` | Duvar Kâğıdı Kadraj Stüdyosu | Wallpaper Framing Studio |
| `cropper.toast_cropped_applied` | `cropper` | Kadrajlanmış duvar kâğıdı ({width}×{height}) uygulandı. | Framed wallpaper ({width}×{height}) applied. |
| `downloads.cancel_all` | `downloads` | Tümünü iptal et | Cancel All |
| `downloads.clear_completed` | `downloads` | Tamamlananları temizle | Clear Completed |
| `downloads.empty` | `downloads` | Henüz indirilmiş görsel yok. Keşfet’ten bir görsel indir. | No downloaded wallpapers yet. Download one from Explore. |
| `downloads.queue_empty` | `downloads` | Aktif veya bekleyen indirme yok. | No active or pending downloads. |
| `downloads.queue_search` | `downloads` | Kuyrukta ara… | Search queue… |
| `downloads.queue_title` | `downloads` | İndirme kuyruğu | Download Queue |
| `downloads.refresh_downloads` | `downloads` | İndirilenleri yenile | Refresh Downloads |
| `downloads.retry_failed` | `downloads` | Başarısızları tekrar dene | Retry Failed |
| `downloads.subtitle` | `downloads` | Cihazındaki yerel duvar kâğıtları. Etkin içerik izinleri burada da geçerlidir. | Local wallpapers on this device. Active content permissions apply here too. |
| `downloads.title` | `downloads` | İndirilen görseller | Downloaded Wallpapers |
| `explore.all_loaded` | `explore` | Tüm sonuçlar yüklendi | All results loaded |
| `explore.favorites_tooltip` | `explore` | Favorileri göster (en fazla 128) | Show favorites (up to 128) |
| `explore.hide_seen` | `explore` | Daha önce görülmüşleri gizle | Hide already-seen wallpapers |
| `explore.load_more` | `explore` | Daha fazla sonuç yükle | Load more results |
| `explore.no_favorites` | `explore` | Eşleşen favori yok | No matching favorites |
| `explore.no_results` | `explore` | Eşleşen görsel yok | No matching wallpapers |
| `explore.no_sources` | `explore` | Etkin kaynak yok | No active sources |
| `explore.owned_local` | `explore` | Yerelde var | On disk |
| `explore.recent_searches` | `explore` | Son aramalar | Recent Searches |
| `explore.refresh_keep` | `explore` | Sonuçları koruyarak yenile | Refresh keeping results |
| `explore.search_placeholder` | `explore` | Duvar kâğıdı ara… | Search wallpapers… |
| `explore.sort_landscape` | `explore` | Yatay oran | Widescreen |
| `explore.sort_latest` | `explore` | En yeni | Newest |
| `explore.sort_random` | `explore` | Rastgele | Random |
| `explore.sort_recommended` | `explore` | Önerilen | Recommended |
| `explore.sort_resolution` | `explore` | Çözünürlük | Resolution |
| `explore.sort_tooltip` | `explore` | Sıralama ölçütü | Sort order |
| `explore.status_line` | `explore` | {count} görsel · {state} · {sources} kaynak | {count} wallpapers · {state} · {sources} sources |
| `explore.tools_history` | `explore` | Keşfet araçları ve geçmiş | Explore tools and history |
| `filters.all_orientations` | `filters` | Tüm yönler | All orientations |
| `filters.allow_missing_dims_desc` | `filters` | Ön çözünürlük verisi sunmayan kaynaklardaki görselleri boyut filtresinde gizlemez. | Keeps items from sources that do not report upfront pixel sizes when dimension filters are active. |
| `filters.allow_missing_dims_title` | `filters` | Boyut bilgisi olmayan görselleri göster | Include images with unknown dimensions |
| `filters.exclude_tags_label` | `filters` | Hariç tutulacak etiketler (virgülle) | Exclude tags (comma-separated) |
| `filters.explicit_desc` | `filters` | Başlangıçta kapalıdır. Wallhaven bu sınıf için API anahtarı ister. | Off by default. Wallhaven requires an API key for this rating. |
| `filters.explicit_title` | `filters` | Yetişkin | Explicit |
| `filters.formats` | `filters` | Dosya biçimleri | File Formats |
| `filters.include_tags_label` | `filters` | Dahil edilecek etiketler (virgülle) | Include tags (comma-separated) |
| `filters.min_resolution` | `filters` | Minimum çözünürlük | Minimum Resolution |
| `filters.no_limit` | `filters` | Sınır yok | No limit |
| `filters.orient_landscape` | `filters` | Yatay | Landscape |
| `filters.orient_portrait` | `filters` | Dikey | Portrait |
| `filters.orient_square` | `filters` | Kare | Square |
| `filters.orientation` | `filters` | Görsel yönü | Orientation |
| `filters.permissions_desc` | `filters` | Kaynağın güvenlik etiketine göre uygulanır. Kategori seçimi bu izinleri değiştirmez. | Applied using each source’s rating metadata. Selecting categories never enables sensitive ratings. |
| `filters.permissions_title` | `filters` | İçerik izinleri | Content Permissions |
| `filters.questionable_desc` | `filters` | Hassas veya sınırda etiketlenmiş görseller. | Images tagged suggestive or borderline. |
| `filters.questionable_title` | `filters` | Şüpheli | Questionable |
| `filters.remember_sensitive_desc` | `filters` | Kapalıyken her yeni pencere yalnızca SFW ile başlar. | When off, every new window starts in SFW-only mode. |
| `filters.remember_sensitive_title` | `filters` | Hassas içerik izinlerini hatırla | Remember Sensitive Permissions |
| `filters.reset_safe` | `filters` | Filtreleri güvenli varsayılana döndür | Reset Filters to Safe Defaults |
| `filters.sfw_desc` | `filters` | Kaynağın güvenli olarak etiketlediği görseller. | Images marked safe by the source. |
| `filters.sfw_title` | `filters` | SFW | SFW |
| `filters.source_compat` | `filters` | Etkin kaynak uyumu | Active Source Compatibility |
| `filters.specs_desc` | `filters` | Minimum piksel boyutu, yön ve dosya biçimi tercihleri. | Minimum pixel size, orientation, and file format rules. |
| `filters.specs_title` | `filters` | Çözünürlük ve biçim | Resolution and Format |
| `filters.tag_rules` | `filters` | Etiket kuralları | Tag Rules |
| `filters.unknown_desc` | `filters` | Müze arşivleri güvenlik derecesi sunmadığı için Etiketsiz içerik izni gerektirir. | Museum archives and local folders do not include rating tags and require this permission. |
| `filters.unknown_title` | `filters` | Etiketsiz içerik | Unrated Content |
| `lightbox.checkerboard` | `lightbox` | Şeffaflık daması (T) | Transparency grid (T) |
| `lightbox.controls_hint` | `lightbox` | Tekerlek: yakınlaştır · Boşluk/Sürükle: kaydır · C: kadraj · Sağ tık: menü | Wheel: zoom · Space/Drag: pan · C: crop · Right-click: menu |
| `lightbox.crop_and_apply` | `lightbox` | Kadrajla ve uygula | Frame and apply |
| `lightbox.crop_mode` | `lightbox` | Ekran kadrajı (C) | Screen framing (C) |
| `lightbox.fit_window` | `lightbox` | Ekrana sığdır (0) | Fit to Window (0) |
| `lightbox.flip_h` | `lightbox` | Yatay çevir (H) | Flip horizontal (H) |
| `lightbox.flip_v` | `lightbox` | Dikey çevir (V) | Flip vertical (V) |
| `lightbox.info_drawer` | `lightbox` | Görsel bilgileri ve etiketler (I) | Image info and tags (I) |
| `lightbox.info_title` | `lightbox` | Görsel bilgileri | Image Details |
| `lightbox.loading_original` | `lightbox` | Özgün dosya yükleniyor… | Loading full resolution… |
| `lightbox.meta_aspect` | `lightbox` | En-boy oranı | Aspect ratio |
| `lightbox.meta_author` | `lightbox` | Sanatçı | Artist |
| `lightbox.meta_license` | `lightbox` | Lisans | License |
| `lightbox.meta_rating` | `lightbox` | Sınıf | Rating |
| `lightbox.meta_resolution` | `lightbox` | Çözünürlük | Resolution |
| `lightbox.monitor_match_crop` | `lightbox` | {width}×{height} ekran için kadraj önerilir | Framing recommended for {width}×{height} display |
| `lightbox.monitor_match_exact` | `lightbox` | {width}×{height} ekranla birebir uyumlu | Exact match for {width}×{height} display |
| `lightbox.next_image` | `lightbox` | Sonraki görsel (→) | Next image (→) |
| `lightbox.prev_image` | `lightbox` | Önceki görsel (←) | Previous image (←) |
| `lightbox.rotate_ccw` | `lightbox` | 90° sola döndür (Shift+R) | Rotate 90° CCW (Shift+R) |
| `lightbox.rotate_cw` | `lightbox` | 90° sağa döndür (R) | Rotate 90° CW (R) |
| `lightbox.status_100` | `lightbox` | Özgün dosya · {width} × {height} piksel · %100 | Original · {width} × {height} px · 100% |
| `lightbox.status_fit` | `lightbox` | Özgün dosya · {width} × {height} piksel · Ekrana sığdırılıyor | Original · {width} × {height} px · Fit to window |
| `lightbox.toast_both_set` | `lightbox` | İki temanın duvar kâğıdı ayarlandı. | Light and dark wallpapers updated. |
| `lightbox.toast_dark_set` | `lightbox` | Koyu temanın duvar kâğıdı ayarlandı. | Dark theme wallpaper updated. |
| `lightbox.toast_fav_added` | `lightbox` | Favorilere eklendi. | Added to favorites. |
| `lightbox.toast_fav_removed` | `lightbox` | Favorilerden çıkarıldı. | Removed from favorites. |
| `lightbox.toast_light_set` | `lightbox` | Açık temanın duvar kâğıdı ayarlandı. | Light theme wallpaper updated. |
| `lightbox.toast_restored` | `lightbox` | Görsel geri yüklendi. | Image restored. |
| `lightbox.toast_trashed` | `lightbox` | Görsel çöp kutusuna taşındı. | Moved image to Trash. |
| `lightbox.transforms` | `lightbox` | Döndürme ve görünüm | Transform and view |
| `lightbox.zoom_100` | `lightbox` | %100 gerçek piksel (1) | 100% native pixels (1) |
| `lightbox.zoom_200` | `lightbox` | %200 yakınlaştır (2) | Zoom 200% (2) |
| `lightbox.zoom_fill` | `lightbox` | Ekrana doldur (F) | Fill window (F) |
| `lightbox.zoom_in` | `lightbox` | Yakınlaştır | Zoom In |
| `lightbox.zoom_out` | `lightbox` | Uzaklaştır | Zoom Out |
| `settings.cache_desc` | `settings` | 5 GB’a kadar büyütülebilen küçük resim/özgün önbelleği ve ayrı keşif hafızası. | Configurable up to 5 GB for thumbnails/originals plus a separate discovery memory. |
| `settings.cache_limit_desc` | `settings` | Küçük resim ve özgün önbelleği için en yüksek disk kullanımı. | Maximum disk usage for scaled thumbnails and original image cache. |
| `settings.cache_limit_title` | `settings` | Önbellek boyut sınırı (MiB) | Cache size limit (MiB) |
| `settings.cache_manage` | `settings` | Önbellek yönetimi | Cache Management |
| `settings.checkerboard_title` | `settings` | Saydam görsellerde dama zemini | Checkerboard for Transparent Images |
| `settings.clear_memory` | `settings` | Keşif hafızasını temizle | Clear discovery memory |
| `settings.clear_sensitive` | `settings` | Hassas önbelleği temizle | Clear Sensitive Cache |
| `settings.clear_thumbs` | `settings` | Küçük resim önbelleğini temizle | Clear Thumbnail Cache |
| `settings.crop_on_apply_desc` | `settings` | Ekran çözünürlüğüne göre kırpma, döndürme ve odak şablonunu gösterir. | Shows screen-resolution crop, rotation and focus framing before setting wallpaper. |
| `settings.crop_on_apply_title` | `settings` | Uygularken ekran kadrajını aç | Open screen framing on apply |
| `settings.download_dir` | `settings` | İndirme klasörü | Download Folder |
| `settings.export_diag` | `settings` | Tanı olaylarını JSON olarak kaydet | Export Diagnostics as JSON |
| `settings.export_diag_desc` | `settings` | Son 256 olay; görseller ve API anahtarları içermez. | Last 256 events; contains no images or API keys. |
| `settings.group_appearance` | `settings` | Görünüm ve gizlilik | Appearance and Privacy |
| `settings.group_cache` | `settings` | Önbellek ve bakım | Cache and Maintenance |
| `settings.group_collections` | `settings` | Koleksiyonlar | Collections |
| `settings.group_files` | `settings` | Dosyalar ve duvar kâğıdı | Files and Wallpaper |
| `settings.history_desc` | `settings` | Başlangıçta kapalıdır. Kapattığında kayıtlı geçmiş temizlenir. | Off by default. Turning it off clears saved queries. |
| `settings.history_title` | `settings` | Arama geçmişini hatırla | Remember Search History |
| `settings.lang_default` | `settings` | Varsayılan | Default |
| `settings.language_changed_toast` | `settings` | Dil güncellendi. Tüm sekmeler için pencereyi kapatıp aç. | Language updated. Reopen preferences to refresh all tabs. |
| `settings.language_desc` | `settings` | Varsayılan Türkçe’dir; 10 dil desteklenir. | Defaults to Turkish; 10 languages are built in. |
| `settings.language_title` | `settings` | Uygulama dili | Language |
| `settings.local_dir` | `settings` | Resim klasörü | Local Pictures Folder |
| `settings.memory_limit_desc` | `settings` | Görülmüş görsel geçmişi ve yerel öneri profili için ayrı disk kotası (5 GB’a kadar). | Separate disk quota for seen-wallpaper history and local recommendation profile (up to 5 GB). |
| `settings.memory_limit_title` | `settings` | Keşif hafızası sınırı (MiB) | Discovery memory limit (MiB) |
| `settings.memory_stats` | `settings` | {count} görülmüş · {size} / {limit} MiB | {count} seen · {size} / {limit} MiB |
| `settings.not_set` | `settings` | Henüz seçilmedi | Not selected yet |
| `settings.pick_folder` | `settings` | Klasör seç | Choose folder |
| `settings.shortcuts_desc` | `settings` | Ctrl+F: ara · Ctrl+1–5: sekmeler · Önizleme: tekerlek yakınlaştır · sol sürükle kaydır · sağ tık menü · ←/→ gez · I: bilgiler · 0/1: sığdır/%100 | Ctrl+F: search · Ctrl+1–5: tabs · Lightbox: wheel zoom · drag pan · right-click menu · ←/→ browse · I: info · 0/1: fit/100% |
| `settings.shortcuts_title` | `settings` | Klavye ve fare kısayolları | Keyboard and Mouse Shortcuts |
| `settings.sources_row` | `settings` | Görsel kaynakları | Wallpaper Sources |
| `settings.undo_last` | `settings` | Son uygulamayı geri al | Undo Last Wallpaper |
| `settings.undo_last_desc` | `settings` | Önceki açık ve koyu duvar kâğıdı çiftini geri yükler. | Restores the previous light and dark wallpaper pair. |
| `sources.add_key_action` | `sources` | Anahtar ekle | Add key |
| `sources.badge_cc` | `sources` | Açık lisans | Open license |
| `sources.badge_hd` | `sources` | Çözünürlük | Dimensions |
| `sources.badge_live` | `sources` | Canlı akış | Live feed |
| `sources.badge_local_recursive` | `sources` | Alt klasörler · Önbellekli | Subfolders · Cached |
| `sources.badge_photo` | `sources` | Fotoğraf | Photography |
| `sources.badge_static` | `sources` | Statik depo | Static repo |
| `sources.badge_wh_key` | `sources` | NSFW için API anahtarı | API key for NSFW |
| `sources.bulk_defaults` | `sources` | Önerilen varsayılana dön | Reset defaults |
| `sources.bulk_disable_visible` | `sources` | Görünenleri kapat | Disable visible |
| `sources.bulk_enable_visible` | `sources` | Görünenleri aç | Enable visible |
| `sources.cap_keyed` | `sources` | Anahtarlı | Key required |
| `sources.cap_keyless` | `sources` | Anahtarsız | No key |
| `sources.cap_line1` | `sources` | Arama: {search} · Tarih: {dates} · Boyut: {dimensions} | Search: {search} · Dates: {dates} · Dimensions: {dimensions} |
| `sources.cap_line2` | `sources` | Etiket: {tags} · Güvenlik derecesi: {ratings} · Lisans: {license} | Tags: {tags} · Ratings: {ratings} · License: {license} |
| `sources.cap_line3` | `sources` | Erişim: {access}{extra} | Access: {access}{extra} |
| `sources.cap_no` | `sources` | Yok | No |
| `sources.cap_wh_adult_key` | `sources` |  (yetişkin sınıfı anahtar ister) |  (explicit rating requires API key) |
| `sources.cap_yes` | `sources` | Var | Yes |
| `sources.custom_reddit_add_btn` | `sources` | Ekle | Add |
| `sources.custom_reddit_add_desc` | `sources` | Herhangi bir herkese açık subreddit adını yaz (örn. wallpaper veya cyberpunkgame). | Enter any public subreddit name (e.g. wallpaper or cyberpunkgame). |
| `sources.custom_reddit_add_title` | `sources` | Özel Reddit kaynağı ekle | Add custom Reddit source |
| `sources.custom_reddit_added` | `sources` | {sub} kaynaklara eklendi. | Added {sub} to sources. |
| `sources.custom_reddit_exists` | `sources` | {sub} zaten listede bulunuyor. | {sub} is already in the list. |
| `sources.custom_reddit_invalid` | `sources` | Geçersiz subreddit adı (2–24 harf, rakam veya alt çizgi). | Invalid subreddit name (2–24 letters, digits or underscore). |
| `sources.custom_reddit_nsfw_tip` | `sources` | Bu subreddit yetişkin (NSFW) içerik barındırıyorsa işaretle | Toggle on if this subreddit contains adult (NSFW) content |
| `sources.custom_reddit_remove` | `sources` | Özel subredditi kaldır | Remove custom subreddit |
| `sources.filter_all` | `sources` | Tüm gruplar | All groups |
| `sources.group_adult_desc` | `sources` | Şüpheli ve yetişkin derecelendirmesi destekleyen kaynaklar. | Sources with Sketchy and Adult content ratings. |
| `sources.group_adult_title` | `sources` | Portre, yetişkin ve sanat | Portrait, adult, and art |
| `sources.group_community_desc` | `sources` | Sürekli yeni duvar kâğıdı yüklenen topluluk ve dijital sanat akışları. | Continuously updated community and digital art feeds. |
| `sources.group_community_title` | `sources` | Canlı topluluk ve sanat | Live Communities and Art |
| `sources.group_github_desc` | `sources` | Seçkin masaüstü duvar kâğıdı depoları; 7 günlük ağaç önbelleğiyle hızlı arama. | Curated desktop wallpaper repositories with 7-day cached tree indexing. |
| `sources.group_github_title` | `sources` | GitHub masaüstü depoları (20 sabit koleksiyon) | GitHub Desktop Repos (20 Static Collections) |
| `sources.group_local_desc` | `sources` | Cihazındaki klasör ve alt klasörlerden asenkron okuma. | Async recursive scanning across your local folders. |
| `sources.group_local_title` | `sources` | Yerel koleksiyon | Local collection |
| `sources.group_museum_desc` | `sources` | Açık erişimli müze ve sanat eserleri (Etiketsiz izni gerekir). | Open-access museum artworks (requires Unrated permission). |
| `sources.group_museum_title` | `sources` | Müze arşivleri | Museum archives |
| `sources.group_photo_desc` | `sources` | Gerçek fotoğraf ve genel duvar kâğıdı koleksiyonları. | Real photography and curated wallpaper collections. |
| `sources.group_photo_title` | `sources` | Genel ve fotoğraf | General and photography |
| `sources.group_reddit_nsfw_desc` | `sources` | 50 herkese açık NSFW subreddit (varsayılan kapalı, açık onaylı ve güvenlik filtreli). | 50 public NSFW subreddits (disabled by default, opt-in and safety-filtered). |
| `sources.group_reddit_nsfw_title` | `sources` | Reddit — Yetişkin (NSFW) | Reddit — Adult (NSFW) |
| `sources.group_reddit_sfw_desc` | `sources` | 50 herkese açık SFW/masaüstü subreddit. Hesapsız çalışır; Reddit hesabı bağlanırsa canlı OAuth2 kullanılır. | 50 public SFW/desktop subreddits. Works without login; uses live OAuth2 when a Reddit account is connected. |
| `sources.group_reddit_sfw_title` | `sources` | Reddit — Masaüstü (SFW) | Reddit — Desktop (SFW) |
| `sources.local_folder` | `sources` | Yerel klasör | Local Folder |
| `sources.reddit_custom_desc` | `sources` | Kendi r/subreddit kaynaklarını ekle veya isteğe bağlı Reddit OAuth2 hesabını bağla. | Add your own r/subreddit feeds or optionally connect your Reddit OAuth2 account. |
| `sources.reddit_custom_title` | `sources` | Reddit · Özel Topluluklar ve Hesap | Reddit · Custom Communities and Account |
| `sources.reddit_oauth_actions_title` | `sources` | Hesap bağlantısı | Account connection |
| `sources.reddit_oauth_connected` | `sources` | Bağlı: u/{user} · Resmi oauth.reddit.com etkin | Connected: u/{user} · Official oauth.reddit.com active |
| `sources.reddit_oauth_disconnect` | `sources` | Bağlantıyı kes | Disconnect |
| `sources.reddit_oauth_disconnected` | `sources` | Bağlı değil · Varsayılan anahtarsız arşiv (Arctic Shift) kullanılıyor | Not connected · Using zero-login public archive (Arctic Shift) |
| `sources.reddit_oauth_guide_desc` | `sources` | Reddit, Sorumlu Geliştirici Politikası ile bireysel uygulama oluşturmayı kapattı; normal kullanım için oturum gerekmez ve Arctic Shift arşivi otomatik çalışır. Önceden onaylı bir Reddit Data API uygulaman varsa Client ID ve Client Secret gir. | Reddit closed self-service app creation under its Responsible Builder Policy; normal browsing needs no login and uses Arctic Shift automatically. Enter your Client ID and Client Secret below only if you hold a pre-approved Reddit Data API app. |
| `sources.reddit_oauth_guide_title` | `sources` | 2026 Reddit API politikası (hesap gerekmez) | 2026 Reddit API policy (no login needed) |
| `sources.reddit_oauth_keyring_ok` | `sources` | Belirteçler yalnızca GNOME Anahtarlık (Keyring) içinde şifreli saklanır. | Tokens are stored encrypted exclusively inside GNOME Keyring. |
| `sources.reddit_oauth_login` | `sources` | Reddit ile Bağlan | Connect Reddit |
| `sources.reddit_oauth_need_id` | `sources` | Önce Reddit Client ID gir. | Enter a Reddit Client ID first. |
| `sources.reddit_oauth_secret_title` | `sources` | Client Secret (isteğe bağlı — yalnızca script/web için) | Client Secret (optional — script/web apps only) |
| `sources.reddit_oauth_title` | `sources` | Onaylı Reddit API istemcisi (OAuth2 · isteğe bağlı) | Approved Reddit API client (OAuth2 · optional) |
| `sources.search_placeholder` | `sources` | 206+ kaynak içinde ara… | Search across 206+ sources… |
| `sources.wh_auto_res_desc` | `sources` | Wallhaven aramalarında minimum boyutu otomatik ekran çözünürlüğünüze ayarlar. | Automatically sets Wallhaven minimum resolution to match your display. |
| `sources.wh_auto_res_title` | `sources` | Ekran çözünürlüğüne göre süz (WSelector) | Filter by screen resolution (WSelector) |
| `sources.wh_cat_anime` | `sources` | Anime | Anime |
| `sources.wh_cat_general` | `sources` | Genel | General |
| `sources.wh_cat_people` | `sources` | İnsan | People |
| `sources.wh_desc` | `sources` | Kategori, sıralama ve isteğe bağlı GNOME Anahtarlık API anahtarı. | Categories, sorting, and optional GNOME Keyring API key. |
| `sources.wh_key_saved` | `sources` | Wallhaven API anahtarı anahtarlığa kaydedildi. | Wallhaven API key saved to keyring. |
| `sources.wh_key_title` | `sources` | Wallhaven API Anahtarı | Wallhaven API Key |
| `sources.wh_key_unavailable` | `sources` | Anahtarlık kullanılamıyor. | System keyring is unavailable. |
| `sources.wh_sort_favorites` | `sources` | En çok favorilenen | Most favorited |
| `sources.wh_sort_hot` | `sources` | Popüler (Hot) | Hot |
| `sources.wh_sort_latest` | `sources` | En yeni | Latest |
| `sources.wh_sort_random` | `sources` | Rastgele | Random |
| `sources.wh_sort_title` | `sources` | Wallhaven sıralaması | Wallhaven Sorting |
| `sources.wh_sort_views` | `sources` | En çok görüntülenen | Most viewed |
| `sources.wh_top_range_title` | `sources` | Wallhaven Toplist aralığı | Wallhaven Toplist range |
| `status.active_shell` | `status` | Etkin · GNOME vurgusu ve Duvar Shell teması | Active · GNOME accent and Duvar Shell theme |
| `status.active_shell_adw` | `status` | Etkin · Shell ve Libadwaita | Active · Shell and Libadwaita |
| `status.active_shell_adw_gtk` | `status` | Etkin · Shell, Libadwaita ve GTK | Active · Shell, Libadwaita and GTK |
| `status.active_shell_gtk` | `status` | Etkin · Shell ve deneysel GTK teması | Active · Shell and GTK theme |
| `status.adw_preserved` | `status` | Shell etkin · Mevcut GTK CSS korunuyor; Libadwaita uygulanmadı. | Shell active · Existing GTK CSS preserved; Libadwaita skipped. |
| `status.analyze_failed` | `status` | Görsel analiz edilemedi; önceki palet korundu. | Could not analyze image; previous palette kept. |
| `status.apply_failed` | `status` | Tema uygulanamadı; GNOME günlüğünü kontrol et. | Could not apply theme; check the GNOME log. |
| `status.enabling_user_theme` | `status` | User Themes etkinleştiriliyor… | Enabling User Themes… |
| `status.external_change` | `status` | Tema dışarıdan değiştirildi; Duvar kontrolü bıraktı. | Theme changed externally; Duvar stepped back. |
| `status.high_contrast` | `status` | Yüksek kontrast açık; Duvar renkleri uygulanmadı. | High Contrast is enabled; Duvar colors are paused. |
| `status.no_local` | `status` | Yerel görsel seçilmedi; önceki palet korundu. | No local wallpaper selected; previous palette kept. |
| `status.off` | `status` | Kapalı | Off |
| `status.prepare_first` | `status` | Önce bir palet hazırla ve kaydet. | Generate and save a palette first. |
| `status.readonly` | `status` | Tema ayarları yazmaya kapalı. | Theme settings are read-only. |
| `status.repair_stopped` | `status` | Tema dosyaları art arda silindi; otomatik onarım durduruldu. | Theme files deleted repeatedly; auto-repair paused. |
| `status.rewaita` | `status` | Palet kaydedildi; Rewaita teması seçili olduğu için uygulanmadı. | Palette saved; paused while Rewaita theme is active. |
| `tabs.colors` | `tabs` | Renkler | Colors |
| `tabs.downloads` | `tabs` | İndirilenler | Downloads |
| `tabs.explore` | `tabs` | Keşfet | Explore |
| `tabs.filters` | `tabs` | Filtreler | Filters |
| `tabs.settings` | `tabs` | Ayarlar | Settings |
| `topics.all_groups` | `topics` | Tüm gruplar | All groups |
| `topics.bulk_select` | `topics` | Toplu seçim | Bulk Select |
| `topics.clear_group` | `topics` | Gruptakileri kaldır | Clear Group |
| `topics.gen_group_0` | `topics` | Doğa | Nature |
| `topics.gen_group_1` | `topics` | Yeryüzü | Landforms |
| `topics.gen_group_2` | `topics` | Mevsimler ve gökyüzü | Seasons and Sky |
| `topics.gen_group_3` | `topics` | Uzay | Space |
| `topics.gen_group_4` | `topics` | Canlılar | Wildlife and Flora |
| `topics.gen_group_5` | `topics` | Şehir ve mimari | City and Architecture |
| `topics.gen_group_6` | `topics` | Ulaşım ve teknoloji | Transport and Tech |
| `topics.gen_group_7` | `topics` | Soyut ve tasarım | Abstract and Design |
| `topics.gen_group_8` | `topics` | Sanat | Art |
| `topics.gen_group_9` | `topics` | Kültür ve yaşam | Culture and Life |
| `topics.general_tab` | `topics` | Genel · 100 | General · 100 |
| `topics.invert_group` | `topics` | Seçimi tersine çevir | Invert Selection |
| `topics.only_selected` | `topics` | Yalnızca seçili | Selected only |
| `topics.select_group` | `topics` | Gruptakileri seç | Select Group |
| `topics.sens_group_0` | `topics` | Portre ve kompozisyon | Portrait and Composition |
| `topics.sens_group_1` | `topics` | İç giyim | Lingerie |
| `topics.sens_group_2` | `topics` | Kıyafet | Apparel |
| `topics.sens_group_3` | `topics` | Renk ve malzeme | Color and Material |
| `topics.sens_group_4` | `topics` | Poz | Pose |
| `topics.sens_group_5` | `topics` | Kadraj | Framing |
| `topics.sens_group_6` | `topics` | Mekân | Setting |
| `topics.sens_group_7` | `topics` | Işık | Lighting |
| `topics.sens_group_8` | `topics` | Sanat biçimi | Art Style |
| `topics.sens_group_9` | `topics` | Saç | Hair |
| `topics.sensitive_tab` | `topics` | NSFW · 100 | NSFW · 100 |
