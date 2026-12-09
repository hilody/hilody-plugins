load("common.js");

/**
 * Tab page script referenced by `home.js`.
 *
 * Input:  { input: string, next?: string }
 * Output: Response.success({ sections?, items?, next?: string | null })
 */
function execute(input) {
    input = input || {};
    var feed = String(input.input || "trending");
    var page = input.next ? parseInt(input.next, 10) : 1;

    var res = fetch(API_BASE + "/v1/feeds/" + encodeURIComponent(feed), {
        queries: { page: String(page) },
        timeout: 15000
    });

    if (!res.ok) {
        return Response.error("Feed request failed (" + res.status + ")", { kind: "server" });
    }

    var json = safeJsonParse(res.text());
    var rawItems = (json && Array.isArray(json.items)) ? json.items : [];
    var items = [];
    for (var i = 0; i < rawItems.length; i++) {
        var card = parseTrackCard(rawItems[i]);
        if (card) items.push(card);
    }

    return Response.success({
        sections: items.length > 0 ? [{ title: feed === "new" ? "New Releases" : "Trending", layout: "list", items: items }] : [],
        next: json && json.hasMore ? String(page + 1) : null
    });
}
