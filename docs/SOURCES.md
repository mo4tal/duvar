# Duvar — Kaynak Sözleşmeleri / Source Contracts

Duvar yalnızca resmi, belgelenmiş ve herkese açık API’lere bağlanır; belgesiz uç noktaları taklit etmez, erişim kontrollerini atlatmaz ve varsayılan olarak **yalnızca güvenli (SFW)** içerik gösterir.

## Desteklenen 199+ Canlı Doğrulanmış Kaynak

Duvar **99 web/masaüstü kaynağı + 100 canlı doğrulanmış Reddit topluluğu (50 SFW + 50 NSFW) + sınırsız kullanıcı tanımlı özel `r/subreddit` kaynağı** sunar (statik GitHub depoları tam 20 ile sınırlıdır). Tüm kaynak kayıtları açıklamalarıyla birlikte [sources-catalog.js](../extension/gallery/sources-catalog.js) içinde tanımlıdır.

### Çekirdek ve Öne Çıkan Kaynaklar

| Kaynak | Varsayılan | Arama | Etiket | Tarih | Piksel Boyutu | Derecelendirme | Not |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Wallhaven** | Açık | ✓ | ✓ | ✓ | ✓ | SFW / Şüpheli / Yetişkin | Genel/Anime/İnsan filtresi; aramada tam dizin alaka (`relevance`), yetişkin için ücretsiz anahtar |
| **Openverse** | Açık | ✓ | ✓ | — | ✓ | SFW / Yetişkin | Açık lisans (CC) fotoğraf ve illüstrasyon (`category=photograph,illustration`) |
| **Lorem Picsum** | Açık | — | — | — | ✓ | SFW | Anahtarsız küratörlü yüksek çözünürlüklü SFW fotoğraf koleksiyonu (5K’ya kadar) |
| **Windows Spotlight 4K** | Açık | — | — | ✓ | ✓ | SFW | Microsoft günlük 4K masaüstü fotoğraf akışı (`fd.api.iris.microsoft.com`) |
| **Peapix Spotlight & Bing** | İsteğe bağlı | — | — | ✓ | — | SFW | Günlük küratörlü 1080p/UHD Spotlight ve Bing arşivi |
| **Bing Daily (US / JP / DE)** | İsteğe bağlı | — | — | ✓ | ✓ | SFW | Bölgesel UHD günlük masaüstü seçkileri |
| **iNaturalist & GBIF** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW | CC lisanslı araştırma kalitesinde doğa ve vahşi yaşam fotoğrafları |
| **NASA / ESA Hubble / Webb / ESO** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW | Resmi uzay ajansı ve gözlemevi 4K+ astronomi arşivleri |
| **Polyhaven 4K HDRI & Flickr** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW | CC0 4K panoramik gökyüzü/manzara + Flickr kamusal besleme |
| **Wikimedia Seçkin (4 kategori + Arama)** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW / Etiketsiz | Featured, Landscapes, Astrophotography, Architecture + tam arama |
| **ArtStation Trending & Latest** | İsteğe bağlı | — | ✓ | ✓ | — | SFW | Sürekli güncellenen 4K dijital sanat ve konsept tasarımlar |
| **DeviantArt (4 canlı akış)** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW | Wallpapers, Digital Art, Sci-Fi, Photography canlı RSS beslemeleri |
| **Bluesky (5 SFW + 3 NSFW kürasyonlu akış)** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW / Yetişkin | Anahtarsız `public.api.bsky.app`: Photography, Nature, Landscape, Astrophotography, Art: What’s Hot + kapalı başlayan 3 NSFW sanat akışı |
| **Lemmy (7 canlı topluluk)** | İsteğe bağlı | ✓ | ✓ | ✓ | — | SFW | `lemmy.world` (`!wallpapers`, `!earthporn`, `!photography`, `!architecture`, `!digitalart`, `!astrophotography`) + `lemmy.ml !wallpapers` |
| **Mastodon & Fosstodon (3 canlı akış)** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW | `#wallpaper`, `#landscape`, `#photography` anlık medya akışları |
| **E-Shuushuu, Konachan, Safebooru, Nekos.best, e926** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW | Anahtarsız tamamen SFW HD illüstrasyon arşivleri |
| **20 Küratörlü GitHub Masaüstü Deposu** | İsteğe bağlı | ✓ | ✓ | — | — | SFW | `dharmx/walls`, `lwalpapers`, `Gruvbox`, `Nordic`, `Catppuccin`, `KDE Plasma`, `Dracula`, `Rosé Pine`, `Everforest` vb. (7 günlük ağaç önbelleği + raw CDN) |
| **Reddit — 50 SFW + 50 NSFW + Özel `r/...`** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | SFW / Yetişkin | Hesapsız varsayılan Arctic Shift genel arşivi (Reddit Sorumlu Geliştirici Politikası nedeniyle yeni bireysel OAuth oluşturma kapalıdır; yalnızca önceden onaylı/kayıtlı Data API istemcisi olanlar için GNOME Keyring korumalı isteğe bağlı `oauth.reddit.com`) |
| **26 NSFW-Destekli Canlı Booru, Fediverse & Bluesky** | Kapalı | ✓ | ✓ | ✓ | ✓ | SFW / Şüpheli / Yetişkin | Civitai, Yande.re, AIBooru, NekosAPI, Danbooru, e621, XBooru, TBIB, Hypnohub, Rule34 Paheal, Derpibooru, Ponybooru, Twibooru, Ponerpics, Tantabus AI, Nekos.moe, Bluesky (`NSFW Art` / `Best NSFW Art 18+` / `R18 Illustrations`), Misskey (`#nsfw`/`#R18`), Pawoo (`#R18`), Mastodon (`#nsfw`/`#hentai`/`#nudeart`/`#pinup`) |
| **Müzeler (Cleveland / The Met / V&A / SMK Denmark)** | İsteğe bağlı | ✓ | ✓ | ✓ | ✓ | Etiketsiz | Açık erişimli CC0 / kamu malı 5K müze arşivleri |
| **Yerel Klasör** | İsteğe bağlı | ✓ | — | ✓ | ✓ | Yerel dosya | Alt klasörlü asenkron özyinelemeli tarama + önbellek |

