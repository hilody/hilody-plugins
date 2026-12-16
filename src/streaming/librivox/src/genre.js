load("common.js");

function execute(input) {
    input = input || {};
    var genreName = trimText(input.input || "");

    if (!genreName) {
        var out = [];
        for (var g = 0; g < LV_GENRES.length; g++) {
            out.push({
                title: LV_GENRES[g].title,
                input: LV_GENRES[g].input,
                group: LV_GENRES[g].group,
                script: "genre.js"
            });
        }
        return Response.success(out);
    }

    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var res = fetchAudiobooks({
        genre: genreName,
        limit: PAGE_SIZE,
        offset: offset
    });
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
