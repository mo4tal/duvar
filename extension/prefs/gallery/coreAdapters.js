import {selectedTopicQueryTerms} from './catalog.js';
import {detectDisplayMetrics} from './discovery.js';
import {
    blankItem, buildBooruTags, isImageUrl, parseBooru, parseCivitai, parseDate,
    parseInaturalistItems, parseKonachan, parseOpenverse, parsePicsum, parseSafebooru,
    parseWallhaven, parseYyyymmdd, protectItem, queryUrl, stripHtml, validateHttpsUrl,
} from './coreParsers.js';
import {parseDimension, parseTerms, policyAccepts, Rating, wallhavenPurity} from './model.js';

export async function searchWallhaven(engine, config, page, apiKey, cancellable, srcMeta = null) {
    const hasKey = Boolean(apiKey && apiKey.trim().length > 0);
    const adultWantedWithoutKey = Boolean(config.policy.adult && !hasKey);
    const purity = wallhavenPurity(config.policy, hasKey);
    const cats = Array.isArray(srcMeta?.params?.whCategories) ? srcMeta.params.whCategories : config.categories;

    if (!cats.some(Boolean))
        return {items: [], rejected: 0, hasMore: false};

    if (purity === '000') {
        return {
            items: [],
            rejected: 0,
            hasMore: false,
            notice: adultWantedWithoutKey ? 'wallhaven_key_needed' : null,
        };
    }

    const qParts = [];
    const hasUserQuery = config.query.trim().length > 0;
    if (hasUserQuery) qParts.push(config.query.trim());

    const topicTerms = selectedTopicQueryTerms(config.policy, 3);
    const sentTopicsServerSide = topicTerms.length > 0;
    if (sentTopicsServerSide) {
        // Wallhaven supports space-separated OR/AND terms; quote multi-word terms cleanly
        qParts.push(topicTerms.map(t => (t.includes(' ') ? `"${t}"` : t)).join(' '));
    }

    const incTerms = parseTerms(config.policy.include_tags);
    const excTerms = parseTerms(config.policy.exclude_tags);
    let sentTagsServerSide = false;
    if (config.policy.include_enabled && incTerms.size > 0) {
        for (const term of incTerms)
            qParts.push(config.policy.all_included ? `+"${term}"` : `"${term}"`);
        sentTagsServerSide = true;
    }
    if (config.policy.exclude_enabled && excTerms.size > 0) {
        for (const term of excTerms) qParts.push(`-"${term}"`);
        sentTagsServerSide = true;
    }

    const hasSearchTerms = qParts.length > 0;
    const baseSort = config.sort === 'latest' ? 'date_added' : (config.sort || 'toplist');
    // When searching by query/topic on "Recommended", use Wallhaven's full-index
    // relevance ranking instead of toplist+1M (which discards >99% of matching wallpapers).
    const whSort = config.gallery_order === 'newest' ? 'date_added'
        : config.gallery_order === 'random' ? 'random'
            : (config.gallery_order === 'resolution' || config.gallery_order === 'wide') ? 'favorites'
                : hasSearchTerms ? 'relevance'
                    : (srcMeta?.params?.whSort || baseSort);

    const params = {
        purity,
        categories: cats.map(x => (x ? '1' : '0')).join(''),
        sorting: whSort,
        order: whSort === 'random' ? 'asc' : 'desc',
        page,
    };
    if (whSort === 'toplist')
        params.topRange = config.wallhaven_top_range || '1M';
    if (config.policy.minimum_width > 0 || config.policy.minimum_height > 0) {
        params.atleast = `${Math.max(1, config.policy.minimum_width)}x${Math.max(1, config.policy.minimum_height)}`;
    } else if (srcMeta?.params?.autoRes || config.wallhaven_auto_res) {
        const metrics = detectDisplayMetrics();
        const minW = Math.max(1280, Math.min(3840, Math.round(metrics.width || 1920)));
        const minH = Math.max(720, Math.min(2160, Math.round(metrics.height || 1080)));
        params.atleast = `${minW}x${minH}`;
    } else if (config.gallery_order === 'resolution') {
        params.atleast = '1920x1080';
    }
    if (config.policy.orientation === 'landscape') params.ratios = 'landscape';
    else if (config.policy.orientation === 'portrait') params.ratios = 'portrait';
    else if (config.policy.orientation === 'square') params.ratios = '1x1';
    else if (config.gallery_order === 'wide') params.ratios = 'landscape';
    if (hasSearchTerms) params.q = qParts.join(' ');
    if (hasKey) params.apikey = apiKey.trim();

    const data = await engine._wallhavenJson(queryUrl('https://wallhaven.cc/api/v1/search', params), cancellable);
    const entries = Array.isArray(data?.data) ? data.data : [];
    const providerLabel = srcMeta?.label || 'Wallhaven';
    const items = [];
    let rejected = 0;
    for (const entry of entries.slice(0, 24)) {
        if (cancellable?.is_cancelled()) break;
        let item;
        try { item = parseWallhaven(entry, providerLabel); } catch { continue; }
        const catIdx = entry.category === 'general' ? 0 : entry.category === 'anime' ? 1 : entry.category === 'people' ? 2 : -1;
        if (catIdx < 0 || !cats[catIdx]) continue;
        if (hasUserQuery) item._serverMatchedQuery = true;
        if (sentTopicsServerSide) item._serverMatchedTopics = true;
        if (sentTagsServerSide) item._serverMatchedTags = true;
        if (policyAccepts(config.policy, item)) items.push(item);
        else rejected++;
    }
    const lastPage = Number(data?.meta?.last_page);
    return {
        items,
        rejected,
        hasMore: Number.isFinite(lastPage) ? page < lastPage : entries.length === 24,
        notice: adultWantedWithoutKey ? 'wallhaven_key_needed' : null,
    };
}

