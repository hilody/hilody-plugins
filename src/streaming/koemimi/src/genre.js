load("common.js");

function execute(input) {
    var key = trimText(input && input.input);

    // Shape A: genre list
    if (!key) {
        var list = [];
        for (var i = 0; i < STATIC_GENRES.length; i++) {
            list.push({
                title: STATIC_GENRES[i].title,
                input: STATIC_GENRES[i].input,
                group: STATIC_GENRES[i].group
            });
        }
        var tagsRes = fetchHtml("/en/tags?voice=all");
        if (tagsRes.ok) {
            var tags = parseCountedTags(tagsRes.html);
            for (var j = 0; j < tags.length; j++) {
                list.push(tags[j]);
            }
        }
        return Response.success(list);
    }

    // Shape B: genre page
    var page = parsePageNumber(input && input.next);
    var lang = getVoiceLang();
    var path = "";

    if (key.indexOf("genre:") === 0) {
        var genreSlug = key.slice(6);
        if (!/^[a-z0-9_-]+$/i.test(genreSlug)) {
            return Response.error("Invalid genre: " + key, { kind: ERROR_KIND.UNSUPPORTED });
        }
        path = "/en?genre=" + encodeURIComponent(genreSlug) + "&voice=" + encodeURIComponent(lang);
    } else if (key.indexOf("cat:") === 0) {
        var catSlug = key.slice(4);
        if (!ALLOWED_CATEGORIES[catSlug]) {
            return Response.error("Invalid voice category: " + key, { kind: ERROR_KIND.UNSUPPORTED });
        }
        path = "/en?category=" + encodeURIComponent(catSlug) + "&voice=" + encodeURIComponent(lang);
    } else if (key.indexOf("lang:") === 0) {
        var langSlug = key.slice(5);
        if (!ALLOWED_VOICE_LANGS[langSlug]) {
            return Response.error("Invalid voice language: " + key, { kind: ERROR_KIND.UNSUPPORTED });
        }
        path = "/en?voice=" + encodeURIComponent(langSlug);
    } else if (key.indexOf("tag:") === 0) {
        var tagName = trimText(key.slice(4));
        if (!tagName) {
            return Response.error("Empty tag", { kind: ERROR_KIND.UNSUPPORTED });
        }
        path = "/en?tag=" + encodeURIComponent(tagName) + "&voice=all";
    } else {
        return Response.error("Unknown genre token: " + key, { kind: ERROR_KIND.UNSUPPORTED });
    }

    if (page > 1) path += "&page=" + page;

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
        next: next
    });
}
