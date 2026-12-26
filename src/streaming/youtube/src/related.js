load("common.js");
load("ytm.js");

function webNextContext() {
    return {
        client: {
            clientName: "WEB",
            clientVersion: "2.20260320.01.00",
            hl: YT_PREFERRED_HL,
            gl: getYoutubeGl()
        }
    };
}

function fetchYtmMix(seedId, continuation) {
    var body = continuation
        ? { continuation: continuation, isAudioOnly: true, enablePersistentPlaylistPanel: true }
        : { videoId: seedId, playlistId: "RDAMVM" + seedId, isAudioOnly: true, enablePersistentPlaylistPanel: true };
    var wrap = ytmRequest(body, "next");
    if (wrap.failure) return { failure: wrap.failure };
    var items = parseYtmMixTracks(wrap.json, seedId);
    var nextTok = ytmRadioContinuationToken(wrap.json);
    var nextOut = nextTok && nextTok !== continuation ? ("ytm:" + nextTok) : null;
    return { page: { items: items, next: nextOut } };
}

function fetchWebRelated(seedId, continuation) {
    var body = continuation
        ? { continuation: continuation, context: webNextContext() }
        : { videoId: seedId, context: webNextContext() };
    var rsp = fetch(YT_BASE + "/youtubei/v1/next?prettyPrint=false", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": YT_BASE,
            "Referer": YT_BASE + "/"
        },
        body: JSON.stringify(body)
    });
    if (!rsp.ok) {
        return { failure: Response.error("Failed to load related tracks (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json) {
        return { failure: Response.error("Invalid related tracks response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var parsed = parseCardsFromInitialData(json);
    var items = parsed.items.filter(function(x) { return x.kind === "track" && x.id !== seedId; });
    fillDurations(items);
    var nextOut = parsed.next && parsed.next !== continuation ? ("web:" + parsed.next) : null;
    return { page: { items: items, next: nextOut } };
}

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var next = input.next ? trimText(input.next) : "";

    var cacheKey = next ? ("rel2:" + id + ":n:" + next) : ("rel2:" + id);
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var result;
    if (next) {
        var res = next.indexOf("web:") === 0
            ? fetchWebRelated(id, next.slice(4))
            : fetchYtmMix(id, next.indexOf("ytm:") === 0 ? next.slice(4) : next);
        if (res.failure) return res.failure;
        result = res.page;
    } else {
        var mix = fetchYtmMix(id, "");
        if (!mix.failure && mix.page.items.length > 0) {
            result = mix.page;
        } else {
            var web = fetchWebRelated(id, "");
            if (web.failure) return mix.failure || web.failure;
            result = web.page;
        }
    }

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