export async function searchOpenverse(engine, config, page, cancellable) {
    if (!config.policy.safe && !config.policy.adult)
        return {items: [], rejected: 0, hasMore: false};

    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const onlySensitive = !config.policy.safe && (config.policy.adult || config.policy.sketchy);
    const userQuery = config.query.trim();
    const q = userQuery ||
        (topicTerms.length > 0 ? topicTerms.join(' ') : (onlySensitive ? 'portrait photography' : 'landscape nature'));

    const params = {
        q,
        category: 'photograph,illustration',
        mature: (config.policy.adult || config.policy.sketchy) ? 'true' : 'false',
        page_size: 20,
        page,
    };
    if (config.policy.orientation === 'landscape') params.aspect_ratio = 'wide';
    else if (config.policy.orientation === 'portrait') params.aspect_ratio = 'tall';
    else if (config.policy.orientation === 'square') params.aspect_ratio = 'square';
    else if (config.gallery_order === 'wide') params.aspect_ratio = 'wide';
    if (config.policy.formats.length > 0) params.extension = config.policy.formats.join(',');
    if (config.policy.minimum_width >= 1920 || config.policy.minimum_height >= 1080 ||
        config.gallery_order === 'resolution' || config.gallery_order === 'wide' || !userQuery)
        params.size = 'large';

    const data = await engine.fetchJson(queryUrl('https://api.openverse.org/v1/images/', params), cancellable);
    const list = Array.isArray(data?.results) ? data.results : [];
    const parsed = [];
    for (const v of list.slice(0, 24)) {
        try {
            const item = parseOpenverse(v);
            if (userQuery) item._serverMatchedQuery = true;
            if (topicTerms.length > 0) item._serverMatchedTopics = true;
            parsed.push(item);
        } catch (error) {
            console.error('Duvar core adapter:', error);
        }
    }
    const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
    const pageCount = Number(data?.page_count);
    return {
        items,
        rejected: parsed.length - items.length,
        hasMore: Number.isFinite(pageCount) ? page < pageCount : list.length === 20,
    };
}

export async function searchPicsum(engine, config, page, cancellable) {
    if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
    const needle = config.query.trim().toLowerCase();
    // Picsum has no server keyword search; when user types a query, only match author
    // on page 1 so unrelated photos don't flood targeted search results.
    if (needle && page > 1) return {items: [], rejected: 0, hasMore: false};
    const actualPage = config.gallery_order === 'random'
        ? ((page - 1 + Math.floor(Math.random() * 30)) % 38) + 1
        : page;
    const data = await engine.fetchJson(queryUrl('https://picsum.photos/v2/list', {
        page: actualPage,
        limit: 24,
    }), cancellable);
    const list = Array.isArray(data) ? data : [];
    const parsed = [];
    for (const v of list.slice(0, 24)) {
        try {
            const item = parsePicsum(v);
            if (needle && !item.author.toLowerCase().includes(needle)) continue;
            parsed.push(item);
        } catch (error) {
            console.error('Duvar core adapter:', error);
        }
    }
    const items = parsed.filter(w => policyAccepts(config.policy, w));
    return {
        items,
        rejected: parsed.length - items.length,
        hasMore: !needle && list.length >= 24 && page < 38,
    };
}

