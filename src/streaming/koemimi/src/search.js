load("common.js");

function execute(input) {
    var query = trimText(input && input.query);
    if (!query) {
        return Response.success({ items: [], filters: SEARCH_FILTERS, next: null });
    }

    var filter = trimText(input && input.filter);
    var page = parsePageNumber(input && input.next);
    var lang = getVoiceLang();

    var path = "/en/search?q=" + encodeURIComponent(query) + "&voice=" + encodeURIComponent(lang);
    if (filter.indexOf("cat:") === 0) {
        var cat = filter.slice(4);
        if (ALLOWED_CATEGORIES[cat]) {
            path += "&category=" + encodeURIComponent(cat);
        }
    }
    if (page > 1) {
        path += "&page=" + page;
    }

    var res = fetchHtml(path);
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind, retryAfterSec: res.retryAfterSec });
    }

    var clipListHtml = extractOlByTestId(res.html, "clip-list");
    var items = parseClipList(clipListHtml);
    var next = null;
    var nextPage = extractNextPage(res.html);
    if (nextPage && parseInt(nextPage, 10) > page) {
        next = nextPage;
    }

    return Response.success({
        items: items,
        filters: SEARCH_FILTERS,
        next: next
    });
}
