import {parseDimension, Rating} from './model.js';
import {sha256Hex} from './store.js';
import {
    MAX_MULTI_IMAGES_PER_POST, isImageHttps, makeItem, parseDateSec,
    protectExtraItem, stripHtml, validateHttps, xmlAttr,
} from './extraParsers.js';

export function parseDanbooruPost(src, v) {
    if (v?.is_deleted || v?.is_banned || v?.is_pending) throw new Error('Kullanılamayan kayıt');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const r = String(v?.rating ?? '').toLowerCase();
    const rating = r === 'g' ? Rating.SAFE
        : (r === 's' || r === 'q') ? Rating.SKETCHY
            : r === 'e' ? Rating.ADULT : Rating.UNKNOWN;
    const image = String(v?.file_url ?? '');
    const preview = String(v?.large_file_url ?? image);
    const thumb = String(v?.preview_file_url ?? preview);
    if (!isImageHttps(image) || !isImageHttps(thumb)) throw new Error('Desteklenmeyen dosya');
    const item = makeItem(src.id, `danbooru:${id}`, {
        title: `Danbooru · ${id}`,
        thumbnail: thumb,
        preview_url: isImageHttps(preview) ? preview : image,
        image,
        landing: `https://${src.params.host}/posts/${id}`,
        rating,
        tags: String(v?.tag_string ?? '').split(/\s+/).filter(Boolean).slice(0, 256),
        width: parseDimension(v?.image_width),
        height: parseDimension(v?.image_height),
        author: String(v?.tag_string_artist ?? ''),
        created_at: parseDateSec(v?.created_at),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseE621Post(src, v) {
    if (v?.flags?.deleted || v?.flags?.banned) throw new Error('Silinmiş kayıt');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const orig = v?.files?.original || v?.file || {};
    const samp = v?.files?.sample || v?.sample || {};
    const prev = v?.files?.preview || v?.preview || {};
    const image = String(orig.url ?? '');
    const preview = String(samp.jpg ?? samp.url ?? image);
    const thumb = String(prev.jpg ?? prev.url ?? preview);
    if (!isImageHttps(image) || !isImageHttps(thumb)) throw new Error('Desteklenmeyen dosya');
    const r = String(v?.rating ?? '').toLowerCase();
    const rating = r === 's' ? Rating.SAFE : r === 'q' ? Rating.SKETCHY : r === 'e' ? Rating.ADULT : Rating.UNKNOWN;
    const rawTags = v?.tags;
    const tags = Array.isArray(rawTags)
        ? rawTags.map(String).slice(0, 256)
        : [
            ...(rawTags?.general || []),
            ...(rawTags?.species || []),
            ...(rawTags?.character || []),
            ...(rawTags?.artist || []),
        ].map(String).slice(0, 256);
    const author = Array.isArray(rawTags?.artist)
        ? rawTags.artist.join(', ')
        : String(v?.uploader_name ?? '');
    const item = makeItem(src.id, `e621:${id}`, {
        title: `e621 · ${id}`,
        thumbnail: thumb,
        preview_url: isImageHttps(preview) ? preview : image,
        image,
        landing: `https://${src.params.host}/posts/${id}`,
        rating,
        tags,
        width: parseDimension(orig.width),
        height: parseDimension(orig.height),
        author,
        created_at: parseDateSec(v?.created_at),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseGelbooruPost(src, v) {
    if (v?.status === 'deleted' || v?.is_deleted === true) throw new Error('Silinmiş kayıt');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const {host, imgBase} = src.params;
    const dir = String(v?.directory ?? '').trim();
    const imgName = String(v?.image ?? '').trim();
    const baseName = imgName.replace(/\.[^.]+$/, '');
    const image = String(v?.file_url ?? '') || (dir && imgName ? `${imgBase}/images/${dir}/${imgName}` : '');
    const thumb = String(v?.preview_url ?? '') || (dir && baseName ? `https://${host}/thumbnails/${dir}/thumbnail_${baseName}.jpg` : image);
    const sample = String(v?.sample_url ?? '') || image;
    if (!isImageHttps(image) || !isImageHttps(thumb)) throw new Error('Desteklenmeyen görsel');
    const r = String(v?.rating ?? '').toLowerCase();
    const rating = (r === 'safe' || r === 'general' || r === 's' || r === 'g') ? Rating.SAFE
        : (r === 'questionable' || r === 'sensitive' || r === 'q') ? Rating.SKETCHY
            : (r === 'explicit' || r === 'e') ? Rating.ADULT : Rating.ADULT;
    const item = makeItem(src.id, `${src.key}:${id}`, {
        title: `${src.label} · ${id}`,
        thumbnail: thumb,
        preview_url: isImageHttps(sample) ? sample : image,
        image,
        landing: `https://${host}/index.php?page=post&s=view&id=${id}`,
        rating,
        tags: String(v?.tags ?? '').split(/\s+/).filter(Boolean).slice(0, 256),
        width: parseDimension(v?.width),
        height: parseDimension(v?.height),
        author: String(v?.owner ?? ''),
        created_at: parseDateSec(v?.change),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parsePahealXml(src, xmlText) {
    const out = [];
    const tags = xmlText.match(/<post\b[^>]*>/gi) || [];
    for (const tag of tags.slice(0, 32)) {
        const id = xmlAttr(tag, 'id');
        const image = xmlAttr(tag, 'file_url');
        const thumb = xmlAttr(tag, 'preview_url') || image;
        const fname = xmlAttr(tag, 'file_name').toLowerCase();
        if (!id || !image || /\.(mp4|webm|gif|swf)$/.test(fname)) continue;
        try {
            validateHttps(image);
            validateHttps(thumb);
        } catch { continue; }
        const item = makeItem(src.id, `paheal:${id}`, {
            title: `Rule34 Paheal · ${id}`,
            thumbnail: thumb,
            preview_url: image,
            image,
            landing: `https://rule34.paheal.net/post/view/${id}`,
            rating: Rating.ADULT,
            tags: xmlAttr(tag, 'tags').split(/\s+/).filter(Boolean).slice(0, 256),
            width: parseDimension(xmlAttr(tag, 'width')),
            height: parseDimension(xmlAttr(tag, 'height')),
            author: xmlAttr(tag, 'author'),
            created_at: parseDateSec(xmlAttr(tag, 'date')),
        });
        if (protectExtraItem(item)) out.push(item);
    }
    return out;
}

export function parsePhilomenaItem(src, v) {
    if (v?.deletion_reason || v?.hidden_from_users || v?.duplicate_of) throw new Error('Silinmiş veya gizli kayıt');
    const id = Number(v?.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const abs = u => {
        const s = String(u ?? '').trim();
        if (!s) return '';
        if (s.startsWith('//')) return `https:${s}`;
        if (s.startsWith('/')) return `https://${src.params.host}${s}`;
        return s;
    };
    const reps = v?.representations || {};
    const image = abs(reps.full ?? v?.view_url ?? '');
    const preview = abs(reps.large ?? reps.medium ?? image);
    const thumb = abs(reps.small ?? reps.thumb ?? preview);
    if (!isImageHttps(image) || !isImageHttps(thumb)) throw new Error('Desteklenmeyen dosya');
    const tagList = Array.isArray(v?.tags) ? v.tags.map(t => String(t).toLowerCase()) : [];
    const tagSet = new Set(tagList);
    const rating = tagSet.has('explicit') ? Rating.ADULT
        : (tagSet.has('questionable') || tagSet.has('suggestive')) ? Rating.SKETCHY
            : tagSet.has('safe') ? Rating.SAFE : Rating.SKETCHY;
    const item = makeItem(src.id, `${src.key}:${id}`, {
        title: `${src.label} · ${id}`,
        thumbnail: thumb,
        preview_url: isImageHttps(preview) ? preview : image,
        image,
        landing: `https://${src.params.host}/images/${id}`,
        rating,
        tags: tagList.slice(0, 256),
        width: parseDimension(v?.width),
        height: parseDimension(v?.height),
        author: String(v?.uploader ?? ''),
        created_at: parseDateSec(v?.created_at || v?.first_seen_at),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseEShuushuuItem(src, v) {
    const id = Number(v?.image_id);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Geçersiz kimlik');
    const image = String(v?.url ?? '');
    const preview = String(v?.large_url ?? v?.medium_url ?? image);
    const thumb = String(v?.medium_url ?? v?.thumbnail_url ?? image);
    if (!image.startsWith('https://') || !thumb.startsWith('https://')) throw new Error('URL eksik');
    validateHttps(image);
    validateHttps(thumb);
    return makeItem(src.id, `eshuushuu:${id}`, {
        title: String(v?.caption || `E-Shuushuu · ${id}`).trim(),
        thumbnail: thumb,
        preview_url: preview.startsWith('https://') ? preview : image,
        image,
        landing: `https://e-shuushuu.net/image/${id}/`,
        rating: Rating.SAFE,
        tags: ['anime', 'illustration', 'sfw'],
        width: parseDimension(v?.width),
        height: parseDimension(v?.height),
        author: String(v?.user?.username ?? ''),
        created_at: parseDateSec(v?.submitted_on),
    });
}

export function parseNekosMoeItem(src, v) {
    const id = String(v?.id ?? '').trim();
    if (!id) throw new Error('Geçersiz kimlik');
    const image = `https://nekos.moe/image/${id}`;
    const thumb = `https://nekos.moe/thumbnail/${id}`;
    const item = makeItem(src.id, `nekosmoe:${id}`, {
        title: v?.artist ? `Nekos.moe · ${v.artist}` : `Nekos.moe · ${id}`,
        thumbnail: thumb,
        preview_url: image,
        image,
        landing: `https://nekos.moe/post/${id}`,
        rating: v?.nsfw ? Rating.ADULT : Rating.SAFE,
        tags: Array.isArray(v?.tags) ? v.tags.map(String).slice(0, 128) : [],
        author: String(v?.artist ?? v?.uploader?.username ?? ''),
        created_at: parseDateSec(v?.createdAt),
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseNekosBestItem(src, v) {
    const image = String(v?.url ?? '').trim();
    if (!isImageHttps(image)) throw new Error('Geçersiz görsel URL');
    const idPart = image.split('/').pop()?.replace(/\.[^.]+$/, '') || sha256Hex(image).slice(0, 14);
    const artist = String(v?.artist_name ?? '').trim();
    const landing = String(v?.source_url ?? v?.artist_href ?? '');
    const item = makeItem(src.id, `nekosbest:${idPart}`, {
        title: artist ? `Nekos.best · ${artist}` : `Nekos.best · ${idPart.slice(0, 8)}`,
        thumbnail: image,
        preview_url: image,
        image,
        landing: landing.startsWith('https://') ? landing : '',
        rating: Rating.SAFE,
        tags: ['anime', 'illustration', 'sfw', src.params?.category || 'waifu'],
        width: parseDimension(v?.dimensions?.width),
        height: parseDimension(v?.dimensions?.height),
        author: artist,
        license: 'Nekos.best · sanatçı telif hakkı',
    });
    if (!protectExtraItem(item)) throw new Error('Engellenen içerik');
    return item;
}

export function parseBlueskyFeedItems(src, entry) {
    const post = entry?.post;
    if (!post) return [];
    const emb = post.embed || {};
    const imgs = (Array.isArray(emb.images) ? emb.images
        : (Array.isArray(emb.media?.images) ? emb.media.images : [])).slice(0, MAX_MULTI_IMAGES_PER_POST);
    if (imgs.length === 0) return [];

    const labels = (Array.isArray(post.labels) ? post.labels : [])
        .map(l => String(l?.val ?? '').toLowerCase());
    const hasAdultLabel = labels.some(l => l === 'porn' || l === 'sexual' || l === 'nudity' || l === 'nsfw' || l === 'graphic-media');
    const hasSuggestiveLabel = labels.some(l => l === 'suggestive' || l === 'mild');
    const isAdultFeed = Boolean(src.params?.adult);
    if (!isAdultFeed && hasAdultLabel) return [];

    const rating = isAdultFeed ? Rating.ADULT
        : hasAdultLabel ? Rating.ADULT
            : hasSuggestiveLabel ? Rating.SKETCHY
                : Rating.SAFE;

    const text = stripHtml(String(post.record?.text ?? '')).trim();
    const hashtags = [...text.matchAll(/#([A-Za-z0-9_\u00c0-\u024f]{2,32})/g)].map(m => m[1].toLowerCase());
    const handle = String(post.author?.handle ?? '').trim();
    const rkey = String(post.uri ?? '').split('/').pop() || sha256Hex(String(imgs[0]?.fullsize ?? '')).slice(0, 12);
    const landing = handle && rkey ? `https://bsky.app/profile/${handle}/post/${rkey}` : '';
    const total = imgs.length;
    const out = [];
    for (let i = 0; i < total; i++) {
        const imgObj = imgs[i];
        const image = String(imgObj?.fullsize ?? '').trim();
        const thumb = String(imgObj?.thumb ?? image).trim();
        try {
            validateHttps(image);
            validateHttps(thumb);
        } catch { continue; }
        const alt = stripHtml(String(imgObj?.alt ?? '')).trim();
        const baseTitle = (alt || text || `${src.label} · ${rkey}`).slice(0, 132);
        const title = total > 1 ? `${baseTitle} (${i + 1}/${total})` : baseTitle;
        const item = makeItem(src.id, i === 0 ? `bsky:${src.key}:${rkey}` : `bsky:${src.key}:${rkey}#${i + 1}`, {
            title,
            thumbnail: thumb,
            preview_url: image,
            image,
            landing,
            rating,
            tags: [...new Set([...hashtags, 'bluesky', ...(isAdultFeed ? ['nsfw', 'art'] : ['photography'])])].slice(0, 24),
            width: parseDimension(imgObj?.aspectRatio?.width),
            height: parseDimension(imgObj?.aspectRatio?.height),
            author: String(post.author?.displayName || (handle ? `@${handle}` : '')),
            license: 'Bluesky · yaratıcı telif hakkı',
            created_at: parseDateSec(post.record?.createdAt || post.indexedAt),
        });
        if (protectExtraItem(item)) out.push(item);
    }
    return out;
}

export function parseBlueskyFeedPost(src, entry) {
    const list = parseBlueskyFeedItems(src, entry);
    if (list.length === 0) throw new Error('Görsel eki yok');
    return list[0];
}

export function parseSmkItem(src, v) {
    const objNo = String(v?.object_number ?? '').trim();
    if (!objNo) throw new Error('Geçersiz kimlik');
    const iiif = String(v?.image_iiif_id ?? '').trim();
    const thumb = String(v?.image_thumbnail ?? '').trim() || (iiif ? `${iiif}/full/!800,800/0/default.jpg` : '');
    const preview = iiif ? `${iiif}/full/!1920,1920/0/default.jpg` : thumb;
    const image = iiif ? `${iiif}/full/!2560,2560/0/default.jpg` : String(v?.image_native ?? thumb);
    if (!thumb || !image) throw new Error('Görsel eksik');
    validateHttps(thumb);
    validateHttps(image);
    const titleObj = Array.isArray(v?.titles)
        ? (v.titles.find(t => t?.language === 'engelsk') || v.titles[0])
        : null;
    const title = String(titleObj?.title ?? `SMK · ${objNo}`).trim();
    const artist = Array.isArray(v?.artist) ? v.artist.filter(Boolean).join(', ') : '';
    const tags = [
        ...(Array.isArray(v?.techniques) ? v.techniques : []),
        ...(Array.isArray(v?.object_names) ? v.object_names.map(x => x?.name || x) : []),
        'museum', 'cc0', 'art',
    ].map(s => String(s ?? '').trim()).filter(Boolean);
    return makeItem('SMK', `smk:${objNo}`, {
        title,
        thumbnail: thumb,
        preview_url: preview.startsWith('https://') ? preview : image,
        image,
        landing: String(v?.frontend_url || `https://open.smk.dk/artwork/image/${encodeURIComponent(objNo)}`),
        rating: Rating.UNKNOWN,
        tags: [...new Set(tags)].slice(0, 24),
        width: parseDimension(v?.image_width),
        height: parseDimension(v?.image_height),
        author: artist,
        license: 'CC0 · SMK National Gallery of Denmark',
        created_at: parseDateSec(v?.production_date?.[0]?.start),
    });
}

export function parseRedditPostItems(src, post) {
    if (!post || post.removed_by_category || post.removed_by || post.banned_by || post.is_video || post.stickied)
        return [];
    const stxt = String(post.selftext ?? '').trim().toLowerCase();
    if (stxt === '[deleted]' || stxt === '[removed]')
        return [];
    if (post.author === '[deleted]' && Number(post.score ?? 0) <= 1)
        return [];
    const id = String(post.id ?? '').trim();
    if (!id) return [];

    const rawUrl = String(post.url_overridden_by_dest || post.url || '').trim().replace(/&amp;/g, '&');
    if (/^https?:\/\/(?:v\.redd\.it|(?:www\.)?(?:gfycat|redgifs)\.com)\//i.test(rawUrl))
        return [];
    const isAdult = Boolean(src.params?.adult) || Boolean(post.over_18);
    // Imgur permanently deleted all NSFW & anonymous images in May 2023 (redirects to 161x81 removed.png)
    if (isAdult && /^https?:\/\/(?:[a-z0-9-]+\.)?imgur\.com\//i.test(rawUrl))
        return [];

    const baseTitle = stripHtml(String(post.title ?? '')).trim() || `r/${src.params.subreddit} · ${id}`;
    const titleDimMatch = baseTitle.match(/[\[(]?\s*(\d{3,5})\s*[x×]\s*(\d{3,5})\s*[\])]?/i);
    const titleW = titleDimMatch ? parseDimension(titleDimMatch[1]) : 0;
    const titleH = titleDimMatch ? parseDimension(titleDimMatch[2]) : 0;
    const flair = stripHtml(String(post.link_flair_text ?? '')).trim().toLowerCase();
    const tags = [
        String(post.subreddit || src.params.subreddit || '').toLowerCase(),
        ...(flair ? [flair] : []),
        ...(isAdult ? ['nsfw', 'reddit'] : ['wallpaper', 'reddit']),
    ].filter(Boolean);
    const perm = String(post.permalink ?? '');
    const landing = perm.startsWith('/') ? `https://www.reddit.com${perm}` : `https://www.reddit.com/r/${src.params.subreddit}/comments/${id}/`;
    const author = post.author && post.author !== '[deleted]' ? `u/${post.author}` : '';
    const createdAt = parseDateSec(post.created_utc || post.created);

    const slides = [];
    if (isImageHttps(rawUrl)) {
        let previewUrl = '';
        let thumb = '';
        let width = 0;
        let height = 0;
        const prevImg = post?.preview?.images?.[0];
        if (prevImg?.source) {
            width = parseDimension(prevImg.source.width);
            height = parseDimension(prevImg.source.height);
            if (prevImg.source.url) {
                const u = String(prevImg.source.url).replace(/&amp;/g, '&');
                if (u.startsWith('https://')) previewUrl = u;
            }
        }
        if (Array.isArray(prevImg?.resolutions) && prevImg.resolutions.length > 0) {
            const pick = prevImg.resolutions.find(r => (r.width || 0) >= 320 && (r.width || 0) <= 640) ||
                prevImg.resolutions[prevImg.resolutions.length - 1];
            if (pick?.url) {
                const u = String(pick.url).replace(/&amp;/g, '&');
                if (u.startsWith('https://')) thumb = u;
            }
            if (!previewUrl) {
                const hi = prevImg.resolutions[prevImg.resolutions.length - 1];
                if (hi?.url) {
                    const u = String(hi.url).replace(/&amp;/g, '&');
                    if (u.startsWith('https://')) previewUrl = u;
                }
            }
        }
        slides.push({
            image: rawUrl,
            previewUrl: previewUrl || rawUrl,
            thumb: thumb || previewUrl || rawUrl,
            width: width || titleW,
            height: height || titleH,
            caption: '',
        });
    } else if (post.is_gallery && post.media_metadata && typeof post.media_metadata === 'object') {
        const galleryItems = Array.isArray(post?.gallery_data?.items)
            ? post.gallery_data.items.filter(x => x?.media_id)
            : Object.keys(post.media_metadata).map(media_id => ({media_id}));
        for (const gItem of galleryItems) {
            if (slides.length >= MAX_MULTI_IMAGES_PER_POST) break;
            const mid = gItem.media_id;
            const meta = post.media_metadata[mid];
            if (!meta || meta.status !== 'valid' || meta.e !== 'Image') continue;
            const mime = String(meta.m || 'image/jpeg').toLowerCase();
            const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
            const cand = meta?.s?.u ? String(meta.s.u).replace(/&amp;/g, '&') : `https://i.redd.it/${mid}.${ext}`;
            if (!cand.startsWith('https://')) continue;
            const image = cand.includes('preview.redd.it') ? `https://i.redd.it/${mid}.${ext}` : cand;
            let previewUrl = cand.includes('preview.redd.it') ? cand : '';
            let thumb = '';
            const width = parseDimension(meta?.s?.x) || titleW;
            const height = parseDimension(meta?.s?.y) || titleH;
            if (Array.isArray(meta.p) && meta.p.length > 0) {
                const pick = meta.p.find(p => (p.x || 0) >= 320 && (p.x || 0) <= 640) || meta.p[meta.p.length - 1];
                if (pick?.u) thumb = String(pick.u).replace(/&amp;/g, '&');
                const hi = meta.p[meta.p.length - 1];
                if (!previewUrl && hi?.u) previewUrl = String(hi.u).replace(/&amp;/g, '&');
            }
            slides.push({
                image,
                previewUrl: previewUrl || image,
                thumb: thumb || previewUrl || image,
                width,
                height,
                caption: stripHtml(String(gItem.caption ?? '')).trim().slice(0, 60),
            });
        }
    }

    const total = slides.length;
    const out = [];
    for (let i = 0; i < total; i++) {
        const s = slides[i];
        try {
            validateHttps(s.image);
            validateHttps(s.thumb);
            validateHttps(s.previewUrl);
        } catch { continue; }
        const labelBase = s.caption ? `${baseTitle} · ${s.caption}` : baseTitle;
        const title = total > 1 ? `${labelBase} (${i + 1}/${total})` : baseTitle;
        const item = makeItem(src.id,
            i === 0 ? `reddit:${src.params.subreddit.toLowerCase()}:${id}` : `reddit:${src.params.subreddit.toLowerCase()}:${id}#${i + 1}`, {
                title,
                thumbnail: s.thumb,
                preview_url: s.previewUrl,
                image: s.image,
                landing,
                rating: isAdult ? Rating.ADULT : Rating.SAFE,
                tags: [...new Set(tags)].slice(0, 24),
                width: s.width,
                height: s.height,
                author,
                license: `Reddit · r/${src.params.subreddit}`,
                created_at: createdAt,
            });
        if (protectExtraItem(item)) out.push(item);
    }
    return out;
}

export function parseRedditPost(src, post) {
    const list = parseRedditPostItems(src, post);
    if (list.length === 0) throw new Error('Doğrudan görsel yok');
    return list[0];
}

// GITHUB TREE DISK CACHE (7-day TTL, zero API spam)
