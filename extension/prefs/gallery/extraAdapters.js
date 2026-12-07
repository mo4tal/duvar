import {selectedTopicQueryTerms} from './catalog.js';
import {searchExtraPhotoFamily} from './extraAdaptersA.js';
import {searchExtraSocialFamily} from './extraAdaptersB.js';

export * from './extraParsers.js';
export * from './extraSocialParsers.js';

export async function searchExtraSource(engine, src, config, page, cancellable) {
    const needle = config.query.trim().toLowerCase();
    const topicTerms = selectedTopicQueryTerms(config.policy, 2);
    const effectiveQuery = config.query.trim() || topicTerms.join(' ');
    const ctx = {needle, topicTerms, effectiveQuery};

    const photoRes = await searchExtraPhotoFamily(engine, src, config, page, cancellable, ctx);
    if (photoRes !== null)
        return photoRes;

    const socialRes = await searchExtraSocialFamily(engine, src, config, page, cancellable, ctx);
    if (socialRes !== null)
        return socialRes;

    return {items: [], rejected: 0, hasMore: false};
}
