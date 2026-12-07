import GLib from 'gi://GLib';
import {parseDimension, policyAccepts, Rating} from './model.js';
import {cacheDir, ensureDir, sha256Hex, writeFileAsync} from './store.js';
import {
    IMAGE_EXT_RE, detHash, isImageHttps, makeItem, parseArtStationItem,
    parseDateSec, parseDeviantArtRss, parseGithubTreeItem, parseLemmyPost,
    parseMastodonStatusItems, parseMisskeyNoteItems, parsePeapixItem,
    parseSpaceRss, parseWinSpotlightEntry, protectExtraItem, queryUrl,
    stripHtml, tokensMatch, validateHttps,
} from './extraParsers.js';

const decoder = new TextDecoder('utf-8');
const GITHUB_TREE_TTL_MS = 7 * 24 * 3600 * 1000;

function githubTreeCachePath(repo, branch) {
    const dir = GLib.build_filenamev([cacheDir(), 'github-trees']);
    ensureDir(dir, 0o700);
    return GLib.build_filenamev([dir, `${sha256Hex(`${repo}@${branch}`).slice(0, 16)}.json`]);
}

async function loadGithubTree(engine, repo, branch, cancellable) {
    const cachePath = githubTreeCachePath(repo, branch);
    if (GLib.file_test(cachePath, GLib.FileTest.IS_REGULAR)) {
        try {
            const [, bytes] = GLib.file_get_contents(cachePath);
            const cached = JSON.parse(decoder.decode(bytes));
            if (cached && Array.isArray(cached.files) && (Date.now() - cached.ts) < GITHUB_TREE_TTL_MS)
                return cached.files;
        } catch (error) {
            console.error('Duvar extra adapter:', error);
        }
    }
    const url = `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
    const data = await engine.fetchJson(url, cancellable);
    const files = (Array.isArray(data?.tree) ? data.tree : [])
        .filter(e => e?.type === 'blob' && IMAGE_EXT_RE.test(String(e?.path ?? '')) && (!e.size || e.size >= 40_000))
        .map(e => ({path: e.path, size: e.size || 0}));
    writeFileAsync(cachePath, JSON.stringify({ts: Date.now(), files})).catch(() => {});
    return files;
}

// MAIN DISPATCHER FOR ALL EXTRA ADAPTERS

export async function searchExtraPhotoFamily(engine, src, config, page, cancellable, ctx) {
    const {needle, topicTerms, effectiveQuery} = ctx;
    switch (src.adapter) {
        case 'github_repo': {
            if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
            const {repo, branch} = src.params;
            const files = await loadGithubTree(engine, repo, branch, cancellable);
            const filtered = needle
                ? files.filter(f => tokensMatch(needle, f.path))
                : files.slice();
            if (config.gallery_order === 'random') {
                const salt = Math.floor(Math.random() * 1e6) || 1;
                filtered.sort((a, b) => detHash(a.path, salt) - detHash(b.path, salt));
            } else if (config.gallery_order === 'resolution') {
                filtered.sort((a, b) => (b.size || 0) - (a.size || 0));
            }
            const pageSize = 24;
            const start = (page - 1) * pageSize;
            const slice = filtered.slice(start, start + pageSize);
            const parsed = [];
            for (const f of slice) {
                try {
                    const it = parseGithubTreeItem(src, f);
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: filtered.length > start + pageSize};
        }

        case 'win_spotlight': {
            if (!config.policy.safe || page > 3) return {items: [], rejected: 0, hasMore: false};
            const locales = [['US', 'en-US'], ['GB', 'en-GB'], ['JP', 'ja-JP']];
            const [country, locale] = locales[(page - 1) % locales.length];
            const url = `https://fd.api.iris.microsoft.com/v4/api/selection?&placement=88000820&bcnt=4&country=${country}&locale=${locale}&fmt=json`;
            const data = await engine.fetchJson(url, cancellable);
            const list = Array.isArray(data?.batchrsp?.items) ? data.batchrsp.items : [];
            const parsed = [];
            for (const entry of list) {
                try {
                    const it = parseWinSpotlightEntry(entry);
                    if (!needle || tokensMatch(needle, `${it.title} ${it.author}`))
                        parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: page < 3};
        }

        case 'peapix': {
            if (!config.policy.safe || page > 1) return {items: [], rejected: 0, hasMore: false};
            const url = src.params.feed === 'bing'
                ? `https://peapix.com/bing/feed?country=${src.params.country || 'us'}`
                : 'https://peapix.com/spotlight/feed';
            const data = await engine.fetchJson(url, cancellable);
            const list = Array.isArray(data) ? data : [];
            const parsed = [];
            for (const v of list.slice(0, 24)) {
                try {
                    const it = parsePeapixItem(src, v);
                    if (!needle || tokensMatch(needle, `${it.title} ${it.author}`))
                        parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: false};
        }

        case 'artstation': {
            if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
            const sortKind = config.gallery_order === 'newest' ? 'latest' : (src.params.sort || 'trending');
            const actualPage = config.gallery_order === 'random'
                ? ((page - 1 + Math.floor(Math.random() * 15)) % 25) + 1
                : page;
            const url = queryUrl(`https://www.artstation.com/api/v2/community/explore/projects/${sortKind}.json`, {
                page: actualPage,
                per_page: 24,
            });
            const data = await engine.fetchJson(url, cancellable);
            const list = Array.isArray(data?.data) ? data.data : [];
            const parsed = [];
            for (const v of list.slice(0, 24)) {
                try {
                    const it = parseArtStationItem(src, v);
                    if (!needle || tokensMatch(needle, `${it.title} ${it.author}`))
                        parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: list.length >= 20};
        }

        case 'deviantart_rss': {
            if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
            const sortPrefix = config.gallery_order === 'newest' ? 'sort:time' : 'boost:popular';
            const q = `${sortPrefix} ${effectiveQuery || src.params.defaultQuery || 'wallpaper'}`.trim();
            const url = queryUrl('https://backend.deviantart.com/rss.xml', {
                q,
                type: 'deviation',
                offset: (page - 1) * 24,
            });
            const xml = await engine.fetchText(url, 20 * 1024 * 1024, cancellable, {
                Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            });
            const parsed = parseDeviantArtRss(src, xml);
            for (const it of parsed) {
                if (needle) it._serverMatchedQuery = true;
                if (topicTerms.length > 0) it._serverMatchedTopics = true;
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: parsed.length >= 12 && page < 5};
        }

        case 'space_rss': {
            if (!config.policy.safe || page > 1) return {items: [], rejected: 0, hasMore: false};
            const xml = await engine.fetchText(src.params.url, 2 * 1024 * 1024, cancellable);
            const parsed = parseSpaceRss(src, xml).filter(it => !needle || tokensMatch(needle, `${it.title} ${it.tags.join(' ')}`));
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: false};
        }

        case 'polyhaven': {
            if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
            const data = await engine.fetchJson('https://api.polyhaven.com/assets?t=hdris', cancellable);
            let entries = Object.entries(data || {}).filter(([, v]) => v && typeof v === 'object');
            if (needle) {
                entries = entries.filter(([slug, v]) =>
                    tokensMatch(needle, `${slug} ${v.name || ''} ${(v.tags || []).join(' ')} ${(v.categories || []).join(' ')}`));
            }
            if (config.gallery_order === 'random') {
                const salt = Math.floor(Math.random() * 1e6) || 1;
                entries.sort((a, b) => detHash(a[0], salt) - detHash(b[0], salt));
            } else if (config.gallery_order === 'newest') {
                entries.sort((a, b) => (b[1].date_published || 0) - (a[1].date_published || 0));
            } else {
                entries.sort((a, b) => (b[1].download_count || 0) - (a[1].download_count || 0));
            }
            const pageSize = 24;
            const start = (page - 1) * pageSize;
            const parsed = [];
            for (const [slug, v] of entries.slice(start, start + pageSize)) {
                const it = makeItem('Polyhaven', `polyhaven:${slug}`, {
                    title: String(v.name || slug),
                    thumbnail: `https://cdn.polyhaven.com/asset_img/thumbs/${slug}.png?width=512`,
                    preview_url: `https://cdn.polyhaven.com/asset_img/primary/${slug}.png?width=1920`,
                    image: `https://cdn.polyhaven.com/asset_img/primary/${slug}.png?width=3840`,
                    landing: `https://polyhaven.com/a/${slug}`,
                    rating: Rating.SAFE,
                    tags: [...(v.categories || []), ...(v.tags || []), 'hdri', 'sky', 'landscape'].map(String).slice(0, 24),
                    width: 3840,
                    height: 1920,
                    author: Object.keys(v.authors || {}).join(', '),
                    license: 'CC0 · Poly Haven',
                    created_at: Number(v.date_published) || 0,
                });
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: entries.length > start + pageSize};
        }

        case 'flickr_public': {
            if (!config.policy.safe || page > 1) return {items: [], rejected: 0, hasMore: false};
            const tags = (effectiveQuery || src.params.defaultTags || 'landscape,wallpaper')
                .split(/[\s,]+/).filter(Boolean).slice(0, 4).join(',');
            const url = queryUrl('https://www.flickr.com/services/feeds/photos_public.gne', {
                format: 'json',
                nojsoncallback: 1,
                tags,
            });
            const data = await engine.fetchJson(url, cancellable);
            const list = Array.isArray(data?.items) ? data.items : [];
            const parsed = [];
            for (const v of list.slice(0, 24)) {
                const m = String(v?.media?.m ?? '');
                if (!m.startsWith('https://')) continue;
                const big = m.replace('_m.jpg', '_b.jpg');
                try { validateHttps(big); } catch { continue; }
                const it = makeItem(src.id, `flickr:${sha256Hex(v.link || big).slice(0, 14)}`, {
                    title: String(v?.title || 'Flickr').trim(),
                    thumbnail: m,
                    preview_url: big,
                    image: big,
                    landing: String(v?.link ?? ''),
                    rating: Rating.SAFE,
                    tags: String(v?.tags ?? '').split(/\s+/).filter(Boolean).slice(0, 24),
                    author: String(v?.author ?? '').replace(/^nobody@flickr\.com\s*\("?([^"]+)"?\)$/, '$1'),
                    license: 'Flickr Public Feed',
                    created_at: parseDateSec(v?.published || v?.date_taken),
                });
                if (needle) it._serverMatchedQuery = true;
                parsed.push(it);
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: false};
        }

        case 'wikimedia_cat': {
            if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
            const params = {
                action: 'query',
                format: 'json',
                generator: 'categorymembers',
                gcmtitle: src.params.category,
                gcmtype: 'file',
                gcmlimit: 24,
                gcmsort: config.gallery_order === 'newest' ? 'timestamp' : 'sortkey',
                gcmdir: config.gallery_order === 'newest' ? 'desc' : 'asc',
                prop: 'imageinfo',
                iiprop: 'url|size|timestamp|extmetadata',
                iiurlwidth: 640,
            };
            const data = await engine.fetchJson(queryUrl('https://commons.wikimedia.org/w/api.php', params), cancellable);
            const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
            const parsed = [];
            for (const v of pages) {
                const info = v?.imageinfo?.[0];
                if (!info || !isImageHttps(info.url)) continue;
                const w = parseDimension(info.width);
                const h = parseDimension(info.height);
                if (w > 0 && w < 1024) continue;
                const title = String(v.title ?? '').replace(/^File:/, '').replace(/\.[^.]+$/, '');
                if (needle && !tokensMatch(needle, title)) continue;
                const thumb = isImageHttps(info.thumburl) ? info.thumburl : info.url;
                parsed.push(makeItem(src.id, `wikicat:${src.key}:${v.pageid}`, {
                    title,
                    thumbnail: thumb,
                    preview_url: thumb,
                    image: info.url,
                    landing: String(info.descriptionurl ?? ''),
                    rating: Rating.SAFE,
                    tags: ['wikimedia', 'featured', src.key],
                    width: w,
                    height: h,
                    author: stripHtml(info?.extmetadata?.Artist?.value ?? ''),
                    license: String(info?.extmetadata?.LicenseShortName?.value ?? 'Wikimedia Commons'),
                    created_at: parseDateSec(info.timestamp),
                }));
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: false};
        }

        case 'gbif': {
            if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
            const params = {
                mediaType: 'StillImage',
                limit: 40,
                offset: (page - 1) * 40,
            };
            if (effectiveQuery) params.q = effectiveQuery;
            const data = await engine.fetchJson(queryUrl('https://api.gbif.org/v1/occurrence/search', params), cancellable);
            const list = Array.isArray(data?.results) ? data.results : [];
            const parsed = [];
            for (const r of list) {
                const imgs = Array.isArray(r?.media)
                    ? r.media.filter(x => x?.type === 'StillImage' && String(x?.identifier ?? '').startsWith('https://')).slice(0, 4)
                    : [];
                if (imgs.length === 0) continue;
                const name = String(r.vernacularName || r.species || r.scientificName || 'Wildlife').trim();
                const place = String(r.country || r.locality || '').trim();
                const baseTitle = place ? `${name} · ${place}` : name;
                const total = imgs.length;
                for (let i = 0; i < total; i++) {
                    const m = imgs[i];
                    const img = String(m.identifier);
                    try { validateHttps(img); } catch { continue; }
                    const it = makeItem('GBIF', i === 0 ? `gbif:${r.key}` : `gbif:${r.key}#${i + 1}`, {
                        title: total > 1 ? `${baseTitle} (${i + 1}/${total})` : baseTitle,
                        thumbnail: img,
                        preview_url: img,
                        image: img,
                        landing: `https://www.gbif.org/occurrence/${r.key}`,
                        rating: Rating.SAFE,
                        tags: [r.kingdom, r.class, r.order, r.species, 'wildlife', 'nature'].filter(Boolean).map(String),
                        author: String(m.creator || m.rightsHolder || ''),
                        license: String(m.license || 'CC · GBIF'),
                        created_at: parseDateSec(r.eventDate || m.created),
                    });
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                    if (parsed.length >= 40) break;
                }
                if (parsed.length >= 40) break;
            }
            const accepted = parsed.filter(w => policyAccepts(config.policy, w));
            const items = await engine.filterAliveItems(accepted, cancellable, 10, 1500);
            return {items: items.slice(0, 24), rejected: parsed.length - Math.min(items.length, 24), hasMore: data?.endOfRecords === false};
        }

        case 'lemmy': {
            if (!config.policy.safe && !config.policy.adult) return {items: [], rejected: 0, hasMore: false};
            const sortMap = {newest: 'New', random: 'Active', resolution: 'TopMonth', wide: 'TopMonth', source: 'Hot'};
            const params = {
                community_name: src.params.community,
                sort: sortMap[config.gallery_order] || 'Hot',
                limit: 30,
                page,
            };
            const endpoint = effectiveQuery
                ? queryUrl(`https://${src.params.host}/api/v3/search`, {
                    q: effectiveQuery,
                    type_: 'Posts',
                    community_name: src.params.community,
                    sort: sortMap[config.gallery_order] || 'TopAll',
                    limit: 30,
                    page,
                })
                : queryUrl(`https://${src.params.host}/api/v3/post/list`, params);
            const data = await engine.fetchJson(endpoint, cancellable);
            const list = Array.isArray(data) ? data : (Array.isArray(data?.posts) ? data.posts : []);
            const parsed = [];
            for (const entry of list) {
                try {
                    const it = parseLemmyPost(src, entry);
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const accepted = parsed.filter(w => protectExtraItem(w) && policyAccepts(config.policy, w));
            const items = await engine.filterAliveItems(accepted, cancellable, 10, 1500);
            return {items, rejected: parsed.length - items.length, hasMore: list.length >= 20};
        }

        case 'mastodon': {
            const isAdult = Boolean(src.params?.adult);
            if (isAdult && !config.policy.adult && !config.policy.sketchy)
                return {items: [], rejected: 0, hasMore: false};
            if (!isAdult && !config.policy.safe && !config.policy.sketchy)
                return {items: [], rejected: 0, hasMore: false};
            if (page > 2) return {items: [], rejected: 0, hasMore: false};
            const tag = (needle && !isAdult ? needle.replace(/[^a-z0-9]/gi, '') : '') || src.params.tag || 'wallpaper';
            const url = queryUrl(`https://${src.params.host}/api/v1/timelines/tag/${encodeURIComponent(tag)}`, {
                limit: 30,
                only_media: 'true',
            });
            const data = await engine.fetchJson(url, cancellable);
            const list = Array.isArray(data) ? data : [];
            const parsed = [];
            for (const st of list) {
                for (const it of parseMastodonStatusItems(src, st)) {
                    if (needle && isAdult && !tokensMatch(needle, `${it.title} ${it.tags.join(' ')}`)) continue;
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                    if (parsed.length >= 48) break;
                }
                if (parsed.length >= 48) break;
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: false};
        }

        case 'misskey': {
            const isAdult = Boolean(src.params?.adult);
            if (isAdult && !config.policy.adult && !config.policy.sketchy)
                return {items: [], rejected: 0, hasMore: false};
            if (!isAdult && !config.policy.safe) return {items: [], rejected: 0, hasMore: false};
            if (page > 1) return {items: [], rejected: 0, hasMore: false};
            const tag = src.params.tag || 'wallpaper';
            const data = await engine.fetchPostJson(`https://${src.params.host}/api/notes/search-by-tag`, {
                tag,
                withFiles: true,
                limit: 30,
            }, cancellable);
            const list = Array.isArray(data) ? data : [];
            const parsed = [];
            for (const note of list) {
                for (const it of parseMisskeyNoteItems(src, note)) {
                    if (needle && !tokensMatch(needle, `${it.title} ${it.tags.join(' ')}`)) continue;
                    parsed.push(it);
                    if (parsed.length >= 48) break;
                }
                if (parsed.length >= 48) break;
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: false};
        }

        default:
            return null;
    }
}
