load("common.js");
load("ytm.js");

function execute(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return Response.error("Input must be an object { id }", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var rawId = trimText(input.id || "");
    var videoId = extractVideoId(rawId);
    if (!videoId) {
        return Response.error("Invalid YouTube video ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var nextGot;
    try {
        nextGot = ytmNext(videoId);
    } catch (e) {
        return Response.error("Network error calling YouTube Music next: " + (e && e.message ? e.message : String(e)), { kind: ERROR_KIND.NETWORK });
    }
    if (nextGot.failure) return nextGot.failure;

    var tabInfo = findLyricsTab(nextGot.json);
    if (!tabInfo.hasTabs) {
        return Response.error("YouTube Music next response missing watch tabs", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var lyricsTab = tabInfo.tab;
    if (!lyricsTab || !lyricsTab.browseId || lyricsTab.unselectable) {
        return Response.success(null);
    }

    var browseGot;
    try {
        browseGot = ytmBrowse(lyricsTab.browseId, lyricsTab.params || "");
    } catch (e) {
        return Response.error("Network error calling YouTube Music browse: " + (e && e.message ? e.message : String(e)), { kind: ERROR_KIND.NETWORK });
    }
    if (browseGot.failure) return browseGot.failure;

    var parsed = extractYtmLyrics(browseGot.json);
    if (!parsed) {
        return Response.success(null);
    }
    return Response.success(parsed);
}

function findLyricsTab(json) {
    var tabs = collectRenderers(json, "tabRenderer");
    for (var i = 0; i < tabs.length; i++) {
        var tab = tabs[i];
        var ep = tab && tab.endpoint && tab.endpoint.browseEndpoint;
        var browseId = ep && typeof ep.browseId === "string" ? ep.browseId : "";
        if (browseId.indexOf("MPLY") === 0) {
            return {
                hasTabs: true,
                tab: {
                    browseId: browseId,
                    params: ep.params || "",
                    unselectable: tab.unselectable === true
                }
            };
        }
    }
    return { hasTabs: tabs.length > 0, tab: null };
}

function findFirstArrayByKey(root, targetKey) {
    if (!root || typeof root !== "object") return null;
    var stack = [root];
    while (stack.length > 0) {
        var node = stack.pop();
        if (!node || typeof node !== "object") continue;
        if (Array.isArray(node)) {
            for (var i = node.length - 1; i >= 0; i--) {
                if (node[i] && typeof node[i] === "object") stack.push(node[i]);
            }
            continue;
        }
        if (Array.isArray(node[targetKey])) {
            return node[targetKey];
        }
        for (var k in node) {
            if (Object.prototype.hasOwnProperty.call(node, k)) {
                var child = node[k];
                if (child && typeof child === "object") stack.push(child);
            }
        }
    }
    return null;
}

function formatLrcMs(ms) {
    var total = Math.max(0, Math.floor(ms));
    var cs = Math.floor(total / 10) % 100;
    var s = Math.floor(total / 1000) % 60;
    var m = Math.floor(total / 60000);
    function two(n) { return (n < 10 ? "0" : "") + n; }
    return "[" + two(m) + ":" + two(s) + "." + two(cs) + "]";
}

function cleanLyricsText(raw) {
    return String(raw || "")
        .replace(/^\uFEFF/, "")
        .replace(/\r\n?/g, "\n")
        .trim();
}

function extractYtmLyrics(json) {
    // 1. Timed lyrics (if present with cueRange timestamps)
    var timed = findFirstArrayByKey(json, "timedLyricsData");
    if (timed && timed.length > 0) {
        var lrcLines = [];
        var plainLines = [];
        var hasTimed = false;
        var lastMs = 0;
        for (var i = 0; i < timed.length; i++) {
            var item = timed[i];
            if (!item || typeof item.lyricLine !== "string") continue;
            var line = item.lyricLine.replace(/^\uFEFF/, "").replace(/\r\n?/g, " ").trim();
            plainLines.push(line);
            var startRaw = item.cueRange && item.cueRange.startTimeMilliseconds;
            var startMs = startRaw !== undefined && startRaw !== null && startRaw !== "" ? Number(startRaw) : NaN;
            if (!isNaN(startMs) && isFinite(startMs) && startMs >= 0) {
                hasTimed = true;
                lastMs = startMs;
                lrcLines.push(formatLrcMs(startMs) + line);
            } else {
                lrcLines.push(formatLrcMs(lastMs) + line);
            }
        }
        if (hasTimed && lrcLines.length > 0) {
            return { data: lrcLines.join("\n"), type: "lrc" };
        }
        var joinedPlain = plainLines.join("\n").trim();
        if (joinedPlain) {
            return { data: joinedPlain, type: "txt" };
        }
    }

    // 2. Plain text lyrics from musicDescriptionShelfRenderer
    var shelves = collectRenderers(json, "musicDescriptionShelfRenderer");
    for (var j = 0; j < shelves.length; j++) {
        var shelf = shelves[j];
        if (!shelf || !shelf.description) continue;
        var text = cleanLyricsText(getTextValue(shelf.description));
        if (text) {
            return { data: text, type: "txt" };
        }
    }

    return null;
}
