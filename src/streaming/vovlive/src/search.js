load("common.js");

function parseSearchFilesHtml(html) {
    var s = String(html || "");
    var ulMatch = s.match(/<ul[^>]*class=["'][^"']*\bfAjax\b[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i);
    if (!ulMatch) {
        return { items: [], next: null };
    }
    var listHtml = ulMatch[1];
    var liRe = /<li\b[^>]*data-id=["'](\d+)["'][^>]*>([\s\S]*?)<\/li>/gi;
    var items = [];
    var seen = {};
    var lastFileId = "";
    var match;
    while ((match = liRe.exec(listHtml)) !== null) {
        var fileId = match[1];
        var block = match[2];
        var cardId = "f" + fileId;
        if (!fileId || seen[cardId]) continue;

        var aMatch = block.match(/<a\b[^>]*class=["'][^"']*\baudio-file\b[^"']*["'][^>]*>/i);
        var audioUrl = aMatch ? trimText(extractAttr(aMatch[0], "data-source")) : "";
        if (audioUrl && /\.m3u8(?:$|\?)/i.test(audioUrl)) continue;

        var title = aMatch ? cleanHtml(extractAttr(aMatch[0], "data-title")) : "";
        if (!title) {
            var h2Match = block.match(/<h2[^>]*class=["'][^"']*b-grid__title[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i);
            title = h2Match ? cleanHtml(h2Match[1]) : "";
        }
        if (!title) continue;

        var timeMatch = block.match(/<span[^>]*class=["'][^"']*b-grid__time[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
        var pubDate = timeMatch ? cleanHtml(timeMatch[1]) : "";
        var lenMatch = block.match(/data-lenth=["'](\d+)["']/i) || block.match(/data-length=["'](\d+)["']/i);
        var durationMs = lenMatch ? parseDurationMs(lenMatch[1]) : 0;
        var hrefMatch = block.match(/data-href=["']([^"']+-f\d+\.html)["']/i);
        var webUrl = normalizeHttpsUrl(hrefMatch ? hrefMatch[1] : "") || (VOV_BASE + "/a-f" + fileId + ".html");

        seen[cardId] = true;
        lastFileId = fileId;

        var card = {
            kind: "track",
            id: cardId,
            title: title,
            artist: VOV_DEFAULT_ARTIST,
            webUrl: webUrl
        };
        if (durationMs > 0) card.durationMs = durationMs;
        if (pubDate && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(pubDate)) card.subtitle = pubDate;
        items.push(card);
    }

    var hasMoreBtn = /class=["'][^"']*\bsearchFilePaging\b(?![^"']*\bhidden\b)[^"']*["']/i.test(s);
    var next = (hasMoreBtn && lastFileId && items.length > 0) ? lastFileId : null;
    return { items: items, next: next };
}

function searchFiles(query, cursor) {
    if (!cursor) {
        var url = VOV_BASE + "/media/search?q=" + encodeURIComponent(query) + "&type=file";
        var res = vovGet(url);
        if (res.status === 429) {
            return { error: "VOV Live giới hạn tần suất (HTTP 429)", kind: ERROR_KIND.RATE_LIMITED };
        }
        if (!res.ok) {
            return { error: "VOV Live tìm kiếm HTTP " + res.status, kind: ERROR_KIND.SERVER };
        }
        var parsed = parseSearchFilesHtml(res.text());
        return { ok: true, items: parsed.items, next: parsed.next };
    }

    var lastId = parseInt(cursor, 10);
    if (!isFinite(lastId) || lastId <= 0) {
        return { ok: true, items: [], next: null };
    }
    var resp = vovPostJson("/api/searchFilePaging", { keyword: query, lastId: lastId });
    if (!resp.ok) return resp;

    var raw = resp.data;
    // API returns 10 + 1 lookahead item when more exist.
    var hasMore = raw.length > 10;
    var slice = hasMore ? raw.slice(0, 10) : raw;
    var items = [];
    var seen = {};
    var nextId = "";
    for (var i = 0; i < slice.length; i++) {
        var card = buildTrackCardFromApi(slice[i], null);
        if (!card || seen[card.id]) continue;
        seen[card.id] = true;
        items.push(card);
        nextId = String(slice[i].FileId);
    }
    var next = (hasMore && nextId && nextId !== String(cursor)) ? nextId : null;
    return { ok: true, items: items, next: next };
}

function searchAlbumsByType(query, typeId, cursor) {
    var lastId = cursor ? parseInt(cursor, 10) : 0;
    if (!isFinite(lastId) || lastId < 0) lastId = 0;

    var resp = vovPostJson("/api/searchPodcastPaging", {
        keyword: query,
        type: typeId,
        lastId: lastId
    });
    if (!resp.ok) return resp;

    var raw = resp.data;
    // API returns 12 + 1 lookahead item when more exist.
    var hasMore = raw.length > 12;
    var slice = hasMore ? raw.slice(0, 12) : raw;
    var items = [];
    var seen = {};
    var nextId = "";
    for (var i = 0; i < slice.length; i++) {
        var card = buildAlbumCard(slice[i]);
        if (!card || seen[card.id]) continue;
        seen[card.id] = true;
        items.push(card);
        nextId = String(slice[i].AlbumId);
    }
    var next = (hasMore && nextId && nextId !== String(cursor)) ? nextId : null;
    return { ok: true, items: items, next: next };
}

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) {
        return Response.success({ items: [], filters: VOV_SEARCH_FILTERS, next: null });
    }

    var filter = trimText(input.filter || "");
    var cursor = trimText(input.next || "");

    if (filter === "files") {
        var fRes = searchFiles(query, cursor);
        if (!fRes.ok) return Response.error(fRes.error, { kind: fRes.kind || ERROR_KIND.SERVER });
        return Response.success({ items: fRes.items, filters: VOV_SEARCH_FILTERS, next: fRes.next });
    }
    if (filter === "book") {
        var bRes = searchAlbumsByType(query, 1, cursor);
        if (!bRes.ok) return Response.error(bRes.error, { kind: bRes.kind || ERROR_KIND.SERVER });
        return Response.success({ items: bRes.items, filters: VOV_SEARCH_FILTERS, next: bRes.next });
    }
    if (filter === "podcast") {
        var pRes = searchAlbumsByType(query, 2, cursor);
        if (!pRes.ok) return Response.error(pRes.error, { kind: pRes.kind || ERROR_KIND.SERVER });
        return Response.success({ items: pRes.items, filters: VOV_SEARCH_FILTERS, next: pRes.next });
    }
    if (filter === "music") {
        var mRes = searchAlbumsByType(query, 3, cursor);
        if (!mRes.ok) return Response.error(mRes.error, { kind: mRes.kind || ERROR_KIND.SERVER });
        return Response.success({ items: mRes.items, filters: VOV_SEARCH_FILTERS, next: mRes.next });
    }

    // Unfiltered ("Tất cả"): aggregate books, episodes, podcasts, and music (4 sends).
    var books = searchAlbumsByType(query, 1, "");
    var files = searchFiles(query, "");
    var podcasts = searchAlbumsByType(query, 2, "");
    var music = searchAlbumsByType(query, 3, "");

    var firstErr = (!books.ok && books) || (!files.ok && files) || (!podcasts.ok && podcasts) || (!music.ok && music);
    var sections = [];

    if (books.ok && books.items.length > 0) {
        sections.push({
            title: "Sách nói",
            layout: "list",
            items: books.items.slice(0, 8),
            more: { filter: "book" }
        });
    }
    if (files.ok && files.items.length > 0) {
        sections.push({
            title: "Tập phát thanh",
            layout: "list",
            items: files.items.slice(0, 8),
            more: { filter: "files" }
        });
    }
    if (podcasts.ok && podcasts.items.length > 0) {
        sections.push({
            title: "Podcast",
            layout: "list",
            items: podcasts.items.slice(0, 8),
            more: { filter: "podcast" }
        });
    }
    if (music.ok && music.items.length > 0) {
        sections.push({
            title: "Âm nhạc",
            layout: "list",
            items: music.items.slice(0, 8),
            more: { filter: "music" }
        });
    }

    if (sections.length === 0) {
        if (firstErr) {
            return Response.error(firstErr.error || "Tìm kiếm VOV Live thất bại", { kind: firstErr.kind || ERROR_KIND.SERVER });
        }
        return Response.success({ items: [], filters: VOV_SEARCH_FILTERS, next: null });
    }

    return Response.success({
        sections: sections,
        filters: VOV_SEARCH_FILTERS,
        next: null
    });
}
