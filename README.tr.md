<div align="center">

<a href="https://github.com/mo4tal/duvar">
  <img src="docs/banner.svg" alt="Duvar — GNOME Shell 51 için OKLab Renk Motoru ve Saf GJS Duvar Kâğıdı Galerisi" width="100%" />
</a>

<br /><br />

[**English**](README.md) · **Türkçe**

<br />

[![CI](https://img.shields.io/github/actions/workflow/status/mo4tal/duvar/ci.yml?style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/mo4tal/duvar/actions/workflows/ci.yml)
[![Sürüm](https://img.shields.io/github/v/release/mo4tal/duvar?style=for-the-badge&color=3584e4&label=S%C3%BCr%C3%BCm)](https://github.com/mo4tal/duvar/releases)
[![GNOME Shell 51](https://img.shields.io/badge/GNOME%20Shell-51-4a86cf?style=for-the-badge&logo=gnome&logoColor=white)](https://extensions.gnome.org/)
[![Saf GJS + GTK 4](https://img.shields.io/badge/Saf%20GJS%20%2B%20GTK%204-S%C4%B1f%C4%B1r%20Binary-2ec27e?style=for-the-badge&logo=javascript&logoColor=white)](extension/prefs.js)
[![10 Dil](https://img.shields.io/badge/Dil%20Deste%C4%9Fi-10%20Dil-a855f7?style=for-the-badge)](locales/README.md)
[![GPL-3.0-or-later](https://img.shields.io/badge/Lisans-GPL--3.0--or--later-f97316?style=for-the-badge)](LICENSE)

<br />

[Hızlı Kurulum](#-hızlı-kurulum) · [Önerilen Masaüstü Kurulumu](#-önerilen-gnome-masaüstü-paketi) · [Özellikler](#-öne-çıkan-özellikler) · [Kaynaklar](#-199-resmi-kaynak-ve-özel-reddit) · [Diller](#-10-yerleşik-dil) · [Kaynaktan Paketleme](#-kaynaktan-paketleme)

</div>

<br />

> **Duvar**, GNOME’un kendi uzantı ayarları penceresi içine doğrudan hızlı bir **saf GJS (GTK 4 + Libadwaita + Soup 3)** çok kaynaklı duvar kâğıdı galerisi ve **OKLab dinamik renk motoru** getirir. **Sıfır derlenmiş ikili dosya**, **arka plan servisi yok**, **panel simgesi yok** ve hangi duvar kâğıdını seçersen seç üst paneli okunaklı tutan **yüzen cam kapsüller** var. Tek paketle **extensions.gnome.org** uyumlu.

<br />

<div align="center">
  <img src="docs/screenshots/tr/explore.png" alt="Duvar Keşfet Galerisi (Türkçe Arayüz)" width="920" />
</div>

<br />

---

## ✨ Öne Çıkan Özellikler

### 🎨 OKLab Renk Motoru ve Yüzen Cam Üst Panel Kapsülleri

Açık temada kapkara bir duvar kâğıdı ya da koyu temada bembeyaz bir duvar kâğıdı seçtiğinde üst panel yazılarının kaybolması sorununu kökten çözer.

<div align="center">
  <img src="docs/screenshots/tr/colors.png" alt="Duvar Renkler Sekmesi — Canlı Açık ve Koyu Kapsül Önizlemesi" width="900" />
</div>

- **OKLab baskın renk kümeleme ve 16 dilimli üst şerit analizi:** Açık ve koyu duvar kâğıtlarını ayrı bir süreçte (`palette-worker.js`) algısal karekök parlaklık histogramları, gamut-korumalı renk açısı dönüşümü ve minimal AMOLED neon vurgu algılamasıyla inceler.
- **Yüzen cam kapsüller:** Hem açık hem koyu temada üst panel öğelerini ortam tonlu, zarif cam kapsüller içine alır. **Yüzen kapsül**, **Akıllı kapsül**, **Üst perde** ve **Sade mürekkep** stilleri ile **Hafif / Dengeli / Belirgin** yoğunluk canlı önizlemeyle anında değişir.
- **User Themes olmadan da çalışır:** GNOME Shell stilini `St.Theme.load_stylesheet` üzerinden doğrudan uygular; User Themes veya Blur my Shell açıksa onlarla kusursuz uyumlu çalışır.
- **10 renk karakteri & katmanlı uyum:** GNOME Shell, GTK 3/4, isteğe bağlı Libadwaita (`@media (prefers-color-scheme: dark)`), **yerel Antigravity App canlı tema desteği** ve isteğe bağlı Ghostty terminal temaları (`integrations/`).
- **Sıfır titreşimli ve akıcı koyu/açık tema geçişi:** `color-scheme` değiştiğinde `gtk-theme` anahtarını `0 ms`’de senkron eşitler (Antigravity/Electron, Qt ve GTK uygulamalarında titremeyi ortadan kaldırır), Direct Shell sayfalarını önceden hazırlar, mod geçişinde sıfır disk I/O hızlı yolları ile `PRIORITY_HIGH_IDLE` zamanlaması kullanır ve vanilla Libadwaita `AdwSpinRow`/`AdwEntryRow` satırlarını gereksiz gri arka plan kutusu olmadan temiz tutar.
- **Antigravity App için yerel OKLCH renk motoru:** **Renkler → Antigravity App’i renklendir** (`palette-antigravity`) anahtarı açıldığında `~/.gemini/config/config.json` içindeki `customThemeSeedsLight` ve `customThemeSeedsDark` tohumlarını arka plan servisi olmadan canlı eşitler. Antigravity’nin Onyx türetilmiş katmanlarını (`--sidebar`, `--card`, `--secondary`, `--muted-foreground`) simüle eden kapalı döngü WCAG AA/AAA kontrast çözücüsüyle **10 Duvar karakterinin tamamını** (normal ve yüksek kontrastta 7.220 palet) doğrular; `0600` izinli atomik yazımla diğer ayarları korur ve kapatıldığında eski tema tohumlarını geri yükler.

<br />

### 🔍 Loupe Tarzı Pro Önizleme (Lightbox)

<div align="center">
  <img src="docs/screenshots/tr/lightbox.png" alt="Duvar Pro Lightbox Önizleme" width="900" />
</div>

- **Anlık kademeli açılış:** Önbellekteki küçük resim sıfır gecikmeyle ekrana gelir, özgün piksel çözünürlüğü arka planda pürüzsüzce yerine oturur.
- **Doğal inceleme deneyimi:** Fare tekerleğiyle doğrudan imlece yakınlaştırma, sol tıkla sürükle-kaydır, dokunmatik kıstırma, `%100` / ekrana sığdır, sağ tık menüsü, `←` / `→` gezinme ve açılır bilgi/etiket çekmecesi (`I`).
- **Bağımsız açık/koyu hedefleme:** Tek tıkla yalnızca açık veya yalnızca koyu tema duvar kâğıdı olarak uygula; **Ayarlar → Son uygulamayı geri al** ile önceki çifti anında geri getir.

<br />

### ⚡ Hız, Gizlilik ve Adwaita Minimalizmi

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>🚀 Asenkron Saf GJS + Soup 3 Motoru</h4>
      Ayrılmış 8 ağ / 3 decode LIFO küçük resim boru hattı, istek tekilleştirme, ölçekli asenkron disk önbelleği (uzak ve yerel + Freedesktop yeniden kullanımı), 400 öğelik RAM LRU, 5 dakikalık RAM + 2 saatlik gizlilik korumalı disk arama önbelleği ve kaydırma sıçramasız artımlı liste.
    </td>
    <td width="50%" valign="top">
      <h4>🔒 Kapalı Başlayan Güvenlik & Temiz Disk</h4>
      İlk kurulum yalnızca <b>SFW</b> ile başlar. Hassas izinler ayrı anahtarlardadır. Üstveriler yalnızca <code>~/.local/share/duvar/metadata/</code> içinde tutulur; resim klasörüne JSON saçılmaz. Wallhaven anahtarı yalnızca sistem anahtarlığında saklanır.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🧭 200 Konu, 5 GB Keşif Hafızası &amp; Ekran-Uyumlu Sıralama</h4>
      Ultra-kompakt (~34 bayt/görsel, 5 GB’a kadar ayarlanabilir) Keşif Hafızası daha önce görülmüş görselleri ve yerel ilgi profilini takip ederek ekran oranına uyan taze 4K masaüstü duvar kâğıtlarını öne çıkarır; tek tıkla <b>Görülmüşleri gizle</b> ve çapraz kaynak kopya temizliği sunar.
    </td>
    <td width="50%" valign="top">
      <h4>🛡️ Tek Evrensel EGO Paketi</h4>
      Yaklaşık 160 KB’lık sıfır ikili dosyalı tek <code>duvar@mo4tal.github.io.shell-extension.zip</code> paketi <code>x86_64</code>, <code>aarch64</code> ve tüm GNOME 51 dağıtımlarında doğrudan çalışır.
    </td>
  </tr>
</table>

<details>
<summary><b>Yenilenen Ayarlar ve Duvar Hakkında penceresini görüntüle</b></summary>
<br />
<div align="center">
  <img src="docs/screenshots/tr/about.png" alt="Duvar Hakkında Penceresi ve Adwaita Simgesi" width="780" />
</div>
</details>

<br />

---

## 🚀 Hızlı Kurulum

### Seçenek 1 — Tek Birleşik ZIP *(Tüm 5 Sekme · Sıfır Binary · EGO Uyumlu)*

[**GitHub Releases**](https://github.com/mo4tal/duvar/releases/latest) sayfasından `duvar@mo4tal.github.io.shell-extension.zip` (~160 KB) dosyasını indir ve kur:

```sh
curl -fsSL https://github.com/mo4tal/duvar/releases/latest/download/duvar@mo4tal.github.io.shell-extension.zip -o duvar@mo4tal.github.io.shell-extension.zip
gnome-extensions install --force duvar@mo4tal.github.io.shell-extension.zip
```

Ardından **GNOME Uzantılar → Duvar** uzantısını etkinleştir ve dişli simgesine tıkla.

### Seçenek 2 — Kaynaktan Tek Komutla Paketle

```sh
git clone https://github.com/mo4tal/duvar.git
cd duvar
bash distribution/pack-store.sh
gnome-extensions install --force dist/duvar@mo4tal.github.io.shell-extension.zip
```

<br />

---

## 🧩 Önerilen GNOME Masaüstü Paketi

Duvar’ın cam kapsülleri ve uyarlanabilir renk motoruyla en iyi uyumu veren 5 uzantıyı **tek komutla**, **sudo gerektirmeden** ve **otomatik yedekli/geri alınabilir** biçimde kurup dinamik olarak yapılandırabilirsin:

1. **Duvar** (`duvar@mo4tal.github.io`) — OKLab renk motoru + dengeli yüzen cam kapsüller + GTK/Adwaita uyumu
2. **Blur my Shell** (`blur-my-shell@aunetx`) — dinamik Dual-Kawase bulanıklık, gradyan üst panel, yuvarlatılmış bulanık açılır menüler ve pencereler
3. **User Themes** (`user-theme@gnome-shell-extensions.gcampax.github.com`) — Shell tema katmanı
4. **User Avatar In Quick Settings** (`quick-settings-avatar@d-go`) — Hızlı Ayarlar’da çerçevesiz kullanıcı profil başlığı
5. **Rounded Window Corners Native** (`rounded-window-corners@ztrahmet.github.io`) — Libadwaita ve `gtk.css` ile dinamik uyumlu yuvarlatılmış pencere köşeleri

```sh
# Önce hiçbir şeyi değiştirmeden nelerin yapılacağını gör:
curl -fsSL https://raw.githubusercontent.com/mo4tal/duvar/main/scripts/setup-recommended-desktop.sh | bash -s -- --dry-run

# Kurulumu ve dinamik ön ayarları uygula (mevcut dconf ayarların otomatik yedeklenir):
curl -fsSL https://raw.githubusercontent.com/mo4tal/duvar/main/scripts/setup-recommended-desktop.sh | bash
```

> **Güvenlik garantisi:** `sudo` istemez, hiçbir kişisel veri/token/kullanıcı adı içermez, mevcut diğer uzantılarına dokunmaz ve `--rollback <yedek-klasörü>` ile tek komutta geri alınır. İncele: [scripts/setup-recommended-desktop.sh](scripts/setup-recommended-desktop.sh).

<br />

---

## 🌐 199+ Resmi Kaynak ve Özel Reddit

Duvar yalnızca belgelenmiş açık API’lere ve seçkin masaüstü depolarına bağlanır; 12 paralel dalgalı arama kuyruğu, alan adı bazlı hız sınırlayıcı, MD5 ayna tekilleştirmesi, silinmiş Imgur görseli engellemesi ve donmayan kademeli önizleme yükleyicisiyle 199+ kaynak arasında akıcı biçimde ölçeklenir:

- **Canlı Fotoğraf, 4K Masaüstü, Uzay & Bluesky (26 kaynak):** Wallhaven, Openverse, Lorem Picsum, Windows Spotlight 4K, Peapix Spotlight & Bing, Bing Daily (US / Japonya / Almanya UHD), iNaturalist, GBIF Wildlife, NASA Images, ESA Hubble, ESA James Webb, ESO Astronomy, Polyhaven 4K Gökyüzü & HDRI, Flickr Landscapes, Wikimedia Featured / Landscapes / Astrophotography / Architecture, Wikimedia Commons, Bluesky Photography / Nature / Landscape / Astrophotography
- **Canlı Topluluk & Dijital Sanat (22 kaynak):** ArtStation Trending & Latest, DeviantArt (Duvar Kâğıtları / Dijital Sanat / Bilimkurgu / Fotoğraf), Bluesky Art: What's Hot, Lemmy (`!wallpapers`, `!earthporn`, `!photography`, `!architecture`, `!digitalart`, `!astrophotography`, `lemmy.ml !wallpapers`), Mastodon (`#wallpaper`, `#landscape`), Fosstodon (`#photography`), E-Shuushuu (SFW), Nekos.best (SFW), e926 (SFW), Konachan (SFW), Safebooru (SFW)
- **Seçkin GitHub Masaüstü Depoları (20 sabit koleksiyon · 7 günlük ağaç önbelleği):** `dharmx/walls`, `whoisYoges/lwalpapers`, `BitterSweetCandyShop/wallpapers`, `Gruvbox`, `Nordic`, `FrenzyExists`, `Makccr`, `Minimalistic`, `Catppuccin Mocha`, `Linux Dynamic`, `Aesthetic`, `ML4W Hyprland`, `JaKooLit`, `Archcraft`, `Nord CTT`, `KDE Plasma`, `Catppuccin`, `Rosé Pine`, `Dracula`, `Everforest`
- **Reddit Toplulukları (50 SFW + 50 NSFW + Sınırsız Özel `r/...`):** 50 canlı doğrulanmış masaüstü SFW subreddit (`r/wallpaper`, `r/EarthPorn`, `r/WidescreenWallpaper`, `r/MinimalWallpaper`, `r/SpacePorn`, `r/CityPorn`, `r/AnimeWallpapersSFW`, `r/ImaginaryLandscapes`, …) + 50 canlı doğrulanmış açık onaylı NSFW subreddit + kullanıcının kendi ekleyebildiği özel `r/subreddit` kaynakları. **Hesap açmadan** Arctic Shift genel arşiviyle otomatik çalışır (Reddit’in Sorumlu Geliştirici Politikası nedeniyle bireysel yeni uygulama oluşturma kapalıdır; yalnızca önceden onaylı/kayıtlı Data API istemcisi olanlar için GNOME Keyring korumalı isteğe bağlı `oauth.reddit.com` desteği bulunur).
- **NSFW-Destekli Canlı Booru, Fediverse & Bluesky *(26 kaynak · varsayılan kapalı, fail-closed & etiket korumalı)*:** Civitai, Yande.re, AIBooru, NekosAPI, Danbooru, e621, XBooru, TBIB, Hypnohub, Rule34 Paheal, Derpibooru, Ponybooru, Twibooru, Ponerpics, Tantabus AI, Nekos.moe, Bluesky (`NSFW Art`, `Best NSFW Art 18+`, `R18 Illustrations`), Misskey (`#nsfw`, `#R18`), Pawoo (`#R18`), Mastodon (`#nsfw`, `#hentai`, `#nudeart`, `#pinup`)
- **Açık Erişim Müzeler & Yerel (5 kaynak):** Cleveland Museum of Art (CC0), The Met (Public Domain), Victoria & Albert Museum (IIIF), SMK National Gallery of Denmark (CC0 IIIF), Yerel Klasör

Ayrıntılı kaynak sözleşmeleri: [**docs/SOURCES.md**](docs/SOURCES.md)

<br />

---

## 🌍 10 Yerleşik Dil

Duvar varsayılan olarak **Türkçe (`tr`)** açılır ve **Ayarlar → Görünüm ve gizlilik → Uygulama dili** üzerinden **10 dili** destekler:

`Türkçe (Varsayılan)` · `English` · `Español` · `Deutsch` · `Français` · `Português (Brasil)` · `Русский` · `日本語` · `简体中文` · `العربية`

Tüm metinler tek bir düzenli klasörde — [**`locales/`**](locales/README.md) — toplanmıştır; her metnin hangi ekranda, dosyada ve bileşende yer aldığı [**`locales/CONTEXT.md`**](locales/CONTEXT.md) içinde belgelenmiştir ve CI tarafından otomatik doğrulanır.

<br />

---

## 🛠️ Kaynaktan Paketleme

**Gereksinimler:** `gjs`, GTK 4, Libadwaita, `libsoup3`, `gdk-pixbuf2`, `glib-compile-schemas`, `gnome-extensions` (derleme gerekmez).

```sh
git clone https://github.com/mo4tal/duvar.git
cd duvar
bash distribution/pack-store.sh
gnome-extensions install --force dist/duvar@mo4tal.github.io.shell-extension.zip
```

---

## 📁 Dokümantasyon ve Mimari

| Belge | Amaç |
| :--- | :--- |
| [**AGENTS.md**](AGENTS.md) | Geliştiriciler ve yapay zekâ asistanları için tam mimari harita ve kurallar |
| [**locales/CONTEXT.md**](locales/CONTEXT.md) | Her metnin ekran, dosya ve bileşen bağlamını gösteren çeviri haritası |
| [**docs/DISTRIBUTION.md**](docs/DISTRIBUTION.md) | Ayrıntılı paketleme, doğrulama ve EGO mağaza rehberi (TR / EN) |
| [**docs/SOURCES.md**](docs/SOURCES.md) | 199+ kaynak API sözleşmesi ve güvenlik politikası |
| [**CHANGELOG.md**](CHANGELOG.md) | Sürüm geçmişi ve yenilikler |
| [**integrations/**](integrations/) | İsteğe bağlı Antigravity CLI tohum aracı (`antigravity-sync.js`) ve Ghostty terminal palet senkronizasyonu (`ghostty-sync.py` + systemd servisi) |

---

<div align="center">
<sub>
Duvar 0.14.0, tüm 5 sekmesi ve OKLab renk motoruyla %100 saf GJS (GTK 4 + Libadwaita + Soup 3) olarak paketlenir; derlenmiş ikili dosya içermez.<br />
<a href="https://github.com/Cookiiieee/WSelector">WSelector</a>’dan işlevsel olarak esinlenen, yapay zekâ destekli geliştirme (vibe coding) akışıyla tasarlanıp doğrulanmış bağımsız bir <a href="LICENSE">GPL-3.0-or-later</a> projesidir.
</sub>
</div>
