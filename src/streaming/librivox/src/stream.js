load("common.js");

function parseChapterId(rawId) {
    var s = trimText(rawId);
    if (!s) return null;
    // ch:<bookId>:<secKey>
    var m = s.match(/^ch:(\d+):([A-Za-z0-9_-]+)$/);
    if (m) return { bookId: m[1], secKey: m[2] };
    // book:<bookId> -> play first chapter
    var bm = s.match(/^book:(\d+)$/);
    if (bm) return { bookId: bm[1], secKey: "" };
    return null;
}

function findSectionListenUrl(sections, secKey) {
    if (!Array.isArray(sections) || sections.length === 0) return "";
    if (!secKey) {
        return sections[0] && sections[0].listen_url ? String(sections[0].listen_url) : "";
    }
    for (var i = 0; i < sections.length; i++) {
        var sec = sections[i];
        if (!sec) continue;
        if (sec.id != null && String(sec.id) === secKey && sec.listen_url) {
            return String(sec.listen_url);
        }
    }
    for (var j = 0; j < sections.length; j++) {
        var sec2 = sections[j];
        if (!sec2) continue;
        if (sec2.section_number != null && String(sec2.section_number) === secKey && sec2.listen_url) {
            return String(sec2.listen_url);
        }
        if (("idx" + String(j + 1)) === secKey && sec2.listen_url) {
            return String(sec2.listen_url);
        }
    }
    return "";
}

function upgradeTo128IfAvailable(url64) {
    var m = String(url64 || "").match(/^https:\/\/archive\.org\/download\/([^\/?#]+)\/(.+)$/i);
    if (!m || !m[1] || !m[2]) {
        return { url: url64, bitrate: 64000 };
    }
    var iaId = m[1];
    var filePath = m[2];
    var decodedFile = filePath;
    try { decodedFile = decodeURIComponent(filePath); } catch (e) {}

    var baseMatch = decodedFile.match(/^(.+)_64kb\.mp3$/i);
    if (!baseMatch || !baseMatch[1]) {
        return { url: url64, bitrate: 128000 };
    }
    var base = baseMatch[1];
    var target128 = (base + "_128kb.mp3").toLowerCase();
    var targetVbr = (base + ".mp3").toLowerCase();

    var metaUrl = IA_BASE + "/metadata/" + encodeURIComponent(iaId) + "/files";
    var metaRes = lvFetchJson(metaUrl);
    if (!metaRes.ok || !metaRes.json) {
        return { url: url64, bitrate: 64000 };
    }

    var files = Array.isArray(metaRes.json.result)
        ? metaRes.json.result
        : (Array.isArray(metaRes.json.files) ? metaRes.json.files : []);

    var found128 = null;
    var foundVbr = null;
    for (var i = 0; i < files.length; i++) {
        var f = files[i];
        if (!f || !f.name) continue;
        var lower = String(f.name).toLowerCase();
        if (lower === target128) {
            found128 = f;
            break;
        }
        if (lower === targetVbr) {
            foundVbr = f;
        }
    }

    var chosen = found128 || foundVbr;
    if (!chosen || !chosen.name) {
        return { url: url64, bitrate: 64000 };
    }

    var encodedPath = String(chosen.name).split("/").map(function (seg) {
        return encodeURIComponent(seg);
    }).join("/");
    var upgradedUrl = IA_BASE + "/download/" + encodeURIComponent(iaId) + "/" + encodedPath;

    var br = 128000;
    if (chosen.bitrate) {
        var parsedBr = parseInt(chosen.bitrate, 10);
        if (parsedBr > 0) br = parsedBr > 1000 ? parsedBr : parsedBr * 1000;
    }

    return { url: upgradedUrl, bitrate: br };
}

function execute(input) {
    input = input || {};
    var parsed = parseChapterId(typeof input === "string" ? input : (input.id || ""));
    if (!parsed) {
        return Response.error("Missing or invalid LibriVox chapter ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var listenUrl = "";
    if (!input.fresh && parsed.secKey) {
        listenUrl = readCachedChapterUrl(parsed.bookId, parsed.secKey);
    }

    if (!listenUrl) {
        var trRes = fetchAudiotracks(parsed.bookId);
        if (trRes.ok && Array.isArray(trRes.sections) && trRes.sections.length > 0) {
            var chMap = {};
            for (var i = 0; i < trRes.sections.length; i++) {
                var sec = trRes.sections[i];
                if (sec && sec.listen_url) {
                    var k = sec.id != null ? String(sec.id) : ("idx" + String(i + 1));
                    var nu = normalizeArchiveUrl(sec.listen_url);
                    if (nu) chMap[k] = nu;
                }
            }
            cacheBookChapters(parsed.bookId, chMap);
            listenUrl = findSectionListenUrl(trRes.sections, parsed.secKey);
        } else if (!trRes.ok && !trRes.notFound && trRes.kind === ERROR_KIND.NETWORK) {
            return Response.error(trRes.error, { kind: trRes.kind });
        }
    }

    if (!listenUrl) {
        var rssRes = fetchRssEnclosures(parsed.bookId);
        if (rssRes.ok && Array.isArray(rssRes.sections) && rssRes.sections.length > 0) {
            listenUrl = findSectionListenUrl(rssRes.sections, parsed.secKey);
        } else if (!rssRes.ok) {
            return Response.error(rssRes.error, { kind: rssRes.kind, retryAfterSec: rssRes.retryAfterSec });
        }
    }

    var normUrl = normalizeArchiveUrl(listenUrl);
    if (!normUrl) {
        return Response.error("Chapter audio stream URL not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var quality = getPreferredQuality();
    var finalUrl = normUrl;
    var bitrate = 64000;

    if (quality === "128") {
        var upgraded = upgradeTo128IfAvailable(normUrl);
        finalUrl = upgraded.url;
        bitrate = upgraded.bitrate;
    }

    return Response.success({
        url: finalUrl,
        headers: { "User-Agent": LV_UA },
        mimeType: "audio/mpeg",
        bitrate: bitrate
    });
}
