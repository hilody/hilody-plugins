load("common.js");

/**
 * Search audio items.
 *
 * Input:  { query: string, next?: string, filter?: string }
 * Output: Response.success({ filters?: [...], sections: [...], next?: string | null })
 */
function execute(input) {
    input = input || {};
    var query = String(input.query || "").trim();
    if (!query) {
        return Response.success({ sections: [], next: null });
    }

    var page = input.next ? parseInt(input.next, 10) : 1;
    var res = fetch(API_BASE + "/v1/search", {
        queries: { q: query, page: String(page) },
        timeout: 15000
    });

    if (res.status === 429) {
        return Response.error("Rate limited", { kind: "rateLimited" });
    }
    if (!res.ok) {
        return Response.error("Search failed (" + res.status + ")", { kind: "server" });
    }

    var json = safeJsonParse(res.text());
    var rawItems = (json && Array.isArray(json.items)) ? json.items : [];
    var items = [];
    for (var i = 0; i < rawItems.length; i++) {
        var card = parseTrackCard(rawItems[i]);
        if (card) items.push(card);
    }

    return Response.success({
        sections: items.length > 0 ? [{ title: "Tracks", layout: "list", items: items }] : [],
        next: json && json.hasMore ? String(page + 1) : null
    });
}