export async function searchInaturalist(engine, config, page, cancellable) {
    if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const userQuery = config.query.trim();
    const q = userQuery || (topicTerms.length > 0 ? topicTerms.join(' ') : '');
    const params = {
        photos: 'true',
        quality_grade: 'research',
        photo_licensed: 'true',
        per_page: 24,
        page: config.gallery_order === 'random'
            ? ((page - 1 + Math.floor(Math.random() * 20)) % 30) + 1
            : page,
        order_by: config.gallery_order === 'newest' ? 'created_at' : 'votes',
        fields: '(id:!t,created_at:!t,observed_on:!t,place_guess:!t,species_guess:!t,' +
            'user:(name:!t,login:!t),taxon:(name:!t,preferred_common_name:!t,iconic_taxon_name:!t),' +
            'photos:(url:!t,license_code:!t,attribution:!t,original_dimensions:(width:!t,height:!t)))',
    };
    if (q) params.q = q;
    const data = await engine.fetchJson(queryUrl('https://api.inaturalist.org/v2/observations', params), cancellable);
    const list = Array.isArray(data?.results) ? data.results : [];
    const parsed = [];
    for (const v of list.slice(0, 24)) {
        for (const item of parseInaturalistItems(v)) {
            if (userQuery) item._serverMatchedQuery = true;
            if (topicTerms.length > 0) item._serverMatchedTopics = true;
            parsed.push(item);
            if (parsed.length >= 48) break;
        }
        if (parsed.length >= 48) break;
    }
    const items = parsed.filter(w => policyAccepts(config.policy, w));
    const total = Number(data?.total_results);
    return {
        items,
        rejected: parsed.length - items.length,
        hasMore: Number.isFinite(total) ? page * 24 < Math.min(total, 1000) : list.length >= 24,
    };
}

export async function searchKonachan(engine, config, page, cancellable) {
    if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
    const tagParts = buildBooruTags('Konachan', config);
    const data = await engine.fetchJson(queryUrl('https://konachan.net/post.json', {
        limit: 24,
        tags: tagParts.join(' '),
        page,
    }), cancellable);
    const list = Array.isArray(data) ? data : [];
    const parsed = [];
    for (const v of list.slice(0, 24)) {
        try {
            const item = parseKonachan(v);
            if (config.query.trim()) item._serverMatchedQuery = true;
            parsed.push(item);
        } catch (error) {
            console.error('Duvar core adapter:', error);
        }
    }
    const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
    return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
}

export async function searchSafebooru(engine, config, page, cancellable) {
    if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
    const tagParts = buildBooruTags('Safebooru', config);
    const pid = config.gallery_order === 'random'
        ? ((page - 1 + Math.floor(Math.random() * 25)) % 40)
        : (page - 1);
    const data = await engine.fetchJson(queryUrl('https://safebooru.org/index.php', {
        page: 'dapi',
        s: 'post',
        q: 'index',
        json: 1,
        limit: 24,
        pid,
        tags: tagParts.join(' '),
    }), cancellable);
    const list = Array.isArray(data) ? data : [];
    const parsed = [];
    for (const v of list.slice(0, 24)) {
        try {
            const item = parseSafebooru(v);
            if (config.query.trim()) item._serverMatchedQuery = true;
            parsed.push(item);
        } catch (error) {
            console.error('Duvar core adapter:', error);
        }
    }
    const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
    return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
}

