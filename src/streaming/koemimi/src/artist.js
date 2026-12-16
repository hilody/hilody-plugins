load("common.js");

function execute(input) {
    var userId = extractUserId(input && input.id);
    if (!userId) {
        return Response.error("Invalid Koemimi creator ID", { kind: ERROR_KIND.UNSUPPORTED });
    }

    var isFirstPage = !(input && input.next);
    var page = parsePageNumber(input && input.next);
    var path = "/en/u/" + encodeURIComponent(userId);
    if (page > 1) path += "?page=" + page;

    var res = fetchHtml(path);
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind, retryAfterSec: res.retryAfterSec });
    }

    var parsed = parseUserPage(res.html, userId, isFirstPage);
    if (!parsed.found) {
        return Response.error("Koemimi creator not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var next = null;
    if (parsed.next && parseInt(parsed.next, 10) > page) {
        next = parsed.next;
    }

    if (!isFirstPage) {
        return Response.success({
            tracks: parsed.tracks,
            next: next
        });
    }

    return Response.success({
        info: parsed.info,
        tracks: parsed.tracks,
        next: next
    });
}