> **Neden Unsplash ve Pexels yok?** Her iki platformun mevcut API kullanım koşulları duvar kâğıdı uygulamalarına izin vermediği için bilerek dahil edilmedi.

## Güvenlik ve Gizlilik Kuralları

- **Kapalı başlayan güvenlik politikası (fail-closed):** İlk kurulumda yalnızca `SFW` açıktır. Şüpheli, yetişkin ve etiketsiz içerik izinleri ayrı anahtarlarla kullanıcı tarafından açılır ve açıkça kalıcı kılınmadıkça yalnızca oturum süresince geçerlidir.
- **Reşit olmayan / yasaklı içerik koruması:** Booru kaynaklarından gelen zararlı etiketli kayıtlar istemci tarafında sert kurallarla reddedilir; eksik veya kesilmiş etiket verisi doğrulanmış sayılmaz.
- **Yan dosya (sidecar) yok:** Atıf, lisans ve kaynak üstverileri yalnızca `~/.local/share/duvar/metadata/` içinde tutulur; kullanıcının resim klasörüne JSON yazılmaz.
- **Anahtar güvenliği:** Wallhaven API anahtarı yalnızca mevcut Secret Service anahtarlığında saklanır; ayar, kuyruk veya günlük dosyalarına asla yazılmaz.
- **İstek politikası:** Tüm uzak istekler HTTPS zorunluluğu, 429/5xx hız sınırı bekleme (cooldown) ve açık `Duvar/<sürüm> (+https://github.com/mo4tal/duvar)` User-Agent başlığı ile yapılır.