export async function searchCivitai(engine, config, page, cancellable) {
    if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
        return {items: [], rejected: 0, hasMore: false};
    const adultOnly = !config.policy.safe && !config.policy.sketchy && config.policy.adult;
    const params = {
        limit: adultOnly ? 60 : 24,
        page,
        sort: config.gallery_order === 'newest' ? 'Newest' : 'Most Reactions',
    };
    if (config.policy.safe && !config.policy.sketchy && !config.policy.adult)
        params.nsfw = 'None';
    else if (!config.policy.safe && config.policy.sketchy && !config.policy.adult)
        params.nsfw = 'Soft';
    else if (adultOnly)
        params.nsfw = 'X';
    else if (!config.policy.safe && (config.policy.sketchy || config.policy.adult))
        params.nsfw = 'true';

    const data = await engine.fetchJson(queryUrl('https://civitai.com/api/v1/images', params), cancellable);
    const list = Array.isArray(data?.items) ? data.items : [];
    const needleTokens = config.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const parsed = [];
    for (const v of list) {
        try {
            const item = parseCivitai(v);
            if (needleTokens.length > 0) {
                const hay = `${item.title} ${(item.tags || []).join(' ')} ${item.author}`.toLowerCase();
                if (!needleTokens.every(tok => hay.includes(tok))) continue;
            }
            parsed.push(item);
        } catch (error) {
            console.error('Duvar core adapter:', error);
        }
    }
    const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w)).slice(0, 24);
    const nextPage = data?.metadata?.nextPage;
    return {
        items,
        rejected: Math.max(0, parsed.length - items.length),
        hasMore: Boolean(nextPage) || list.length >= 24,
    };
}

export async function searchBooru(engine, provider, config, page, cancellable) {
    if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
        return {items: [], rejected: 0, hasMore: false};
    const dan = provider === 'AIBooru';
    const host = dan ? 'https://aibooru.online/posts.json' : 'https://yande.re/post.json';
    const tagParts = buildBooruTags(provider, config);
    // AIBooru frequently includes pending/deleted posts in raw slices; fetch 48 so ~24 clean items remain
    const data = await engine.fetchJson(queryUrl(host, {limit: dan ? 48 : 24, tags: tagParts.join(' '), page}), cancellable);
    const list = Array.isArray(data) ? data : [];
    const parsed = [];
    for (const v of list) {
        try {
            parsed.push(parseBooru(provider, v));
            if (parsed.length >= 24) break;
        } catch (error) {
            console.error('Duvar core adapter:', error);
        }
    }
    const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
    return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
}

export async function searchNekos(engine, config, page, cancellable) {
    const ratings = [];
    if (config.policy.safe) ratings.push('safe');
    if (config.policy.sketchy) ratings.push('suggestive', 'borderline');
    if (config.policy.adult) ratings.push('explicit');
    if (ratings.length === 0) return {items: [], rejected: 0, hasMore: false};
    const topicTerms = selectedTopicQueryTerms(config.policy, 1);
    const params = {limit: 24, offset: (page - 1) * 24, rating: ratings.join(',')};
    const q = config.query.trim() || (topicTerms[0] || '');
    if (q) params.tags = q;
    const data = await engine.fetchJson(queryUrl('https://api.nekosapi.com/v4/images', params), cancellable);
    const list = Array.isArray(data?.items) ? data.items : [];
    const parsed = [];
    for (const v of list.slice(0, 24)) {
        if (!v || v.id === undefined || v.id === null || v.id === '') continue;
        const w = blankItem('NekosAPI', `nekos:${v.id}`);
        w.image = String(v.url ?? '');
        const sample = String(v.sample_url ?? '');
        const thumb = String(v.thumbnail_url ?? '');
        w.thumbnail = isImageUrl(thumb) ? thumb : isImageUrl(sample) ? sample : w.image;
        w.preview_url = isImageUrl(sample) ? sample : w.image;
        const r = String(v.rating ?? '');
        w.rating = r === 'safe'
            ? Rating.SAFE
            : (r === 'suggestive' || r === 'borderline')
                ? Rating.SKETCHY
                : r === 'explicit' ? Rating.ADULT : Rating.UNKNOWN;
        w.tags = Array.isArray(v.tags) ? v.tags.map(String) : [];
        w.author = String(v.artist_name ?? '');
        w.landing = String(v.source_url ?? '');
        w.width = parseDimension(v.width);
        w.height = parseDimension(v.height);
        if (isImageUrl(w.image)) parsed.push(w);
    }
    const items = parsed.filter(w => protectItem(w) && policyAccepts(config.policy, w));
    const total = Number(data?.count);
    return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(total) ? page * 24 < total : list.length === 24};
}

