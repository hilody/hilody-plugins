load("common.js");

function execute(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return Response.error("Input must be an object { id }", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var rawId = trimText(input.id || "");
    if (!rawId) {
        return Response.error("Missing Bandcamp track ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var parts = splitBandcampTrackId(rawId);
    var pageUrl = parts.pageUrl;
    var targetTrackId = parts.trackId;
    if (!pageUrl || !pageUrl.startsWith("http")) {
        return Response.error("Invalid Bandcamp track ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var fetchWrap = bandcampGet(pageUrl);
    if (fetchWrap.failure) return fetchWrap.failure;

    var html = "";
    try {
        html = fetchWrap.res.text();
    } catch (e) {
        return Response.error("Unable to read HTML response from Bandcamp", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var tralbum = extractTralbumFromHtml(html);
    var selectedTrack = null;

    if (tralbum) {
        // Track page: current.lyrics holds the plain-text lyrics directly
        if (!targetTrackId && tralbum.current && typeof tralbum.current.lyrics === "string") {
            var direct = cleanLyrics(tralbum.current.lyrics);
            if (direct) return Response.success({ data: direct, type: "txt" });
        }

        var trackList = Array.isArray(tralbum.trackinfo) ? tralbum.trackinfo : [];
        if (targetTrackId) {
            for (var i = 0; i < trackList.length; i++) {
                if (trackList[i] && String(trackList[i].id) === String(targetTrackId)) {
                    selectedTrack = trackList[i];
                    break;
                }
            }
        } else if (trackList.length === 1) {
            selectedTrack = trackList[0];
        }

        if (selectedTrack && typeof selectedTrack.lyrics === "string") {
            var trackText = cleanLyrics(selectedTrack.lyrics);
            if (trackText) return Response.success({ data: trackText, type: "txt" });
        }
    }

    // Album or track page: JSON-LD embeds per-track recordingOf.lyrics.text
    var ldInfo = inspectJsonLd(html, targetTrackId);
    if (ldInfo.lyrics) {
        return Response.success({ data: ldInfo.lyrics, type: "txt" });
    }

    if (!tralbum && !ldInfo.hasJsonLd) {
        return Response.error("Bandcamp page missing track data", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    if (targetTrackId && !selectedTrack && !ldInfo.matchedTrack) {
        return Response.error("Bandcamp track not found on album", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Fallback: if album track has has_lyrics: true and a title_link, fetch the track page
    if (selectedTrack && selectedTrack.has_lyrics === true && selectedTrack.title_link) {
        var hostMatch = pageUrl.match(/^(https?:\/\/[^/]+)/);
        if (hostMatch) {
            var trackUrl = selectedTrack.title_link.startsWith("http")
                ? selectedTrack.title_link
                : (hostMatch[1] + selectedTrack.title_link);
            var trackFetch = bandcampGet(trackUrl);
            if (trackFetch.failure) return trackFetch.failure;
            var trackHtml = "";
            try {
                trackHtml = trackFetch.res.text();
            } catch (e) {
                return Response.error("Unable to read Bandcamp track page", { kind: ERROR_KIND.INVALID_RESPONSE });
            }
            var trackTralbum = extractTralbumFromHtml(trackHtml);
            if (trackTralbum && trackTralbum.current && typeof trackTralbum.current.lyrics === "string") {
                var subText = cleanLyrics(trackTralbum.current.lyrics);
                if (subText) return Response.success({ data: subText, type: "txt" });
            }
            var subLdInfo = inspectJsonLd(trackHtml, "");
            if (subLdInfo.lyrics) return Response.success({ data: subLdInfo.lyrics, type: "txt" });
            if (!trackTralbum && !subLdInfo.hasJsonLd) {
                return Response.error("Bandcamp track page missing track data", { kind: ERROR_KIND.INVALID_RESPONSE });
            }
        }
    }

    return Response.success(null);
}

function cleanLyrics(raw) {
    return String(raw || "")
        .replace(/^\uFEFF/, "")
        .replace(/\r\n?/g, "\n")
        .trim();
}

function inspectJsonLd(html, targetTrackId) {
    var result = { hasJsonLd: false, matchedTrack: false, lyrics: "" };
    if (!html) return result;
    var re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
        var ld = safeJsonParse(m[1]);
        if (!ld || typeof ld !== "object") continue;
        result.hasJsonLd = true;

        if (!targetTrackId) {
            var singleText = ld.recordingOf && ld.recordingOf.lyrics && ld.recordingOf.lyrics.text;
            if (typeof singleText === "string") {
                var cleaned = cleanLyrics(singleText);
                if (cleaned) {
                    result.lyrics = cleaned;
                    return result;
                }
            }
        }

        var items = ld.track && Array.isArray(ld.track.itemListElement) ? ld.track.itemListElement : null;
        if (items && targetTrackId) {
            for (var i = 0; i < items.length; i++) {
                var item = items[i] && items[i].item;
                if (!item) continue;
                var props = Array.isArray(item.additionalProperty) ? item.additionalProperty : [];
                var matched = false;
                for (var j = 0; j < props.length; j++) {
                    if (props[j] && props[j].name === "track_id" && String(props[j].value) === String(targetTrackId)) {
                        matched = true;
                        break;
                    }
                }
                if (matched) {
                    result.matchedTrack = true;
                    var albumTrackText = item.recordingOf && item.recordingOf.lyrics && item.recordingOf.lyrics.text;
                    if (typeof albumTrackText === "string") {
                        var cleanedTrack = cleanLyrics(albumTrackText);
                        if (cleanedTrack) {
                            result.lyrics = cleanedTrack;
                            return result;
                        }
                    }
                    return result;
                }
            }
        }
    }
    return result;
}
