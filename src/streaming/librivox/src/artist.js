load("common.js");

var AUTHOR_PAGE_SIZE = 50;

function parseAuthorId(rawId) {
    var s = trimText(rawId);
    if (!s) return "";
    if (s.indexOf("author:") === 0) s = trimText(s.slice(7));
    return /^\d+$/.test(s) ? s : "";
}

function bookHasAuthorId(book, authorId) {
    if (!book || !Array.isArray(book.authors)) return false;
    for (var i = 0; i < book.authors.length; i++) {
        if (book.authors[i] && String(book.authors[i].id) === String(authorId)) return true;
    }
    return false;
}

function fallbackSearchAuthorBooks(authorName, authorId) {
    var url = LV_BASE + "/advanced_search"
        + "?title=&author=" + encodeURIComponent(authorName)
        + "&reader=&keywords=&genre_id=0&status=complete&project_type=either"
        + "&recorded_language=&sort_order=alpha&search_page=1&search_form=advanced";
    var res = lvFetchJson(url, {
        "X-Requested-With": "XMLHttpRequest",
        "Referer": LV_BASE + "/author/" + authorId
    });
    if (!res.ok) return [];
    var parsed = parseCatalogResultsHtml(String(res.json.results || ""));
    var matched = [];
    for (var i = 0; i < parsed.books.length; i++) {
        var b = parsed.books[i];
        var hit = false;
        if (Array.isArray(b.artists)) {
            for (var j = 0; j < b.artists.length; j++) {
                if (b.artists[j] && b.artists[j].id === ("author:" + authorId)) {
                    hit = true;
                    break;
                }
            }
        }
        if (hit) matched.push(b);
    }
    return matched.length > 0 ? matched : parsed.books;
}

function execute(input) {
    input = input || {};
    var authorId = parseAuthorId(input.id || "");
    if (!authorId) {
        return Response.error("Missing or invalid LibriVox author ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var authorRes = lvFetchJson(LV_API + "/authors/?id=" + encodeURIComponent(authorId) + "&format=json");
    if (!authorRes.ok) {
        return Response.error(authorRes.error, { kind: authorRes.kind, retryAfterSec: authorRes.retryAfterSec });
    }

    var authors = (authorRes.json && Array.isArray(authorRes.json.authors)) ? authorRes.json.authors : [];
    if (authors.length === 0) {
        return Response.error("Author not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var author = authors[0];
    var authorName = formatAuthorName(author) || "Unknown Author";
    var lastName = cleanInlineText(author.last_name || author.first_name || "");
    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var items = [];
    var seen = {};
    var hasMore = false;

    if (lastName) {
        var booksRes = fetchAudiobooks({
            author: lastName,
            limit: AUTHOR_PAGE_SIZE,
            offset: offset
        });
        if (!booksRes.ok) {
            return Response.error(booksRes.error, { kind: booksRes.kind, retryAfterSec: booksRes.retryAfterSec });
        }
        var rawBooks = booksRes.books || [];
        hasMore = rawBooks.length >= AUTHOR_PAGE_SIZE;

        for (var i = 0; i < rawBooks.length; i++) {
            if (!bookHasAuthorId(rawBooks[i], authorId)) continue;
            var card = bookToAlbumCard(rawBooks[i]);
            if (card && !seen[card.id]) {
                seen[card.id] = true;
                items.push(card);
            }
        }
    }

    if (offset === 0 && items.length === 0) {
        items = fallbackSearchAuthorBooks(authorName, authorId);
        hasMore = false;
    }

    var nextCursor = (hasMore && items.length > 0) ? String(offset + AUTHOR_PAGE_SIZE) : null;

    if (input.next) {
        return Response.success({
            sections: items.length > 0 ? [{
                title: "Audiobooks",
                layout: "list",
                items: items
            }] : [],
            next: nextCursor
        });
    }

    var info = {
        title: authorName,
        webUrl: LV_BASE + "/author/" + authorId
    };

    var dob = trimText(author.dob || "");
    var dod = trimText(author.dod || "");
    if (dob || dod) {
        var lifeSpan = (dob && dod) ? (dob + "\u2013" + dod) : (dob || dod);
        if (isSubtitleSegmentSafe(lifeSpan, authorName, authorName)) {
            info.subtitle = lifeSpan;
        }
    }

    for (var k = 0; k < items.length; k++) {
        if (items[k] && items[k].artworkUrl) {
            info.artworkUrl = items[k].artworkUrl;
            break;
        }
    }

    return Response.success({
        info: info,
        sections: items.length > 0 ? [{
            title: "Audiobooks",
            layout: "list",
            items: items
        }] : [],
        next: nextCursor
    });
}
