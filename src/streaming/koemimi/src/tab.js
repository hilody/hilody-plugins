load("common.js");

function execute(input) {
    var tab = trimText(input && input.input) || "latest";
    var page = parsePageNumber(input && input.next);
    var lang = getVoiceLang();

    var path = "";
    var isCreators = false;
    var isRanked = false;

    if (tab === "latest") {
        path = "/en?voice=" + encodeURIComponent(lang);
        if (page > 1) path += "&page=" + page;
    } else if (tab === "hot") {
        path = "/en?sort=hot&voice=" + encodeURIComponent(lang);
    } else if (tab === "best") {
        path = "/en?sort=best&voice=" + encodeURIComponent(lang);
        if (page > 1) path += "&page=" + page;
    } else if (tab === "rookie") {
        path = "/en?sort=rookie&voice=" + encodeURIComponent(lang);
        if (page > 1) path += "&page=" + page;
    } else if (tab === "rank:all" || tab === "rank:week" || tab === "rank:day") {
        var period = tab.slice(5);
        path = "/en/ranking?period=" + encodeURIComponent(period) + "&metric=plays&voice=" + encodeURIComponent(lang);
        isRanked = true;
    } else if (tab === "creators") {
        path = "/en/ranking?by=user&period=all&metric=plays&voice=" + encodeURIComponent(lang);
        isCreators = true;
        isRanked = true;
    } else {
        return Response.error("Unknown Koemimi tab: " + tab, { kind: ERROR_KIND.UNSUPPORTED });
    }

    var res = fetchHtml(path);
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind, retryAfterSec: res.retryAfterSec });
    }

    var items;
    if (isCreators) {
        var userListHtml = extractOlByTestId(res.html, "user-rank-list");
        items = parseUserRankList(userListHtml);
    } else {
        var clipListHtml = extractOlByTestId(res.html, "clip-list");
        items = parseClipList(clipListHtml);
    }

    var next = null;
    if (!isRanked && tab !== "hot") {
        var nextPage = extractNextPage(res.html);
        if (nextPage && parseInt(nextPage, 10) > page) {
            next = nextPage;
        }
    }

    var out = { items: items, next: next };
    if (isRanked) out.rank = true;
    return Response.success(out);
}
