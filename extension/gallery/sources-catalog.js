// Complete 87-source capability registry (17 core + 20 curated GitHub desktop repos +
// 30 live-updating SFW/desktop feeds + 20 live-updating NSFW-capable feeds).
// All adapters use official/public keyless endpoints and enforce fail-closed safety.

function gh(key, id, label, repo, branch, defaultOn = false) {
    return {
        id, label, key, group: 'github',
        adapter: 'github_repo',
        params: {repo, branch},
        curatedStatic: true,
        defaultEnabled: defaultOn,
        realPhoto: true, nsfwCapable: false, search: true, dates: false,
        dimensions: false, tags: true, ratings: false, license: false,
        anonymous: true, unknownPermission: false,
    };
}

function livePhoto(key, id, label, adapter, params, extra = {}) {
    return {
        id, label, key, group: 'photo',
        adapter, params,
        curatedStatic: false,
        defaultEnabled: false,
        realPhoto: true, nsfwCapable: false, search: true, dates: true,
        dimensions: true, tags: true, ratings: false, license: true,
        anonymous: true, unknownPermission: false,
        ...extra,
    };
}

function liveCommunity(key, id, label, adapter, params, extra = {}) {
    return {
        id, label, key, group: 'community',
        adapter, params,
        curatedStatic: false,
        defaultEnabled: false,
        realPhoto: true, nsfwCapable: false, search: true, dates: true,
        dimensions: true, tags: true, ratings: false, license: false,
        anonymous: true, unknownPermission: false,
        ...extra,
    };
}

function liveNsfw(key, id, label, adapter, params, extra = {}) {
    return {
        id, label, key, group: 'adult_art',
        adapter, params,
        curatedStatic: false,
        defaultEnabled: false,
        realPhoto: false, nsfwCapable: true, search: true, dates: true,
        dimensions: true, tags: true, ratings: true, license: false,
        anonymous: true, unknownPermission: false,
        ...extra,
    };
}

