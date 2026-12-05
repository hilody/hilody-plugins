load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Thiếu mã nghệ sĩ (id)", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "art:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Open the channel itself (never a text search of the id).
    var channelPath = /^UC[A-Za-z0-9_-]{22}$/.test(id) ? ("/channel/" + id) : ("/@" + encodeURIComponent(id.replace(/^@/, "")));
    var channelUrl = YT_BASE + channelPath + "/videos?hl=" + YT_PREFERRED_HL + "&gl=" + YT_PREFERRED_GL;
    var rsp = fetch(channelUrl, { headers: buildPreferredHeaders() });
    if (rsp.status === 404) {
        return Response.error("Không tìm thấy nghệ sĩ YouTube", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (!rsp.ok) {
        return Response.error("Không tải được trang nghệ sĩ YouTube (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }

    var initialData = extractInitialDataFromHtml(rsp.text());
    var meta = initialData && initialData.metadata && initialData.metadata.channelMetadataRenderer;
    if (!meta || !meta.title) {
        return Response.error("Không tìm thấy nghệ sĩ YouTube", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var parsed = initialData ? parseCardsFromInitialData(initialData) : { items: [], next: null };

    var trackItems = [];
    var playlistItems = [];
    for (var i = 0; i < parsed.items.length; i++) {
        var it = parsed.items[i];
        if (it.kind === "track") trackItems.push(it);
        else if (it.kind === "playlist") playlistItems.push(it);
    }

    var title = meta.title;
    var ownId = meta.externalId || id;
    var artworkUrl = "";
    var av = meta.avatar && meta.avatar.thumbnails;
    if (av && av.length) artworkUrl = av[av.length - 1].url;
    // Channel-tab cards carry the view count as "artist": set the channel.
    for (var k = 0; k < trackItems.length; k++) {
        trackItems[k].artist = title;
        trackItems[k].subtitle = title;
        trackItems[k].artists = [{ id: ownId, title: title }];
    }

    var sections = [];
    if (trackItems.length > 0) {
        sections.push({
            title: "Bài hát & Video nổi bật",
            layout: "list",
            items: trackItems.slice(0, 20)
        });
    }
    if (playlistItems.length > 0) {
        sections.push({
            title: "Danh sách phát",
            layout: "shelf",
            items: playlistItems.slice(0, 10)
        });
    }

    var result = {
        info: {
            title: title,
            subtitle: "Nghệ sĩ trên YouTube",
            artworkUrl: artworkUrl,
            description: meta.description || "",
            webUrl: YT_BASE + (/^UC/.test(ownId) ? ("/channel/" + ownId) : ("/@" + id.replace(/^@/, "")))
        },
        sections: sections
    };

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
