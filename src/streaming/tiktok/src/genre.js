load("common.js");

/**
 * TikTok Explore categories / genres.
 *
 * Input:  {} -> returns list of genre descriptors
 *         { input: categoryId, next?: cursor } -> returns tracks for that category
 */
function execute(input) {
    input = input || {};
    var categoryId = trimText(input.input || "");

    if (categoryId) {
        var cursor = input.next ? parseInt(input.next, 10) : 0;
        if (!isFinite(cursor) || cursor < 0) cursor = 0;

        var feed = fetchExploreFeed(categoryId, 12, cursor);
        if (!feed.ok) {
            return Response.error(feed.error, { kind: feed.kind });
        }
        return Response.success({
            sections: feed.cards.length > 0 ? [{
                title: getCategoryTitle(categoryId),
                layout: "list",
                items: feed.cards
            }] : [],
            next: feed.next
        });
    }

    var genres = [];
    for (var i = 0; i < TT_EXPLORE_CATEGORIES.length; i++) {
        var cat = TT_EXPLORE_CATEGORIES[i];
        genres.push({
            title: cat.title,
            group: cat.group,
            input: cat.id,
            script: "genre.js"
        });
    }
    return Response.success(genres);
}
