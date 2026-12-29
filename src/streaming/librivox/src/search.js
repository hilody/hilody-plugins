load("common.js");

var SEARCH_FILTERS = [
    { title: "Titles", input: "titles", kind: "album" },
    { title: "Authors", input: "authors", kind: "artist" }
];

function advancedSearch(titleQuery, authorQuery, page) {
    var url = LV_BASE + "/advanced_search"
        + "?title=" + encodeURIComponent(titleQuery || "")
        + "&author=" + encodeURIComponent(authorQuery || "")
        + "&reader=&keywords=&genre_id=0&status=complete&project_type=either"
        + "&recorded_language=&sort_order=alpha"
        + "&search_page=" + encodeURIComponent(String(page || 1))
        + "&search_form=advanced";

    var res = lvFetchJson(url, {
        "X-Requested-With": "XMLHttpRequest",
        "Referer": LV_BASE + "/search"
    });
    if (!res.ok) return res;

    var html = String(res.json.results || "");
    var pagination = String(res.json.pagination || "");
    var parsed = parseCatalogResultsHtml(html);
    var nextPage = (page || 1) + 1;
    var hasNext = new RegExp('data-page_number=["\']' + nextPage + '["\']').test(pagination);
    return {
        ok: true,
        books: parsed.books,
        authors: parsed.authors,
        hasNext: hasNext
    };
}

function fallbackTitleApiSearch(query, offset) {
    var res = fetchAudiobooks({
        title: "^" + query,
        limit: PAGE_SIZE,
        offset: offset || 0
    });
    if (!res.ok) return res;
    var items = [];
    var seen = {};
    for (var i = 0; i < res.books.length; i++) {
        var card = bookToAlbumCard(res.books[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return { ok: true, books: items, hasNext: res.books.length >= PAGE_SIZE };
}

function fallbackAuthorApiSearch(query) {
    var tokens = trimText(query).split(" ");
    var lastWord = tokens[tokens.length - 1] || query;
    var res = fetchAudiobooks({
        author: lastWord,
        limit: PAGE_SIZE,
        offset: 0
    });
    if (!res.ok) return res;

    var qLower = query.toLowerCase();
    var authors = [];
    var seenAuthors = {};
    var books = [];
    var seenBooks = {};

    for (var i = 0; i < res.books.length; i++) {
        var b = res.books[i];
        var card = bookToAlbumCard(b);
        if (card && !seenBooks[card.id]) {
            seenBooks[card.id] = true;
            books.push(card);
        }
        var rawAuthors = Array.isArray(b.authors) ? b.authors : [];
        for (var j = 0; j < rawAuthors.length; j++) {
            var a = rawAuthors[j];
            if (!a || !a.id || !/^\d+$/.test(String(a.id))) continue;
            var name = formatAuthorName(a);
            if (!name) continue;
            if (name.toLowerCase().indexOf(qLower) === -1 && String(a.last_name || "").toLowerCase().indexOf(lastWord.toLowerCase()) === -1) {
                continue;
            }
            var aid = "author:" + String(a.id);
            if (seenAuthors[aid]) continue;
            seenAuthors[aid] = true;
            var aCard = {
                kind: "artist",
                id: aid,
                title: name,
                webUrl: LV_BASE + "/author/" + String(a.id)
            };
            var dob = trimText(a.dob || "");
            var dod = trimText(a.dod || "");
            if (dob || dod) {
                var span = (dob && dod) ? (dob + "\u2013" + dod) : (dob || dod);
                if (isSubtitleSegmentSafe(span, name, name)) aCard.subtitle = span;
            }
            if (card && card.artworkUrl) aCard.artworkUrl = card.artworkUrl;
            authors.push(aCard);
        }
    }
    return { ok: true, authors: authors, books: books };
}

function execute(input) {
    input = input || {};
    var query = trimText(typeof input === "string" ? input : (input.query || ""));
    if (!query) {
        return Response.error("Please enter a search query", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var filter = trimText(input.filter || "");
    var page = input.next ? (parseInt(input.next, 10) || 1) : 1;
    if (page < 1) page = 1;

    if (filter === "titles") {
        var tRes = advancedSearch(query, "", page);
        if (!tRes.ok) {
            if (page === 1) {
                var fb = fallbackTitleApiSearch(query, 0);
                if (fb.ok) {
                    return Response.success({
                        filters: SEARCH_FILTERS,
                        items: fb.books,
                        next: null
                    });
                }
            }
            return Response.error(tRes.error, { kind: tRes.kind, retryAfterSec: tRes.retryAfterSec });
        }
        var tBooks = tRes.books || [];
        var tNext = (tRes.hasNext && tBooks.length > 0) ? String(page + 1) : null;
        if (page === 1 && tBooks.length === 0) {
            var fb1 = fallbackTitleApiSearch(query, 0);
            if (fb1.ok && fb1.books.length > 0) {
                tBooks = fb1.books;
                tNext = null;
            }
        }
        return Response.success({
            filters: SEARCH_FILTERS,
            items: tBooks,
            next: tNext
        });
    }

    if (filter === "authors") {
        var aRes = advancedSearch("", query, 1);
        var authors = (aRes.ok && Array.isArray(aRes.authors)) ? aRes.authors : [];
        if (authors.length === 0) {
            var fbA = fallbackAuthorApiSearch(query);
            if (!fbA.ok && !aRes.ok) {
                return Response.error(aRes.error, { kind: aRes.kind, retryAfterSec: aRes.retryAfterSec });
            }
            if (fbA.ok && fbA.authors.length > 0) {
                authors = fbA.authors;
            }
        }
        return Response.success({
            filters: SEARCH_FILTERS,
            items: authors,
            next: null
        });
    }

    // Unfiltered ("All"): return Audiobooks and Authors sections
    var titleRes = advancedSearch(query, "", 1);
    var authorRes = advancedSearch("", query, 1);

    if (!titleRes.ok && !authorRes.ok) {
        return Response.error(titleRes.error, { kind: titleRes.kind, retryAfterSec: titleRes.retryAfterSec });
    }

    var titleBooks = (titleRes.ok && Array.isArray(titleRes.books)) ? titleRes.books : [];
    var authorCards = (authorRes.ok && Array.isArray(authorRes.authors)) ? authorRes.authors : [];
    var authorBooks = (authorRes.ok && Array.isArray(authorRes.books)) ? authorRes.books : [];

    if (titleBooks.length === 0) {
        var fbTitle = fallbackTitleApiSearch(query, 0);
        if (fbTitle.ok && fbTitle.books.length > 0) {
            titleBooks = fbTitle.books;
        }
    }
    if (authorCards.length === 0) {
        var fbAuth = fallbackAuthorApiSearch(query);
        if (fbAuth.ok && fbAuth.authors.length > 0) {
            authorCards = fbAuth.authors;
            if (authorBooks.length === 0) authorBooks = fbAuth.books;
        }
    }

    var sections = [];
    if (titleBooks.length > 0) {
        sections.push({
            title: "Audiobooks",
            layout: "list",
            items: titleBooks,
            more: { filter: "titles" }
        });
    } else if (authorBooks.length > 0) {
        sections.push({
            title: "Audiobooks",
            layout: "list",
            items: authorBooks
        });
    }

    if (authorCards.length > 0) {
        sections.push({
            title: "Authors",
            layout: "shelf",
            items: authorCards,
            more: { filter: "authors" }
        });
    }

    return Response.success({
        filters: SEARCH_FILTERS,
        sections: sections,
        items: titleBooks.length > 0 ? titleBooks : authorBooks,
        next: null
    });
}