export async function searchNasa(engine, config, page, cancellable) {
    if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const userQuery = config.query.trim();
    const spacePool = ['nebula', 'galaxy', 'earth from space', 'aurora', 'jupiter', 'saturn', 'milky way'];
    const defaultTerm = config.gallery_order === 'random'
        ? spacePool[Math.floor(Math.random() * spacePool.length)]
        : 'nebula';
    const q = userQuery || (topicTerms.length > 0 ? topicTerms.join(' ') : defaultTerm);
    const data = await engine.fetchJson(queryUrl('https://images-api.nasa.gov/search', {
        q,
        media_type: 'image',
        page_size: 24,
        page,
    }), cancellable);
    const list = Array.isArray(data?.collection?.items) ? data.collection.items : [];
    const parsed = [];
    for (const v of list.slice(0, 24)) {
        const d = v?.data?.[0];
        if (!d) continue;
        const id = String(d.nasa_id ?? '');
        const w = blankItem('NASA', `nasa:${id}`);
        w.title = String(d.title ?? 'NASA');
        w.created_at = parseDate(d.date_created);
        w.rating = Rating.SAFE;
        w.tags = Array.isArray(d.keywords) ? d.keywords.map(String) : [];
        w.author = String(d.secondary_creator ?? '');
        w.license = 'NASA kaynak kredisi; üçüncü taraf hakları ayrıca kontrol edilmeli';
        w.landing = `https://images.nasa.gov/details/${id}`;
        if (Array.isArray(v.links)) {
            const orig = v.links.find(x => x.rel === 'canonical') || v.links[0];
            if (orig) {
                w.image = String(orig.href ?? '');
                w.width = parseDimension(orig.width);
                w.height = parseDimension(orig.height);
            }
            const prev = v.links.find(x => x.rel === 'preview');
            w.thumbnail = prev ? String(prev.href ?? '') : w.image;
            const med = v.links.find(x => x.width === 1280);
            w.preview_url = med ? String(med.href ?? '') : w.image;
        }
        if (userQuery) w._serverMatchedQuery = true;
        if (topicTerms.length > 0) w._serverMatchedTopics = true;
        if (isImageUrl(w.image) && isImageUrl(w.thumbnail)) parsed.push(w);
    }
    const items = parsed.filter(w => policyAccepts(config.policy, w));
    const hasMore = Array.isArray(data?.collection?.links) && data.collection.links.some(l => l.rel === 'next');
    return {items, rejected: parsed.length - items.length, hasMore};
}

export async function searchBing(engine, config, page, cancellable, mkt = 'en-US', providerId = 'Bing') {
    if (page > 2 || !config.policy.safe) return {items: [], rejected: 0, hasMore: false};
    const u = `https://www.bing.com/HPImageArchive.aspx?format=js&idx=${(page - 1) * 4}&n=4&mkt=${encodeURIComponent(mkt)}&uhd=1`;
    const data = await engine.fetchJson(u, cancellable);
    const list = Array.isArray(data?.images) ? data.images : [];
    const needle = config.query.trim().toLowerCase();
    const parsed = [];
    for (const v of list.slice(0, 4)) {
        if (v.wp !== true) continue;
        const base = String(v.urlbase ?? '');
        if (!base.startsWith('/th?id=OHR.')) continue;
        const w = blankItem(providerId, `bing:${mkt}:${String(v.hsh ?? '')}`);
        w.title = String(v.title ?? 'Bing Daily');
        w.thumbnail = `https://www.bing.com${base}_320x180.jpg`;
        w.preview_url = `https://www.bing.com${base}_1280x720.jpg`;
        w.image = `https://www.bing.com${base}_UHD.jpg`;
        w.width = 3840;
        w.height = 2160;
        w.created_at = parseYyyymmdd(String(v.startdate ?? ''));
        w.landing = String(v.copyrightlink ?? '');
        w.author = String(v.copyright ?? '');
        w.license = 'Bing / fotoğrafçının telif hakları';
        w.rating = Rating.SAFE;
        w.tags = [];
        if (!needle || w.title.toLowerCase().includes(needle) || w.author.toLowerCase().includes(needle))
            parsed.push(w);
    }
    const items = parsed.filter(w => policyAccepts(config.policy, w));
    return {items, rejected: parsed.length - items.length, hasMore: page < 2 && list.length === 4};
}