export const SOURCES = Object.freeze([
    // =========================================================================
    // 1. GENERAL PHOTOGRAPHY, 4K DESKTOP & SPACE (Live Updating)
    // =========================================================================
    {id: 'Wallhaven', label: 'Wallhaven', key: 'wallhaven', group: 'photo', adapter: 'wallhaven', defaultEnabled: true, curatedStatic: false, realPhoto: true, nsfwCapable: true, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'Openverse', label: 'Openverse', key: 'openverse', group: 'photo', adapter: 'openverse', defaultEnabled: true, curatedStatic: false, realPhoto: true, nsfwCapable: true, search: true, dates: false, dimensions: true, tags: true, ratings: true, license: true, anonymous: true, unknownPermission: false},
    {id: 'Picsum', label: 'Lorem Picsum', key: 'picsum', group: 'photo', adapter: 'picsum', defaultEnabled: true, curatedStatic: false, realPhoto: true, nsfwCapable: false, search: false, dates: false, dimensions: true, tags: false, ratings: false, license: true, anonymous: true, unknownPermission: false},
    livePhoto('win_spotlight', 'WinSpotlight', 'Windows Spotlight 4K', 'win_spotlight', {country: 'US', locale: 'en-US'}, {defaultEnabled: true, search: false, tags: false}),
    livePhoto('peapix_spotlight', 'PeapixSpotlight', 'Peapix Spotlight', 'peapix', {feed: 'spotlight'}, {search: false, tags: false, dimensions: false}),
    livePhoto('peapix_bing', 'PeapixBing', 'Peapix Bing', 'peapix', {feed: 'bing', country: 'us'}, {search: false, tags: false, dimensions: false}),
    {id: 'Bing', label: 'Bing', key: 'bing', group: 'photo', adapter: 'bing', params: {mkt: 'en-US'}, defaultEnabled: false, curatedStatic: false, realPhoto: true, nsfwCapable: false, search: false, dates: true, dimensions: true, tags: false, ratings: false, license: true, anonymous: true, unknownPermission: false},
    livePhoto('bing_jp', 'BingJP', 'Bing Daily (Japan UHD)', 'bing', {mkt: 'ja-JP'}, {search: false, tags: false}),
    livePhoto('bing_de', 'BingDE', 'Bing Daily (Germany UHD)', 'bing', {mkt: 'de-DE'}, {search: false, tags: false}),
    {id: 'iNaturalist', label: 'iNaturalist', key: 'inaturalist', group: 'photo', adapter: 'inaturalist', defaultEnabled: false, curatedStatic: false, realPhoto: true, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: false},
    livePhoto('gbif_wildlife', 'GBIF', 'GBIF Wildlife', 'gbif', {}, {dimensions: false}),
    {id: 'NASA', label: 'NASA', key: 'nasa', group: 'photo', adapter: 'nasa', defaultEnabled: false, curatedStatic: false, realPhoto: true, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: false},
    livePhoto('esa_hubble', 'ESAHubble', 'ESA Hubble Space', 'space_rss', {url: 'https://esahubble.org/images/feed/', cdnHost: 'cdn.esahubble.org', base: 'https://esahubble.org/images/'}, {dimensions: false}),
    livePhoto('esa_webb', 'ESAWebb', 'ESA James Webb', 'space_rss', {url: 'https://esawebb.org/images/feed/', cdnHost: 'cdn.esawebb.org', base: 'https://esawebb.org/images/'}, {dimensions: false}),
    livePhoto('eso_space', 'ESOSpace', 'ESO Astronomy', 'space_rss', {url: 'https://www.eso.org/public/images/feed/', cdnHost: 'cdn.eso.org', base: 'https://www.eso.org/public/images/'}, {dimensions: false}),
    livePhoto('polyhaven', 'Polyhaven', 'Polyhaven 4K Skies & HDRI', 'polyhaven', {}, {dates: false}),
    livePhoto('flickr_landscapes', 'FlickrPublic', 'Flickr Public Landscapes', 'flickr_public', {defaultTags: 'landscape,wallpaper'}, {dimensions: false}),
    livePhoto('wiki_featured', 'WikiFeatured', 'Wikimedia Featured Pictures', 'wikimedia_cat', {category: 'Category:Featured_pictures_on_Wikimedia_Commons'}, {search: false}),
    livePhoto('wiki_landscapes', 'WikiLandscapes', 'Wikimedia Landscapes', 'wikimedia_cat', {category: 'Category:Featured_pictures_of_landscapes'}, {search: false}),
    livePhoto('wiki_astro', 'WikiAstro', 'Wikimedia Astrophotography', 'wikimedia_cat', {category: 'Category:Featured_pictures_of_astronomy'}, {search: false}),
    livePhoto('wiki_arch', 'WikiArch', 'Wikimedia Architecture', 'wikimedia_cat', {category: 'Category:Featured_pictures_of_architecture'}, {search: false}),
    {id: 'Commons', label: 'Wikimedia Commons', key: 'commons', group: 'photo', adapter: 'commons', defaultEnabled: false, curatedStatic: false, realPhoto: true, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: true},

    // =========================================================================
    // 2. LIVE COMMUNITIES, DIGITAL ART & CURATED SFW FEEDS (Live Updating)
    // =========================================================================
    liveCommunity('artstation_trending', 'ArtStationTrending', 'ArtStation Trending', 'artstation', {sort: 'trending'}, {realPhoto: false, dimensions: false, search: false}),
    liveCommunity('artstation_latest', 'ArtStationLatest', 'ArtStation Latest', 'artstation', {sort: 'latest'}, {realPhoto: false, dimensions: false, search: false}),
    liveCommunity('da_wallpapers', 'DeviantArtWalls', 'DeviantArt Wallpapers', 'deviantart_rss', {defaultQuery: 'wallpaper'}),
    liveCommunity('da_digital', 'DeviantArtDigital', 'DeviantArt Digital Art', 'deviantart_rss', {defaultQuery: 'digital art landscape'}, {realPhoto: false}),
    liveCommunity('da_scifi', 'DeviantArtSciFi', 'DeviantArt Sci-Fi', 'deviantart_rss', {defaultQuery: 'scifi cyberpunk wallpaper'}, {realPhoto: false}),
    liveCommunity('da_photo', 'DeviantArtPhoto', 'DeviantArt Photography', 'deviantart_rss', {defaultQuery: 'nature photography landscape'}),
    liveCommunity('lemmy_wallpapers', 'LemmyWallpapers', 'Lemmy !wallpapers', 'lemmy', {host: 'lemmy.world', community: 'wallpapers'}, {dimensions: false}),
    liveCommunity('lemmy_earthporn', 'LemmyEarthPorn', 'Lemmy !earthporn', 'lemmy', {host: 'lemmy.world', community: 'earthporn'}, {dimensions: false}),
    liveCommunity('lemmy_photo', 'LemmyPhoto', 'Lemmy !photography', 'lemmy', {host: 'lemmy.world', community: 'photography'}, {dimensions: false}),
    liveCommunity('lemmy_arch', 'LemmyArch', 'Lemmy !architecture', 'lemmy', {host: 'lemmy.world', community: 'architecture'}, {dimensions: false}),
    liveCommunity('lemmyml_walls', 'LemmyMLWalls', 'Lemmy.ml !wallpapers', 'lemmy', {host: 'lemmy.ml', community: 'wallpapers'}, {dimensions: false}),
    liveCommunity('masto_wallpapers', 'MastodonWalls', 'Mastodon #wallpaper', 'mastodon', {host: 'mastodon.social', tag: 'wallpaper'}),
    liveCommunity('masto_landscape', 'MastodonLandscape', 'Mastodon #landscape', 'mastodon', {host: 'mastodon.social', tag: 'landscape'}),
    liveCommunity('fosstodon_photo', 'FosstodonPhoto', 'Fosstodon #photography', 'mastodon', {host: 'fosstodon.org', tag: 'photography'}),
    liveCommunity('eshuushuu', 'EShuushuu', 'E-Shuushuu (SFW)', 'eshuushuu', {}, {realPhoto: false, ratings: true}),
    {id: 'Konachan', label: 'Konachan (SFW)', key: 'konachan', group: 'community', adapter: 'konachan', defaultEnabled: false, curatedStatic: false, realPhoto: false, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'Safebooru', label: 'Safebooru (SFW)', key: 'safebooru', group: 'community', adapter: 'safebooru', defaultEnabled: false, curatedStatic: false, realPhoto: false, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},

    // =========================================================================
    // 3. CURATED GITHUB DESKTOP WALLPAPER REPOSITORIES (20 Static Collections)
    // =========================================================================
    gh('gh_walls', 'GH:Walls', 'GitHub · dharmx/walls (1.5K)', 'dharmx/walls', 'main'),
    gh('gh_lwalpapers', 'GH:Lwalpapers', 'GitHub · lwalpapers (1.3K)', 'whoisYoges/lwalpapers', 'PicturesOnly'),
    gh('gh_bittersweet', 'GH:BitterSweet', 'GitHub · BitterSweet Walls (950+)', 'BitterSweetCandyShop/wallpapers', 'main'),
    gh('gh_gruvbox', 'GH:Gruvbox', 'GitHub · Gruvbox Wallpapers (500)', 'AngelJumbo/gruvbox-wallpapers', 'main'),
    gh('gh_nordic', 'GH:Nordic', 'GitHub · Nordic Wallpapers (485)', 'linuxdotexe/nordic-wallpapers', 'master'),
    gh('gh_frenzy', 'GH:FrenzyExists', 'GitHub · FrenzyExists Walls (420)', 'FrenzyExists/wallpapers', 'main'),
    gh('gh_makccr', 'GH:Makccr', 'GitHub · Makccr Wallpapers (367)', 'makccr/wallpapers', 'master'),
    gh('gh_minimal', 'GH:Minimal', 'GitHub · Minimalistic Collection (361)', 'DenverCoder1/minimalistic-wallpaper-collection', 'main'),
    gh('gh_catppuccin_mocha', 'GH:CatppuccinMocha', 'GitHub · Catppuccin Mocha (320)', 'orangci/walls-catppuccin-mocha', 'master'),
    gh('gh_dynamic_linux', 'GH:LinuxDynamic', 'GitHub · Linux Dynamic Walls (317)', 'saint-13/Linux_Dynamic_Wallpapers', 'main'),
    gh('gh_aesthetic', 'GH:Aesthetic', 'GitHub · Aesthetic Wallpapers (300)', 'D3Ext/aesthetic-wallpapers', 'main'),
    gh('gh_ml4w', 'GH:ML4W', 'GitHub · ML4W Hyprland Walls (218)', 'mylinuxforwork/wallpaper', 'main'),
    gh('gh_jakoolit', 'GH:JaKooLit', 'GitHub · JaKooLit Wallpaper Bank (191)', 'JaKooLit/Wallpaper-Bank', 'main'),
    gh('gh_archcraft', 'GH:Archcraft', 'GitHub · Archcraft Walls (117)', 'archcraft-os/archcraft-wallpapers', 'main'),
    gh('gh_nord_ctt', 'GH:NordCTT', 'GitHub · Nord Backgrounds (106)', 'ChrisTitusTech/nord-background', 'main'),
    gh('gh_kde_plasma', 'GH:KDEPlasma', 'GitHub · KDE Plasma Wallpapers (93)', 'KDE/plasma-workspace-wallpapers', 'master'),
    gh('gh_catppuccin', 'GH:Catppuccin', 'GitHub · Catppuccin Wallpapers (92)', 'zhichaoh/catppuccin-wallpapers', 'main'),
    gh('gh_rosepine', 'GH:RosePine', 'GitHub · Rosé Pine Wallpapers (82)', 'rose-pine/wallpapers', 'main'),
    gh('gh_dracula', 'GH:Dracula', 'GitHub · Dracula Wallpapers (72)', 'dracula/wallpaper', 'master'),
    gh('gh_everforest', 'GH:Everforest', 'GitHub · Everforest Walls (57)', 'Apeiros-46B/everforest-walls', 'main'),

    // =========================================================================
    // 4. NSFW-CAPABLE LIVE SOURCES (24 Total: 4 Core + 20 New · All Opt-In)
    // =========================================================================
    {id: 'Civitai', label: 'Civitai', key: 'civitai', group: 'adult_art', adapter: 'civitai', defaultEnabled: false, curatedStatic: false, realPhoto: true, nsfwCapable: true, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'Yande.re', label: 'Yande.re', key: 'yandere', group: 'adult_art', adapter: 'booru', defaultEnabled: false, curatedStatic: false, realPhoto: false, nsfwCapable: true, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'AIBooru', label: 'AIBooru', key: 'aibooru', group: 'adult_art', adapter: 'booru', defaultEnabled: false, curatedStatic: false, realPhoto: true, nsfwCapable: true, search: true, dates: true, dimensions: true, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    {id: 'NekosAPI', label: 'NekosAPI', key: 'nekos', group: 'adult_art', adapter: 'nekos', defaultEnabled: false, curatedStatic: false, realPhoto: false, nsfwCapable: true, search: true, dates: false, dimensions: false, tags: true, ratings: true, license: false, anonymous: true, unknownPermission: false},
    liveNsfw('danbooru', 'Danbooru', 'Danbooru', 'danbooru', {host: 'danbooru.donmai.us'}),
    liveNsfw('e621', 'e621', 'e621', 'e621', {host: 'e621.net'}),
    liveNsfw('xbooru', 'XBooru', 'XBooru', 'gelbooru', {host: 'xbooru.com', imgBase: 'https://img.xbooru.com'}),
    liveNsfw('tbib', 'TBIB', 'TBIB (The Big ImageBoard)', 'gelbooru', {host: 'tbib.org', imgBase: 'https://tbib.org'}),
    liveNsfw('hypnohub', 'Hypnohub', 'Hypnohub', 'gelbooru', {host: 'hypnohub.net', imgBase: 'https://hypnohub.net'}),
    liveNsfw('furrybooru', 'FurryBooru', 'FurryBooru', 'gelbooru', {host: 'furry.booru.org', imgBase: 'https://furry.booru.org'}),
    liveNsfw('r34_paheal', 'Rule34Paheal', 'Rule34 Paheal', 'paheal', {}),
    liveNsfw('masto_nudeart', 'MastodonNudeArt', 'Mastodon #nudeart', 'mastodon', {host: 'mastodon.social', tag: 'nudeart', adult: true}, {realPhoto: true}),
    liveNsfw('masto_pinup', 'MastodonPinup', 'Mastodon #pinup', 'mastodon', {host: 'mastodon.social', tag: 'pinup', adult: true}, {realPhoto: true}),
    liveNsfw('derpibooru', 'Derpibooru', 'Derpibooru', 'philomena', {host: 'derpibooru.org', api: 'v1', filterId: 56027}),
    liveNsfw('ponybooru', 'Ponybooru', 'Ponybooru', 'philomena', {host: 'ponybooru.org', api: 'v1', filterId: 2}),
    liveNsfw('manebooru', 'Manebooru', 'Manebooru', 'philomena', {host: 'manebooru.art', api: 'v1', filterId: 2}),
    liveNsfw('twibooru', 'Twibooru', 'Twibooru', 'philomena', {host: 'twibooru.org', api: 'v3', filterId: 2}),
    liveNsfw('ponerpics', 'Ponerpics', 'Ponerpics', 'philomena', {host: 'ponerpics.org', api: 'v1', filterId: 2}),
    liveNsfw('tantabus', 'Tantabus', 'Tantabus AI', 'philomena', {host: 'tantabus.ai', api: 'v1', filterId: 2}),
    liveNsfw('nekos_moe', 'NekosMoe', 'Nekos.moe', 'nekos_moe', {}, {dimensions: false}),
    liveNsfw('misskey_nsfw', 'MisskeyNSFW', 'Misskey.io #nsfw', 'misskey', {host: 'misskey.io', tag: 'nsfw', adult: true}, {realPhoto: true}),
    liveNsfw('misskey_r18', 'MisskeyR18', 'Misskey.io #R18', 'misskey', {host: 'misskey.io', tag: 'R18', adult: true}),
    liveNsfw('pawoo_r18', 'PawooR18', 'Pawoo #R18', 'mastodon', {host: 'pawoo.net', tag: 'R18', adult: true}),
    liveNsfw('masto_boudoir', 'MastodonNSFW', 'Mastodon #nsfw & Boudoir', 'mastodon', {host: 'mastodon.social', tag: 'nsfw', adult: true}, {realPhoto: true}),

    // =========================================================================
    // 5. OPEN-ACCESS MUSEUMS & LOCAL COLLECTION
    // =========================================================================
    {id: 'V&A', label: 'Victoria and Albert Museum', key: 'vam', group: 'museum', adapter: 'vam', defaultEnabled: false, curatedStatic: false, realPhoto: false, nsfwCapable: false, search: true, dates: false, dimensions: false, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: true},
    {id: 'Cleveland', label: 'Cleveland Museum of Art', key: 'cleveland', group: 'museum', adapter: 'cleveland', defaultEnabled: false, curatedStatic: false, realPhoto: false, nsfwCapable: false, search: true, dates: false, dimensions: true, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: true},
    {id: 'The Met', label: 'The Met', key: 'met', group: 'museum', adapter: 'met', defaultEnabled: false, curatedStatic: false, realPhoto: false, nsfwCapable: false, search: true, dates: true, dimensions: false, tags: true, ratings: false, license: true, anonymous: true, unknownPermission: true},
    {id: 'Yerel', label: 'Yerel klasör', key: 'local', group: 'local', adapter: 'local', defaultEnabled: false, curatedStatic: false, realPhoto: true, nsfwCapable: false, search: true, dates: true, dimensions: true, tags: false, ratings: false, license: false, anonymous: true, unknownPermission: false},
]);

export const SOURCE_BY_ID = new Map(SOURCES.map(s => [s.id, s]));
export const SOURCE_BY_KEY = new Map(SOURCES.map(s => [s.key, s]));
