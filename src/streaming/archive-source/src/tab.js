load("common.js");

var PAGE_SIZE = 20;

var TABS = {
    etree: "collection:(etree) AND format:(MP3)",
    rpm78: "collection:(georgeblood) AND format:(MP3)",
    classical: "mediatype:(audio) AND format:(MP3) AND (Mozart OR Beethoven OR Bach OR Chopin)",
    audiobooks: "mediatype:(audio) AND collection:(audio_bookspoetry)"
};

function buildTabPage(which, page) {
    var query = TABS[which];
    var url = "https://archive.org/advancedsearch.php?q=" + encodeURIComponent(query) +
        "&fl[]=identifier,title,creator&sort[]=downloads+desc&rows=" + PAGE_SIZE + "&page=" + page + "&output=json";

    var wrap = archiveGet(url);
    if (wrap.failure) return wrap;

    var json = null;
    try {
        json = wrap.res.json();
    } catch (e) {
        return { failure: Response.error("Internet Archive phản hồi không hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    var docs = (json && json.response && Array.isArray(json.response.docs)) ? json.response.docs : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < docs.length; i++) {
        var card = parseArchiveDoc(docs[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    return {
        page: {
            items: items,
            next: docs.length >= PAGE_SIZE ? String(page + 1) : null
        }
    };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "etree") || "etree";
    if (!TABS.hasOwnProperty(which)) {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var page = input.next ? (parseInt(input.next, 10) || 1) : 1;
    if (page < 1) page = 1;

    var cacheKey = "tab:" + which + ":" + page;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built = buildTabPage(which, page);
    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