export async function searchCommons(engine, config, page, cancellable) {
    if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const onlySensitive = !config.policy.safe && (config.policy.adult || config.policy.sketchy);
    const userQuery = config.query.trim();
    const term = userQuery ||
        (topicTerms.length > 0 ? topicTerms.join(' ') : (onlySensitive ? 'artistic portrait photography' : 'landscape'));
    const params = {
        action: 'query',
        format: 'json',
        generator: 'search',
        gsrsearch: `${term} filetype:bitmap filewidth:>1280`,
        gsrnamespace: 6,
        gsrlimit: 24,
        gsroffset: (page - 1) * 24,
        prop: 'imageinfo',
        iiprop: 'url|size|timestamp|extmetadata',
        iiurlwidth: 640,
    };
    if (config.gallery_order === 'newest')
        params.gsrsort = 'create_timestamp_desc';
    const data = await engine.fetchJson(queryUrl('https://commons.wikimedia.org/w/api.php', params), cancellable);
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
    const parsed = [];
    for (const v of pages) {
        const info = v?.imageinfo?.[0];
        if (!info) continue;
        const w = blankItem('Commons', `commons:${v.pageid}`);
        w.title = String(v.title ?? '').replace(/^File:/, '');
        w.image = String(info.url ?? '');
        w.thumbnail = String(info.thumburl ?? '');
        w.preview_url = w.thumbnail;
        w.landing = String(info.descriptionurl ?? '');
        w.width = parseDimension(info.width);
        w.height = parseDimension(info.height);
        w.created_at = parseDate(info.timestamp);
        w.author = stripHtml(info?.extmetadata?.Artist?.value ?? '');
        w.license = String(info?.extmetadata?.LicenseShortName?.value ?? '');
        w.tags = String(info?.extmetadata?.Categories?.value ?? '').split('|').filter(Boolean);
        if (userQuery) w._serverMatchedQuery = true;
        if (topicTerms.length > 0) w._serverMatchedTopics = true;
        try {
            validateHttpsUrl(w.image);
            validateHttpsUrl(w.thumbnail);
            parsed.push(w);
        } catch (error) {
            console.error('Duvar core adapter:', error);
        }
    }
    const items = parsed.filter(w => policyAccepts(config.policy, w));
    return {items, rejected: parsed.length - items.length, hasMore: Boolean(data?.continue)};
}

export async function searchCleveland(engine, config, page, cancellable) {
    if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const q = config.query.trim() || (topicTerms.length > 0 ? topicTerms.join(' ') : 'landscape');
    const data = await engine.fetchJson(queryUrl('https://openaccess-api.clevelandart.org/api/artworks/', {
        has_image: 1,
        cc0: 1,
        search: q,
        limit: 12,
        skip: (page - 1) * 12,
    }), cancellable);
    const rows = Array.isArray(data?.data) ? data.data : [];
    const parsed = [];
    for (const v of rows.slice(0, 12)) {
        if (v.share_license_status !== 'CC0') continue;
        const img = v?.images?.print;
        const web = v?.images?.web;
        const w = blankItem('Cleveland', `cma:${v.id}`);
        w.title = String(v.title ?? 'Cleveland Museum of Art');
        w.image = String(img?.url ?? '');
        w.thumbnail = String(web?.url ?? '');
        w.preview_url = w.image;
        w.width = parseDimension(img?.width);
        w.height = parseDimension(img?.height);
        w.landing = String(v.url ?? '');
        w.license = 'CC0 · Cleveland Museum of Art';
        w.author = Array.isArray(v.creators) ? v.creators.map(c => String(c.description ?? '')).filter(Boolean).join(', ') : '';
        w.tags = [String(v.type ?? ''), String(v.technique ?? ''), 'art'].filter(Boolean);
        if (config.query.trim()) w._serverMatchedQuery = true;
        if (topicTerms.length > 0) w._serverMatchedTopics = true;
        if (isImageUrl(w.image) && isImageUrl(w.thumbnail)) parsed.push(w);
    }
    const items = parsed.filter(w => policyAccepts(config.policy, w));
    const total = Number(data?.info?.total);
    return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(total) ? page * 12 < total : rows.length === 12};
}

