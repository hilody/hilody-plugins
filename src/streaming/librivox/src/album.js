load("common.js");

var TRACKS_PER_PAGE = 500;

function parseBookInputId(rawId) {
    var s = trimText(rawId);
    if (!s) return { type: "", value: "" };
    if (s.indexOf("book:") === 0) {
        var num = trimText(s.slice(5));
        if (/^\d+$/.test(num)) return { type: "id", value: num };
    }
    if (s.indexOf("slug:") === 0) {
        var slug = trimText(s.slice(5));
        if (slug) return { type: "slug", value: slug };
    }
    if (/^\d+$/.test(s)) return { type: "id", value: s };
    if (/^[a-z0-9][a-z0-9-]+$/i.test(s)) return { type: "slug", value: s };
    return { type: "", value: "" };
}

function buildTrackCard(section, index, bookId, bookTitle, auth, bookArt) {
    var secNum = trimText(section && section.section_number ? section.section_number : String(index + 1));
    var secKey = (section && section.id != null && /^[A-Za-z0-9_-]+$/.test(String(section.id)))
        ? String(section.id)
        : ("idx" + String(index + 1));

    var rawTitle = cleanInlineText(section && section.title ? section.title : "");
    var title = rawTitle || ("Chapter " + (secNum || String(index + 1)));
    if (title.length > 290) title = title.slice(0, 290);

    var card = {
        kind: "track",
        id: "ch:" + String(bookId) + ":" + secKey,
        title: title,
        artist: auth.artist,
        album: bookTitle,
        albums: [{ id: "book:" + String(bookId), title: bookTitle }]
    };
    if (auth.artists.length > 0) card.artists = auth.artists;
    if (bookArt) card.artworkUrl = bookArt;

    var secs = parsePlaytimeSeconds(section && section.playtime);
    if (secs > 0 && secs <= 86400) {
        card.durationMs = Math.round(secs * 1000);
    }

    // Add reader attribution in subtitle if distinct from author and book title
    if (section && Array.isArray(section.readers) && section.readers.length > 0) {
        var readerName = cleanInlineText(section.readers[0] && section.readers[0].display_name);
        if (readerName && readerName.length <= 60) {
            var readerLabel = "Read by " + readerName;
            var sub = buildSubtitle([readerLabel], auth.artist, bookTitle);
            if (sub) card.subtitle = sub;
        }
    }

    return { card: card, secKey: secKey };
}

function execute(input) {
    input = input || {};
    var parsed = parseBookInputId(input.id || "");
    if (!parsed.type) {
        return Response.error("Missing or invalid LibriVox book ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var bookId = parsed.value;
    if (parsed.type === "slug") {
        var resolved = resolveSlugToBookId(parsed.value);
        if (!resolved.ok) {
            return Response.error(resolved.error, { kind: resolved.kind, retryAfterSec: resolved.retryAfterSec });
        }
        bookId = resolved.bookId;
    }

    var url = LV_API + "/audiobooks/?id=" + encodeURIComponent(bookId) + "&format=json&extended=1";
    var res = lvFetchJson(url);
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind, retryAfterSec: res.retryAfterSec });
    }

    var books = (res.json && Array.isArray(res.json.books)) ? res.json.books : [];
    if (books.length === 0) {
        return Response.error("Audiobook not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var book = books[0];
    var bookTitle = cleanInlineText(book.title) || ("Audiobook #" + bookId);
    if (bookTitle.length > 290) bookTitle = bookTitle.slice(0, 290);
    var auth = extractBookAuthors(book);
    var bookArt = resolveBookArtwork(book);

    var sections = Array.isArray(book.sections) ? book.sections : [];
    if (sections.length === 0) {
        var trRes = fetchAudiotracks(bookId);
        if (trRes.ok && Array.isArray(trRes.sections) && trRes.sections.length > 0) {
            sections = trRes.sections;
        }
    }
    if (sections.length === 0) {
        var rssRes = fetchRssEnclosures(bookId);
        if (rssRes.ok && Array.isArray(rssRes.sections) && rssRes.sections.length > 0) {
            sections = rssRes.sections;
        }
    }

    if (sections.length === 0) {
        return Response.error("No chapters found for this audiobook", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var allTracks = [];
    var seenTrackIds = {};
    var chapterCache = {};
    for (var i = 0; i < sections.length; i++) {
        var built = buildTrackCard(sections[i], i, bookId, bookTitle, auth, bookArt);
        if (!built || !built.card || seenTrackIds[built.card.id]) continue;
        seenTrackIds[built.card.id] = true;
        allTracks.push(built.card);
        if (sections[i] && sections[i].listen_url) {
            var normUrl = normalizeArchiveUrl(sections[i].listen_url);
            if (normUrl) chapterCache[built.secKey] = normUrl;
        }
    }

    cacheBookChapters(bookId, chapterCache);

    var pageIndex = input.next ? (parseInt(input.next, 10) || 1) : 1;
    if (pageIndex < 1) pageIndex = 1;
    var start = (pageIndex - 1) * TRACKS_PER_PAGE;
    var end = start + TRACKS_PER_PAGE;
    var pageTracks = allTracks.slice(start, end);
    var nextCursor = end < allTracks.length ? String(pageIndex + 1) : null;

    if (input.next) {
        return Response.success({
            tracks: pageTracks,
            next: nextCursor
        });
    }

    var info = {
        title: bookTitle,
        artist: auth.artist,
        trackCount: allTracks.length
    };
    if (auth.artists.length > 0) info.artists = auth.artists;
    if (bookArt) info.artworkUrl = bookArt;

    var web = normalizeLibrivoxUrl(book.url_librivox);
    if (web) info.webUrl = web;

    var sub = formatBookSubtitle(book, auth.artist, bookTitle);
    if (sub) info.subtitle = sub;

    var desc = stripHtmlPlain(book.description || "");
    if (desc) info.description = desc;

    var year = parseInt(book.copyright_year, 10);
    if (year >= 1000 && year <= 9999) {
        info.year = year;
    }

    return Response.success({
        info: info,
        tracks: pageTracks,
        next: nextCursor
    });
}
