load("common.js");

function resolveBookById(bookId) {
    var res = fetchAudiobooks({ id: bookId });
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind, retryAfterSec: res.retryAfterSec });
    }
    if (!res.books || res.books.length === 0) {
        return Response.error("LibriVox audiobook not found", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var card = bookToAlbumCard(res.books[0]);
    if (!card) {
        return Response.error("Invalid LibriVox audiobook metadata", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    return Response.success(card);
}

function resolveAuthorById(authorId) {
    var res = lvFetchJson(LV_API + "/authors/?id=" + encodeURIComponent(authorId) + "&format=json");
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind, retryAfterSec: res.retryAfterSec });
    }
    var authors = (res.json && Array.isArray(res.json.authors)) ? res.json.authors : [];
    if (authors.length === 0) {
        return Response.error("LibriVox author not found", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var a = authors[0];
    var name = formatAuthorName(a) || "Unknown Author";
    var card = {
        kind: "artist",
        id: "author:" + String(authorId),
        title: name,
        webUrl: LV_BASE + "/author/" + String(authorId)
    };
    var dob = trimText(a.dob || "");
    var dod = trimText(a.dod || "");
    if (dob || dod) {
        var span = (dob && dod) ? (dob + "\u2013" + dod) : (dob || dod);
        if (isSubtitleSegmentSafe(span, name, name)) card.subtitle = span;
    }
    return Response.success(card);
}

function execute(input) {
    input = input || {};
    var rawUrl = trimText(typeof input === "string" ? input : (input.url || ""));
    if (!rawUrl) {
        return Response.error("Missing LibriVox URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // 1. RSS link: https://librivox.org/rss/<id>
    var rssMatch = rawUrl.match(/^https?:\/\/(?:www\.)?librivox\.org\/rss\/(\d+)\/?(?:[?#].*)?$/i);
    if (rssMatch && rssMatch[1]) {
        return resolveBookById(rssMatch[1]);
    }

    // 2. Author link: https://librivox.org/author/<id>
    var authorMatch = rawUrl.match(/^https?:\/\/(?:www\.)?librivox\.org\/author\/(\d+)\/?(?:[?#].*)?$/i);
    if (authorMatch && authorMatch[1]) {
        return resolveAuthorById(authorMatch[1]);
    }

    // 3. Book page link: https://librivox.org/<slug>/
    var slugMatch = rawUrl.match(/^https?:\/\/(?:www\.)?librivox\.org\/([a-z0-9][a-z0-9-]+)\/?(?:[?#].*)?$/i);
    if (slugMatch && slugMatch[1]) {
        var slug = slugMatch[1];
        if (/^(?:search|pages|api|reader|group|keywords)$/i.test(slug)) {
            return Response.error("Unsupported LibriVox page URL", { kind: ERROR_KIND.UNSUPPORTED });
        }
        var resolved = resolveSlugToBookId(slug);
        if (!resolved.ok) {
            return Response.error(resolved.error, { kind: resolved.kind, retryAfterSec: resolved.retryAfterSec });
        }
        return resolveBookById(resolved.bookId);
    }

    return Response.error("Unsupported LibriVox URL", { kind: ERROR_KIND.UNSUPPORTED });
}
