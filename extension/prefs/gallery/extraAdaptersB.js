import GLib from 'gi://GLib';
import {policyAccepts, Rating} from './model.js';
import {REDDIT_USER_AGENT} from './redditAuth.js';
import {parseDateSec, queryUrl, tokensMatch} from './extraParsers.js';
import {
    parseBlueskyFeedItems, parseDanbooruPost, parseE621Post, parseEShuushuuItem,
    parseGelbooruPost, parseNekosBestItem, parseNekosMoeItem, parsePahealXml,
    parsePhilomenaItem, parseRedditPostItems, parseSmkItem,
} from './extraSocialParsers.js';

export async function searchExtraSocialFamily(engine, src, config, page, cancellable, ctx) {
    const {needle, topicTerms, effectiveQuery} = ctx;
    switch (src.adapter) {
        case 'eshuushuu': {
            if (!config.policy.safe) return {items: [], rejected: 0, hasMore: false};
            const url = queryUrl('https://e-shuushuu.net/api/v1/images/', {
                page: config.gallery_order === 'random' ? ((page + Math.floor(Math.random() * 40)) % 100) + 1 : page,
                per_page: 24,
            });
            const data = await engine.fetchJson(url, cancellable);
            const list = Array.isArray(data?.images) ? data.images : [];
            const parsed = [];
            for (const v of list) {
                try {
                    const it = parseEShuushuuItem(src, v);
                    if (needle && !tokensMatch(needle, `${it.title} ${it.author}`)) continue;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
        }

        case 'danbooru': {
            if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
                return {items: [], rejected: 0, hasMore: false};
            const tags = [];
            const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult].filter(Boolean).length;
            if (classes === 1) {
                tags.push(config.policy.safe ? 'rating:g' : config.policy.sketchy ? 'rating:q' : 'rating:e');
            } else if (classes === 2 && !config.policy.safe) {
                tags.push('-rating:g');
            }
            const qWords = config.query.trim().split(/\s+/).filter(Boolean);
            if (qWords.length > 0) tags.push(qWords[0].toLowerCase());
            else if (tags.length < 2) {
            // Avoid order:score on Danbooru without -animated (2-tag anonymous limit makes order:score return 85%+ mp4 videos)
                if (config.gallery_order === 'random') tags.push('order:random');
                else tags.push('-animated');
            }
            if (tags.length > 2) tags.length = 2;
            const data = await engine.fetchJson(queryUrl(`https://${src.params.host}/posts.json`, {
                limit: 32,
                page,
                tags: tags.join(' '),
            }), cancellable);
            const list = Array.isArray(data) ? data : [];
            const parsed = [];
            for (const v of list) {
                try {
                    const it = parseDanbooruPost(src, v);
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                    if (parsed.length >= 24) break;
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
        }

        case 'e621': {
            const safeOnly = Boolean(src.params?.safeOnly);
            if (safeOnly && !config.policy.safe)
                return {items: [], rejected: 0, hasMore: false};
            if (!safeOnly && !config.policy.safe && !config.policy.sketchy && !config.policy.adult)
                return {items: [], rejected: 0, hasMore: false};
            const tags = ['-animated', '-cub', '-bestiality'];
            if (safeOnly) {
                tags.push('rating:s');
            } else {
                const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult].filter(Boolean).length;
                if (classes === 1)
                    tags.push(config.policy.safe ? 'rating:s' : config.policy.sketchy ? 'rating:q' : 'rating:e');
                else if (classes === 2 && !config.policy.safe)
                    tags.push('-rating:s');
            }
            const qWords = config.query.trim().split(/\s+/).filter(Boolean);
            for (const w of qWords.slice(0, 1)) tags.push(w.toLowerCase());
            if (config.gallery_order === 'newest') tags.push('order:id_desc');
            else if (config.gallery_order === 'random') tags.push('order:random');
            else if (config.gallery_order === 'resolution') tags.push('order:mpixels');
            else tags.push('order:score');
            if (tags.length > 6) tags.length = 6;
            const data = await engine.fetchJson(queryUrl(`https://${src.params.host}/posts.json`, {
                limit: 24,
                page,
                tags: tags.join(' '),
            }), cancellable);
            const list = Array.isArray(data) ? data : (Array.isArray(data?.posts) ? data.posts : []);
            const parsed = [];
            for (const v of list) {
                try {
                    const it = parseE621Post(src, v);
                    if (safeOnly && it.rating !== Rating.SAFE) continue;
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
        }

        case 'bluesky_feed': {
            const isAdultFeed = Boolean(src.params?.adult);
            if (isAdultFeed && !config.policy.adult && !config.policy.sketchy)
                return {items: [], rejected: 0, hasMore: false};
            if (!isAdultFeed && !config.policy.safe && !config.policy.sketchy)
                return {items: [], rejected: 0, hasMore: false};
            const cursorKey = `${src.id}:${config.gallery_order}`;
            if (page === 1) engine._bskyCursors?.delete(cursorKey);
            const cursor = page > 1 ? (engine._bskyCursors?.get(cursorKey) || '') : '';
            if (page > 1 && !cursor) return {items: [], rejected: 0, hasMore: false};
            const data = await engine.fetchJson(queryUrl('https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed', {
                feed: src.params.feedUri,
                limit: 30,
                cursor: cursor || undefined,
            }), cancellable);
            const feed = Array.isArray(data?.feed) ? data.feed : [];
            const nextCursor = String(data?.cursor ?? '');
            if (nextCursor && engine._bskyCursors) engine._bskyCursors.set(cursorKey, nextCursor);
            const parsed = [];
            for (const entry of feed) {
                for (const it of parseBlueskyFeedItems(src, entry)) {
                    if (needle && !tokensMatch(needle, `${it.title} ${it.author} ${it.tags.join(' ')}`)) continue;
                    parsed.push(it);
                    if (parsed.length >= 48) break;
                }
                if (parsed.length >= 48) break;
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: Boolean(nextCursor) && page < 10};
        }

        case 'smk': {
            if (!config.policy.unknown) return {items: [], rejected: 0, hasMore: false};
            const q = effectiveQuery || 'landscape';
            const pageSize = 20;
            const data = await engine.fetchJson(queryUrl('https://api.smk.dk/api/v1/art/search/', {
                keys: q,
                filters: '[has_image:true],[public_domain:true]',
                rows: pageSize,
                offset: (page - 1) * pageSize,
            }), cancellable);
            const list = Array.isArray(data?.items) ? data.items : [];
            const parsed = [];
            for (const v of list) {
                try {
                    const it = parseSmkItem(src, v);
                    if (needle) it._serverMatchedQuery = true;
                    if (topicTerms.length > 0) it._serverMatchedTopics = true;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            const found = Number(data?.found);
            return {items, rejected: parsed.length - items.length, hasMore: Number.isFinite(found) ? page * pageSize < found : list.length >= pageSize};
        }

        case 'nekos_best': {
            if (!config.policy.safe || page > 4) return {items: [], rejected: 0, hasMore: false};
            const cat = src.params?.category || 'waifu';
            const data = await engine.fetchJson(queryUrl(`https://nekos.best/api/v2/${encodeURIComponent(cat)}`, {
                amount: 20,
            }), cancellable);
            const list = Array.isArray(data?.results) ? data.results : [];
            const parsed = [];
            for (const v of list) {
                try {
                    const it = parseNekosBestItem(src, v);
                    if (needle && !tokensMatch(needle, `${it.title} ${it.author}`)) continue;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: page < 4 && !needle};
        }

        case 'gelbooru': {
            if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
                return {items: [], rejected: 0, hasMore: false};
            const tags = [];
            const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult].filter(Boolean).length;
            if (classes === 1)
                tags.push(config.policy.safe ? 'rating:safe' : config.policy.sketchy ? 'rating:questionable' : 'rating:explicit');
            const qWords = config.query.trim().split(/\s+/).filter(Boolean);
            for (const w of qWords.slice(0, 2)) tags.push(w.toLowerCase());
            if (config.gallery_order === 'newest') tags.push('sort:id:desc');
            else if (src.params.host !== 'xbooru.com') tags.push('sort:score:desc');
            const pid = config.gallery_order === 'random' ? ((page - 1 + Math.floor(Math.random() * 20)) % 35) : (page - 1);
            const data = await engine.fetchJson(queryUrl(`https://${src.params.host}/index.php`, {
                page: 'dapi',
                s: 'post',
                q: 'index',
                json: 1,
                limit: 24,
                pid,
                tags: tags.join(' '),
            }), cancellable);
            const list = Array.isArray(data) ? data : (Array.isArray(data?.post) ? data.post : []);
            const parsed = [];
            for (const v of list) {
                try {
                    const it = parseGelbooruPost(src, v);
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: list.length >= 20};
        }

        case 'paheal': {
            if (!config.policy.adult) return {items: [], rejected: 0, hasMore: false};
            const params = {limit: 24, page};
            if (effectiveQuery) params.tags = effectiveQuery.split(/\s+/).slice(0, 2).join(' ');
            const xml = await engine.fetchText(queryUrl('https://rule34.paheal.net/api/danbooru/find_posts', params), 2 * 1024 * 1024, cancellable);
            const parsed = parsePahealXml(src, xml);
            for (const it of parsed) {
                if (needle) it._serverMatchedQuery = true;
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: parsed.length >= 16};
        }

        case 'philomena': {
            if (!config.policy.safe && !config.policy.sketchy && !config.policy.adult)
                return {items: [], rejected: 0, hasMore: false};
            const qParts = ['-animated', '-foalcon', '-lolicon', '-filly', '-foal', '-loli', '-shota', '-cub'];
            const classes = [config.policy.safe, config.policy.sketchy, config.policy.adult].filter(Boolean).length;
            if (classes === 1)
                qParts.push(config.policy.safe ? 'safe' : config.policy.sketchy ? 'questionable' : 'explicit');
            else if (classes === 2 && !config.policy.safe)
                qParts.push('(questionable || explicit)');
            if (effectiveQuery) qParts.push(effectiveQuery);
            if (qParts.length === 0) qParts.push('*');
            const sf = config.gallery_order === 'newest' ? 'created_at'
                : config.gallery_order === 'resolution' ? 'width'
                    : config.gallery_order === 'random' ? 'random' : 'score';
            const isV3 = src.params.api === 'v3';
            const base = isV3
                ? `https://${src.params.host}/api/v3/search/posts`
                : `https://${src.params.host}/api/v1/json/search/images`;
            const data = await engine.fetchJson(queryUrl(base, {
                q: qParts.join(', '),
                filter_id: src.params.filterId || 2,
                per_page: 24,
                page,
                sf,
                sd: 'desc',
            }), cancellable);
            const list = Array.isArray(data?.images) ? data.images : (Array.isArray(data?.posts) ? data.posts : []);
            const parsed = [];
            for (const v of list) {
                try {
                    const it = parsePhilomenaItem(src, v);
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
        }

        case 'nekos_moe': {
            if (!config.policy.safe && !config.policy.adult) return {items: [], rejected: 0, hasMore: false};
            const body = {
                limit: 24,
                skip: (page - 1) * 24,
                sort: config.gallery_order === 'newest' ? 'newest' : 'likes',
            };
            if (config.policy.adult && !config.policy.safe) body.nsfw = true;
            else if (config.policy.safe && !config.policy.adult) body.nsfw = false;
            if (effectiveQuery) body.tags = effectiveQuery.split(/\s+/).slice(0, 3);
            const data = await engine.fetchPostJson('https://nekos.moe/api/v1/images/search', body, cancellable);
            const list = Array.isArray(data?.images) ? data.images : [];
            const parsed = [];
            for (const v of list) {
                try {
                    const it = parseNekosMoeItem(src, v);
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                } catch (error) {
                    console.error('Duvar extra adapter:', error);
                }
            }
            const items = parsed.filter(w => policyAccepts(config.policy, w));
            return {items, rejected: parsed.length - items.length, hasMore: list.length >= 24};
        }

        case 'reddit': {
            const isAdultSub = Boolean(src.params?.adult);
            if (isAdultSub && !config.policy.adult && !config.policy.sketchy)
                return {items: [], rejected: 0, hasMore: false};
            if (!isAdultSub && !config.policy.safe && !config.policy.adult && !config.policy.sketchy)
                return {items: [], rejected: 0, hasMore: false};

            const sub = src.params.subreddit;
            const cursorKey = `${src.id}:${config.gallery_order}:${effectiveQuery}`;
            if (page === 1) engine._redditCursors?.delete(cursorKey);

            const token = await engine.getRedditAccessToken(cancellable);
            if (token) {
                const after = page > 1 ? (engine._redditCursors?.get(cursorKey) || '') : '';
                if (page > 1 && !after) return {items: [], rejected: 0, hasMore: false};
                let url;
                if (effectiveQuery) {
                    url = queryUrl(`https://oauth.reddit.com/r/${encodeURIComponent(sub)}/search.json`, {
                        q: effectiveQuery,
                        restrict_sr: 1,
                        sort: config.gallery_order === 'newest' ? 'new' : 'top',
                        t: 'year',
                        limit: 25,
                        raw_json: 1,
                        include_over_18: isAdultSub || config.policy.adult ? 'on' : 'off',
                        after: after || undefined,
                    });
                } else {
                    const listing = config.gallery_order === 'newest' ? 'new'
                        : (config.gallery_order === 'resolution' || config.gallery_order === 'wide') ? 'top' : 'hot';
                    url = queryUrl(`https://oauth.reddit.com/r/${encodeURIComponent(sub)}/${listing}.json`, {
                        limit: 25,
                        t: listing === 'top' ? 'month' : undefined,
                        raw_json: 1,
                        after: after || undefined,
                    });
                }
                const data = await engine.fetchJson(url, cancellable, {
                    Authorization: `Bearer ${token}`,
                    'User-Agent': REDDIT_USER_AGENT,
                });
                const children = Array.isArray(data?.data?.children) ? data.data.children : [];
                const nextAfter = String(data?.data?.after ?? '');
                if (nextAfter && engine._redditCursors) engine._redditCursors.set(cursorKey, nextAfter);
                const parsed = [];
                for (const ch of children) {
                    for (const it of parseRedditPostItems(src, ch?.data)) {
                        if (needle) it._serverMatchedQuery = true;
                        parsed.push(it);
                        if (parsed.length >= 48) break;
                    }
                    if (parsed.length >= 48) break;
                }
                const accepted = parsed.filter(w => policyAccepts(config.policy, w));
                const items = await engine.filterAliveItems(accepted, cancellable, 10, 1600);
                return {items, rejected: parsed.length - items.length, hasMore: Boolean(nextAfter)};
            }

            // Path 2: Zero-login public Reddit archive via Arctic Shift API
            const beforeTs = page > 1 ? (engine._redditCursors?.get(cursorKey) || '') : '';
            if (page > 1 && !beforeTs) return {items: [], rejected: 0, hasMore: false};
            const params = {
                subreddit: sub,
                limit: 40,
                sort: 'desc',
                before: beforeTs || undefined,
                title: effectiveQuery ? effectiveQuery.slice(0, 64) : undefined,
            };
            const url = queryUrl('https://arctic-shift.photon-reddit.com/api/posts/search', params);
            let data = null;
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    data = await engine.fetchJson(url, cancellable);
                    break;
                } catch (err) {
                    const msg = String(err?.message || '');
                    if (attempt < 1 && (msg.includes('422') || msg.includes('429')) && !cancellable?.is_cancelled()) {
                    // Gently widen the shared Arctic Shift pacing window so parallel lanes don't cascade 422s
                        engine.bumpHostBackoff('arctic-shift.photon-reddit.com', 1400);
                        await new Promise((resolve, reject) => {
                            let cid = 0;
                            let tid = 0;
                            if (tid) {
                                GLib.Source.remove(tid);
                                tid = 0;
                            }
                            tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1100, () => {
                                tid = 0;
                                if (cid && cancellable && !cancellable.is_cancelled()) {
                                    cancellable.disconnect(cid);
                                    cid = 0;
                                }
                                resolve();
                                return GLib.SOURCE_REMOVE;
                            });
                            if (cancellable) {
                                cid = cancellable.connect(() => {
                                    cid = 0;
                                    if (tid) {
                                        GLib.Source.remove(tid);
                                        tid = 0;
                                    }
                                    reject(new Error('İptal edildi'));
                                });
                            }
                        });
                        continue;
                    }
                    throw err;
                }
            }
            const posts = Array.isArray(data?.data) ? data.data : [];
            let oldestSec = 0;
            const parsed = [];
            for (const post of posts) {
                const ts = parseDateSec(post?.created_utc || post?.created);
                if (ts > 0 && (oldestSec === 0 || ts < oldestSec)) oldestSec = ts;
                for (const it of parseRedditPostItems(src, post)) {
                    if (needle) it._serverMatchedQuery = true;
                    parsed.push(it);
                    if (parsed.length >= 40) break;
                }
                if (parsed.length >= 40) break;
            }
            if (oldestSec > 0 && engine._redditCursors)
                engine._redditCursors.set(cursorKey, String(oldestSec - 1));
            const accepted = parsed.filter(w => policyAccepts(config.policy, w));
            const items = await engine.filterAliveItems(accepted, cancellable, 10, 1600);
            return {items, rejected: parsed.length - items.length, hasMore: posts.length >= 30 && oldestSec > 0};
        }

        default:
            return null;
    }
}