export async function searchMet(engine, config, page, cancellable) {
    if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const q = config.query.trim() || (topicTerms.length > 0 ? topicTerms.join(' ') : 'landscape');
    const data = await engine.fetchJson(queryUrl('https://collectionapi.metmuseum.org/public/collection/v1.1/search', {
        hasImages: 'true',
        isPublicDomain: 'true',
        q,
        limit: 8,
        offset: (page - 1) * 8,
    }), cancellable);
    const ids = Array.isArray(data?.objectIDs) ? data.objectIDs.slice(0, 8) : [];
    const perObj = new Array(ids.length).fill(null);
    let objCursor = 0;
    const fetchObjWorker = async () => {
        while (!cancellable?.is_cancelled()) {
            const idx = objCursor++;
            if (idx >= ids.length) break;
            const id = ids[idx];
            try {
                const v = await engine.fetchJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, cancellable);
                if (v?.isPublicDomain !== true) continue;
                const primary = String(v.primaryImage ?? '');
                const primaryThumb = String(v.primaryImageSmall ?? '');
                const extras = Array.isArray(v.additionalImages)
                    ? v.additionalImages.map(String).filter(u => isImageUrl(u) && u !== primary).slice(0, 3)
                    : [];
                const imgList = [];
                if (isImageUrl(primary) && isImageUrl(primaryThumb))
                    imgList.push({image: primary, thumb: primaryThumb});
                for (const u of extras)
                    imgList.push({image: u, thumb: u});
                const baseTitle = String(v.title ?? 'The Met');
                const author = String(v.artistDisplayName ?? '');
                const landing = String(v.objectURL ?? '');
                const createdAt = parseDate(v.metadataDate);
                const tags = [
                    ...(Array.isArray(v.tags) ? v.tags.map(t => String(t.term ?? '')) : []),
                    String(v.classification ?? ''),
                    String(v.medium ?? ''),
                ].filter(Boolean);
                const totalImgs = imgList.length;
                const batchOut = [];
                for (let i = 0; i < totalImgs; i++) {
                    const w = blankItem('The Met', i === 0 ? `met:${id}` : `met:${id}#${i + 1}`);
                    w.title = totalImgs > 1 ? `${baseTitle} (${i + 1}/${totalImgs})` : baseTitle;
                    w.image = imgList[i].image;
                    w.thumbnail = imgList[i].thumb;
                    w.preview_url = w.image;
                    w.author = author;
                    w.landing = landing;
                    w.license = 'CC0 · The Metropolitan Museum of Art';
                    w.created_at = createdAt;
                    w.tags = tags;
                    if (topicTerms.length > 0) w._serverMatchedTopics = true;
                    batchOut.push(w);
                }
                perObj[idx] = batchOut;
            } catch (error) {
                console.error('Duvar core adapter:', error);
            }
        }
    };
    await Promise.all(Array.from({length: Math.min(4, ids.length)}, () => fetchObjWorker()));
    const parsed = [];
    for (const chunk of perObj) {
        if (Array.isArray(chunk)) parsed.push(...chunk);
    }
    const items = parsed.filter(w => policyAccepts(config.policy, w));
    const total = Number(data?.total);
    return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(total) && page * 8 < total};
}

export async function searchVam(engine, config, page, cancellable) {
    if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const q = config.query.trim() || (topicTerms.length > 0 ? topicTerms.join(' ') : 'landscape');
    const data = await engine.fetchJson(queryUrl('https://api.vam.ac.uk/v2/objects/search', {
        q,
        images_exist: 1,
        page_size: 12,
        page,
    }), cancellable);
    const rows = Array.isArray(data?.records) ? data.records : [];
    const parsed = [];
    for (const v of rows.slice(0, 12)) {
        if (v?._images?.imageResolution !== 'high') continue;
        const base = String(v?._images?._iiif_image_base_url ?? '');
        try { validateHttpsUrl(base); } catch { continue; }
        const sysNo = String(v.systemNumber ?? '');
        const w = blankItem('V&A', `vam:${sysNo}`);
        w.title = String(v._primaryTitle ?? 'V&A');
        w.thumbnail = `${base}full/!400,400/0/default.jpg`;
        w.image = `${base}full/full/0/default.jpg`;
        w.preview_url = w.image;
        w.author = String(v?._primaryMaker?.name ?? '');
        w.landing = `https://collections.vam.ac.uk/item/${sysNo}/`;
        w.license = 'V&A · kullanım koşulları ve kaynak görselin hakları';
        w.tags = [String(v.objectType ?? ''), String(v._primaryPlace ?? ''), 'art'].filter(Boolean);
        if (topicTerms.length > 0) w._serverMatchedTopics = true;
        parsed.push(w);
    }
    const items = parsed.filter(w => policyAccepts(config.policy, w));
    const pages = Number(data?.info?.pages);
    return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(pages) && page < pages};
}
