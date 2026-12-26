load("common.js");

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    var parsed = extractArchiveId(rawId);

    if (!parsed.identifier) {
        return Response.error("Missing Internet Archive item ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "rel2:" + parsed.identifier;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // First fetch metadata to get creator & collection
    var metaUrl = "https://archive.org/metadata/" + encodeURIComponent(parsed.identifier) + "/metadata";
    var resWrap = archiveGet(metaUrl);
    if (resWrap.failure) return resWrap.failure;

    var json = null;
    try {
        json = resWrap.res.json();
    } catch (e) {
        return Response.error("Invalid related metadata response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var meta = (json && json.result) ? json.result : {};
    var creator = (Array.isArray(meta.creator) ? meta.creator[0] : meta.creator) || "";
    var collection = Array.isArray(meta.collection) ? meta.collection[0] : (meta.collection || "");

    var query = "mediatype:(audio) AND format:(MP3)";
    if (creator) {
        var safeCreator = creator.replace(/[^\w\s\u00C0-\u024F\u1EA0-\u1EF9]/gi, " ").trim();
        query += ' AND creator:("' + (safeCreator || creator) + '")';
    } else if (collection) {
        query += ' AND collection:(' + collection + ')';
    }

    var searchUrl = "https://archive.org/advancedsearch.php?q=" + encodeURIComponent(query) +
        "&fl[]=identifier,title,creator,year,downloads&sort[]=downloads+desc&rows=15&output=json";

    var searchWrap = archiveGet(searchUrl);
    if (searchWrap.failure) return searchWrap.failure;

    var searchJson = null;
    try {
        searchJson = searchWrap.res.json();
    } catch (e2) {
        return Response.error("Invalid related recordings search response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var docs = (searchJson && searchJson.response && Array.isArray(searchJson.response.docs)) ? searchJson.response.docs : [];
    var items = [];

    for (var i = 0; i < docs.length; i++) {
        var doc = docs[i];
        if (doc.identifier === parsed.identifier) continue;
        var card = parseArchiveDoc(doc);
        if (card) items.push(card);
    }

    var result = {
        title: "Similar Recordings",
        items: items
    };

    cacheSet(cacheKey, result, 300000);
    return Response.success(result);
}
