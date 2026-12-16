load("common.js");

function execute(input) {
    input = input || {};
    var key = trimText(input.input || "featured");
    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var params = {
        limit: PAGE_SIZE,
        offset: offset
    };

    if (key === "recent") {
        // Align to UTC day boundary so pagination across pages stays stable
        var todaySec = Math.floor(Date.now() / 86400000) * 86400;
        params.since = todaySec - (180 * 86400);
    } else if (key.indexOf("genre:") === 0) {
        params.genre = trimText(key.slice(6));
    }

    var res = fetchAudiobooks(params);
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind, retryAfterSec: res.retryAfterSec });
    }

    var books = res.books || [];
    var items = [];
    var seen = {};
    for (var i = 0; i < books.length; i++) {
        var card = bookToAlbumCard(books[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    var nextCursor = books.length >= PAGE_SIZE ? String(offset + PAGE_SIZE) : null;
    return Response.success({
        items: items,
        next: nextCursor
    });
}
