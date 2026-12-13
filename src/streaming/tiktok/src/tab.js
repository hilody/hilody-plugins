load("common.js");

/**
 * Paginated Explore feed tab for TikTok.
 *
 * Input:  { input: string (categoryType), next?: string (cursor) }
 * Output: Response.success({ sections: [...], next: string | null })
 */
function execute(input) {
    input = input || {};
    var categoryId = trimText(input.input || "119") || "119";
    var cursor = input.next ? parseInt(input.next, 10) : 0;
    if (!isFinite(cursor) || cursor < 0) cursor = 0;

    var feed = fetchExploreFeed(categoryId, 12, cursor);
    if (!feed.ok) {
        return Response.error(feed.error, { kind: feed.kind });
    }

    var title = getCategoryTitle(categoryId);
    return Response.success({
        sections: feed.cards.length > 0 ? [{ title: title, layout: "list", items: feed.cards }] : [],
        next: feed.next
    });
}
