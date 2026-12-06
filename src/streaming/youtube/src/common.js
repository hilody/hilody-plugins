var YT_BASE = "https://www.youtube.com";
var YT_PREFERRED_HL = "en";
var YT_PREFERRED_GL = "US";

function getChartRegion() {
    var region = "";
    try {
        if (typeof localConfig !== "undefined" && localConfig && localConfig.getItem) {
            region = trimText(localConfig.getItem("chartRegion") || "").toUpperCase();
        }
    } catch (e) {}
    return /^[A-Z]{2}$/.test(region) ? region : "ZZ";
}

function getYoutubeGl() {
    var region = getChartRegion();
    return region === "ZZ" ? YT_PREFERRED_GL : region;
}

var VISIONOS_CLIENT = {
    name: "VISIONOS",
    clientName: "VISIONOS",
    clientVersion: "1.02",
    clientNum: "101",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
    context: {
        clientName: "VISIONOS",
        clientVersion: "1.02",
        deviceMake: "Apple",
        deviceModel: "RealityDevice17,1",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
        osName: "visionOS",
        osVersion: "26.5.23O471"
    }
};

var ANDROID_VR_CLIENT = {
    name: "ANDROID_VR",
    clientName: "ANDROID_VR",
    clientVersion: "1.65.10",
    clientNum: "28",
    userAgent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    context: {
        clientName: "ANDROID_VR",
        clientVersion: "1.65.10",
        deviceMake: "Oculus",
        deviceModel: "Quest 3",
        androidSdkVersion: 32,
        userAgent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
        osName: "Android",
        osVersion: "12L"
    }
};

var ANDROID_LEGACY_CLIENT = {
    name: "ANDROID_LEGACY",
    clientName: "ANDROID",
    clientVersion: "20.10.38",
    clientNum: "3",
    userAgent: "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip",
    context: {
        clientName: "ANDROID",
        clientVersion: "20.10.38",
        androidSdkVersion: 30,
        userAgent: "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip",
        osName: "Android",
        osVersion: "11"
    }
};

var ERROR_KIND = {
    AUTH: "auth",               // Giới hạn tuổi, cần đăng nhập
    UNAVAILABLE: "unavailable", // Video bị xoá, chặn vùng, ID sai
    UNSUPPORTED: "unsupported", // Livestream, không có audio
    NETWORK: "network",         // Lỗi kết nối mạng
    INVALID_RESPONSE: "invalidResponse" // YouTube đổi format, parse hỏng
};

function trimText(text) {
    return String(text || "").replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function extractBalancedJson(text, start) {
    var depth = 0;
    var inString = false;
    var quote = "";
    var escaped = false;
    var i;
    for (i = start; i < text.length; i++) {
        var ch = text.charAt(i);
        if (inString) {
            if (escaped) {
                escaped = false;
            } else if (ch === "\\") {
                escaped = true;
            } else if (ch === quote) {
                inString = false;
                quote = "";
            }
            continue;
        }
        if (ch === "\"" || ch === "'") {
            inString = true;
            quote = ch;
            continue;
        }
        if (ch === "{") {
            depth++;
        } else if (ch === "}") {
            depth--;
            if (depth === 0) return text.slice(start, i + 1);
        }
    }
    return "";
}

function extractQuotedLiteral(text, start) {
    var quote = text.charAt(start);
    var escaped = false;
    var i;
    if (quote !== "\"" && quote !== "'") return "";
    for (i = start + 1; i < text.length; i++) {
        var ch = text.charAt(i);
        if (escaped) {
            escaped = false;
            continue;
        }
        if (ch === "\\") {
            escaped = true;
            continue;
        }
        if (ch === quote) return text.slice(start, i + 1);
    }
    return "";
}

function decodeJsStringLiteral(literal) {
    return literal.slice(1, -1).replace(/\\(?:x([0-9a-f]{2})|u([0-9a-f]{4})|([\s\S]))/gi, function(all, hex2, hex4, escaped) {
        if (hex2 || hex4) return String.fromCharCode(parseInt(hex2 || hex4, 16));
        if (escaped === "n") return "\n";
        if (escaped === "r") return "\r";
        if (escaped === "t") return "\t";
        if (escaped === "b") return "\b";
        if (escaped === "f") return "\f";
        return escaped;
    });
}

function extractInitialDataFromHtml(html) {
    var markers = [
        "var ytInitialData = ",
        "window['ytInitialData'] = ",
        "window[\"ytInitialData\"] = ",
        "ytInitialData = "
    ];
    var text = String(html || "");
    var i;
    for (i = 0; i < markers.length; i++) {
        var index = text.indexOf(markers[i]);
        if (index < 0) continue;
        var start = index + markers[i].length;
        while (start < text.length && /\s/.test(text.charAt(start))) start++;
        var raw = "";
        var json = null;
        if (text.charAt(start) === "{") {
            raw = extractBalancedJson(text, start);
            json = safeJsonParse(raw);
        } else if (text.charAt(start) === "\"" || text.charAt(start) === "'") {
            raw = extractQuotedLiteral(text, start);
            json = safeJsonParse(decodeJsStringLiteral(raw));
        }
        if (json) return json;
    }
    return null;
}

function extractInitialPlayerResponseFromHtml(html) {
    var markers = [
        "var ytInitialPlayerResponse = ",
        "window['ytInitialPlayerResponse'] = ",
        "window[\"ytInitialPlayerResponse\"] = ",
        "ytInitialPlayerResponse = ",
        "ytplayer.bootstrapPlayerResponse = ",
        "ytplayer.bootstrapPlayerResponse="
    ];
    var text = String(html || "");
    var i;
    for (i = 0; i < markers.length; i++) {
        var index = text.indexOf(markers[i]);
        if (index < 0) continue;
        var start = index + markers[i].length;
        while (start < text.length && /\s/.test(text.charAt(start))) start++;
        var raw = "";
        var json = null;
        if (text.charAt(start) === "{") {
            raw = extractBalancedJson(text, start);
            json = safeJsonParse(raw);
        } else if (text.charAt(start) === "\"" || text.charAt(start) === "'") {
            raw = extractQuotedLiteral(text, start);
            json = safeJsonParse(decodeJsStringLiteral(raw));
        }
        if (json) return json;
    }
    return null;
}

function matchValue(text, pattern) {
    var matched = String(text || "").match(pattern);
    return matched && matched[1] ? matched[1] : "";
}

function extractWebClientConfigFromHtml(html) {
    var apiKey = matchValue(html, /"INNERTUBE_API_KEY":"([^"]+)"/);
    var clientVersion = matchValue(html, /"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
    var visitorData = matchValue(html, /"VISITOR_DATA":"([^"]+)"/);
    return {
        apiKey: apiKey,
        clientVersion: clientVersion,
        visitorData: visitorData
    };
}

function collectRenderers(root, key) {
    var items = [];
    var stack = [root];
    while (stack.length) {
        var node = stack.pop();
        if (!node || typeof node !== "object") continue;
        if (node[key] && typeof node[key] === "object") items.push(node[key]);
        if (Object.prototype.toString.call(node) === "[object Array]") {
            for (var i = node.length - 1; i >= 0; i--) stack.push(node[i]);
        } else {
            for (var prop in node) {
                if (Object.prototype.hasOwnProperty.call(node, prop)) stack.push(node[prop]);
            }
        }
    }
    return items;
}

// YouTube Music prefixes some album / playlist titles with their kind in the
// page language ("Đĩa nhạc - X", "Album - X", "Single - X"). The app shows the
// kind itself: drop a leading "<kind> - " (only with the spaced hyphen/dash).
var KIND_TITLE_PREFIX = /^(?:đĩa nhạc|đĩa đơn|album|single|ep|mini album|playlist|danh sách phát|álbum|sencillo|sencillos|альбом|アルバム|앨범|专辑|專輯)\s+[-\u2013\u2014]\s+(?=\S)/i;
function stripKindPrefix(title) {
    var t = trimText(title || "");
    var stripped = t.replace(KIND_TITLE_PREFIX, "");
    return stripped || t;
}

// "Đĩa đơn • 2025" -> "2025": drop kind-only parts (the app shows the kind itself).
var KIND_ONLY_PART = /^(?:đĩa nhạc|đĩa đơn|album|single|ep|playlist|danh sách phát|nghệ sĩ|artist|bài hát|track|song|video|thể loại|genre)$/i;
var COUNT_ONLY_PART = /^\d[\d.,\s]*\s*(?:bài hát|bài|đài phát sóng|đài phát|đài|tracks?|songs?|stations?)$/i;
var SOURCE_ONLY_PART = /^youtube(?:\s+music)?$/i;
var ARTIST_CONT_PART = /^(?:và\s+|and\s+|&\s*|,\s*|ft\.?\s+|feat\.?\s+)/i;
var DURATION_ONLY_PART = /^\d{1,2}:\d{2}(?::\d{2})?$/;
var COMPACT_COUNT_PART = /^\d[\d.,]*\s*(?:K|M|B|T|N|Tr|Tỉ)$/i;
var METRIC_COUNT_PART = /^\d[\d.,\s]*(?:K|M|B|T|N|Tr|Tỉ)?\s*(?:views?|plays?|subscribers?|subs?|watching|videos?|lượt\s*xem|lượt\s*phát|lượt\s*nghe|người\s*đăng\s*ký|đang\s*xem)$/i;
var METRIC_WORD_PART = /^(?:no\s+views?|không\s+có\s+lượt\s+xem|views?|plays?|lượt\s*xem|lượt\s*phát|lượt\s*nghe)$/i;
var RELATIVE_DATE_PART = /^(?:(?:streamed|premiered|updated)\s+)?\d+\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mos|month|months|y|yr|yrs|year|years)\s*ago$|^(?:(?:phát\s+trực\s+tiếp|công\s+chiếu|cập\s+nhật)\s+)?\d+\s*(?:giây|phút|giờ|ngày|tuần|tháng|năm)\s*trước$|^(?:today|yesterday|just\s+now|hôm\s+nay|hôm\s+qua|vừa\s+xong)$/i;
var YEAR_ONLY_PART = /^(?:19|20)\d{2}$/;

function isNonArtistPart(text) {
    var s = trimText(text || "").replace(/\u00a0/g, " ");
    if (!s) return true;
    if (KIND_ONLY_PART.test(s)) return true;
    if (COUNT_ONLY_PART.test(s)) return true;
    if (DURATION_ONLY_PART.test(s)) return true;
    if (COMPACT_COUNT_PART.test(s)) return true;
    if (METRIC_COUNT_PART.test(s)) return true;
    if (METRIC_WORD_PART.test(s)) return true;
    if (RELATIVE_DATE_PART.test(s)) return true;
    if (YEAR_ONLY_PART.test(s)) return true;
    return false;
}

function isSourceOnlyArtist(name, allowYtMusic) {
    var s = trimText(name || "");
    if (!s) return true;
    if (allowYtMusic) return s.toLowerCase() === "youtube";
    return SOURCE_ONLY_PART.test(s);
}

function browsePageType(ep) {
    var browse = ep && ep.browseEndpoint;
    var cfg = browse && browse.browseEndpointContextSupportedConfigs;
    return (cfg && cfg.browseEndpointContextMusicConfig && cfg.browseEndpointContextMusicConfig.pageType) || "";
}

function isChannelBrowseEndpoint(ep) {
    var browse = ep && ep.browseEndpoint;
    if (!browse || !browse.browseId) return false;
    var pageType = browsePageType(ep);
    if (pageType === "MUSIC_PAGE_TYPE_ARTIST" || pageType === "MUSIC_PAGE_TYPE_USER_CHANNEL") return true;
    var webType = ep.commandMetadata && ep.commandMetadata.webCommandMetadata && ep.commandMetadata.webCommandMetadata.webPageType;
    if (webType === "WEB_PAGE_TYPE_CHANNEL") return true;
    if (/^UC[A-Za-z0-9_-]{22}$/.test(browse.browseId)) return true;
    return false;
}

function isAlbumBrowseEndpoint(ep) {
    var browse = ep && ep.browseEndpoint;
    if (!browse || !browse.browseId) return false;
    var pageType = browsePageType(ep);
    if (pageType === "MUSIC_PAGE_TYPE_ALBUM") return true;
    if (/^MPREb_/.test(browse.browseId)) return true;
    return false;
}

function extractArtistFromRuns(textObj, allowYtMusic) {
    if (!textObj) return { artist: "", channelId: "" };
    if (textObj.runs && textObj.runs.length) {
        var linkedNames = [];
        var linkedChannelId = "";
        var linkedOut = "";
        var hadLinked = false;
        for (var i = 0; i < textObj.runs.length; i++) {
            var run = textObj.runs[i];
            if (!run || !run.text) continue;
            var raw = String(run.text);
            var t = trimText(raw);
            if (!t || /^\s*[\u2022\u00b7]\s*$/.test(raw)) continue;
            var ep = run.navigationEndpoint;
            if (isChannelBrowseEndpoint(ep)) {
                if (!isNonArtistPart(t) && !isSourceOnlyArtist(t, allowYtMusic)) {
                    if (!linkedChannelId) linkedChannelId = ep.browseEndpoint.browseId || "";
                    if (hadLinked && linkedOut && !/(?:,\s*|\s+(?:và|and|&|ft\.?|feat\.?)\s*)$/i.test(linkedOut)) {
                        linkedOut += ", ";
                    }
                    linkedOut += t;
                    linkedNames.push(t);
                    hadLinked = true;
                }
            } else if (hadLinked && /^(?:,|&|và|and|ft\.?|feat\.?)$/i.test(t)) {
                linkedOut += (t === "," ? ", " : " " + t + " ");
            } else if (hadLinked && ARTIST_CONT_PART.test(t) && !isNonArtistPart(t)) {
                linkedOut += (t.charAt(0) === "," ? t : " " + t);
            }
        }
        linkedOut = trimText(linkedOut).replace(/(?:,\s*|\s+(?:và|and|&)\s*)$/i, "");
        if (linkedNames.length && linkedOut && !isNonArtistPart(linkedOut) && !isSourceOnlyArtist(linkedOut, allowYtMusic)) {
            return { artist: linkedOut, channelId: linkedChannelId };
        }
    }
    var plain = getTextValue(textObj);
    if (!plain) return { artist: "", channelId: "" };
    var parts = plain.split(/\s*[\u2022\u00b7]\s*/);
    var clean = [];
    for (var j = 0; j < parts.length; j++) {
        var seg = trimText(parts[j]);
        if (seg && !isNonArtistPart(seg) && !isSourceOnlyArtist(seg, allowYtMusic)) {
            clean.push(seg);
        }
    }
    var merged = mergeArtistParts(clean);
    var a = merged.artist;
    if (!a || isNonArtistPart(a) || isSourceOnlyArtist(a, allowYtMusic)) return { artist: "", channelId: "" };
    var cid = "";
    if (textObj.runs && textObj.runs.length) {
        for (var k = 0; k < textObj.runs.length; k++) {
            var ep2 = textObj.runs[k] && textObj.runs[k].navigationEndpoint;
            if (ep2 && ep2.browseEndpoint && ep2.browseEndpoint.browseId) {
                cid = ep2.browseEndpoint.browseId;
                break;
            }
        }
    }
    return { artist: a, channelId: cid };
}

function parseYtmSubtitleRuns(textObj, allowYtMusic) {
    var result = {
        artist: "",
        channelId: "",
        albumInfo: null,
        plays: 0,
        durationMs: 0,
        extraParts: []
    };
    if (!textObj) return result;
    var plainParts = [];
    var linkedArtist = "";
    var linkedChannelId = "";
    var hadLinked = false;
    var inArtistSegment = false;

    if (textObj.runs && textObj.runs.length) {
        var curText = [];
        function flushCur() {
            var joined = trimText(curText.join(""));
            curText = [];
            if (!joined) return;
            var split = joined.split(/\s*[\u2022\u00b7]\s*/);
            for (var s = 0; s < split.length; s++) {
                var seg = trimText(split[s]);
                if (!seg || KIND_ONLY_PART.test(seg) || COUNT_ONLY_PART.test(seg)) continue;
                if (DURATION_ONLY_PART.test(seg)) {
                    var dm = parseDurationMs(seg);
                    if (dm > 0 && !result.durationMs) result.durationMs = dm;
                    continue;
                }
                var pl = parseCompactPlays(seg);
                if (pl > 0 && !result.plays) {
                    result.plays = pl;
                    continue;
                }
                plainParts.push(seg);
            }
        }
        for (var i = 0; i < textObj.runs.length; i++) {
            var run = textObj.runs[i];
            var raw = run && run.text ? String(run.text) : "";
            if (/^\s*[\u2022\u00b7]\s*$/.test(raw)) {
                flushCur();
                inArtistSegment = false;
                continue;
            }
            var t = trimText(raw);
            var ep = run && run.navigationEndpoint;
            if (isAlbumBrowseEndpoint(ep)) {
                flushCur();
                inArtistSegment = false;
                if (t && !result.albumInfo) {
                    result.albumInfo = { id: ep.browseEndpoint.browseId || "", title: t };
                }
                continue;
            }
            if (isChannelBrowseEndpoint(ep)) {
                flushCur();
                if (t && !isNonArtistPart(t) && !isSourceOnlyArtist(t, allowYtMusic)) {
                    if (!linkedChannelId) linkedChannelId = ep.browseEndpoint.browseId || "";
                    if (hadLinked && linkedArtist && !/(?:,\s*|\s+(?:và|and|&|ft\.?|feat\.?)\s*)$/i.test(linkedArtist)) {
                        linkedArtist += ", ";
                    }
                    linkedArtist += t;
                    hadLinked = true;
                    inArtistSegment = true;
                }
                continue;
            }
            if (inArtistSegment && t) {
                if (/^(?:,|&|và|and|ft\.?|feat\.?)$/i.test(t)) {
                    linkedArtist += (t === "," ? ", " : " " + t + " ");
                    continue;
                }
                if (ARTIST_CONT_PART.test(t) && !isNonArtistPart(t)) {
                    linkedArtist += (t.charAt(0) === "," ? t : " " + t);
                    continue;
                }
            }
            curText.push(raw);
        }
        flushCur();
    } else {
        var rawSplit = trimText(getTextValue(textObj)).split(/\s*[\u2022\u00b7]\s*/);
        for (var r = 0; r < rawSplit.length; r++) {
            var seg2 = trimText(rawSplit[r]);
            if (!seg2 || KIND_ONLY_PART.test(seg2) || COUNT_ONLY_PART.test(seg2)) continue;
            if (DURATION_ONLY_PART.test(seg2)) {
                var dm2 = parseDurationMs(seg2);
                if (dm2 > 0 && !result.durationMs) result.durationMs = dm2;
                continue;
            }
            var pl2 = parseCompactPlays(seg2);
            if (pl2 > 0 && !result.plays) {
                result.plays = pl2;
                continue;
            }
            plainParts.push(seg2);
        }
    }

    linkedArtist = trimText(linkedArtist).replace(/(?:,\s*|\s+(?:và|and|&)\s*)$/i, "");
    if (linkedArtist && !isNonArtistPart(linkedArtist) && !isSourceOnlyArtist(linkedArtist, allowYtMusic)) {
        result.artist = linkedArtist;
        result.channelId = linkedChannelId;
        result.extraParts = plainParts;
        return result;
    }

    var artistIdx = -1;
    for (var p = 0; p < plainParts.length; p++) {
        if (!isNonArtistPart(plainParts[p]) && !isSourceOnlyArtist(plainParts[p], allowYtMusic)) {
            artistIdx = p;
            break;
        }
    }
    if (artistIdx >= 0) {
        var merged = mergeArtistParts(plainParts.slice(artistIdx));
        if (merged.artist && !isNonArtistPart(merged.artist) && !isSourceOnlyArtist(merged.artist, allowYtMusic)) {
            result.artist = merged.artist;
            result.extraParts = plainParts.slice(0, artistIdx).concat(merged.rest);
        } else {
            result.extraParts = plainParts;
        }
    } else {
        result.extraParts = plainParts;
    }
    return result;
}

function parseCompactPlays(text) {
    var s = trimText(text || "").replace(/\u00a0/g, " ");
    var m = s.match(/^([\d.,]+)\s*(N|Tr|Tỉ|T|K|M|B)?\s*(?:lượt phát|lượt nghe|plays?)$/i);
    if (!m) return 0;
    var numStr = m[1];
    var unit = (m[2] || "").toLowerCase();
    var mult = 1;
    if (unit === "n" || unit === "k") mult = 1e3;
    else if (unit === "tr" || unit === "m") mult = 1e6;
    else if (unit === "t" || unit === "tỉ" || unit === "b") mult = 1e9;
    var normalized = mult > 1
        ? numStr.replace(",", ".")
        : numStr.replace(/[.,]/g, "");
    var val = parseFloat(normalized);
    if (!isFinite(val) || val <= 0) return 0;
    return Math.round(val * mult);
}

function mergeArtistParts(parts) {
    if (!parts || !parts.length) return { artist: "", rest: [] };
    var artist = trimText(parts[0] || "");
    var idx = 1;
    while (idx < parts.length) {
        var next = trimText(parts[idx] || "");
        if (!next) { idx++; continue; }
        if (ARTIST_CONT_PART.test(next)) {
            artist = next.charAt(0) === "," ? (artist + next) : (artist + " " + next);
            idx++;
        } else {
            break;
        }
    }
    return { artist: trimText(artist), rest: parts.slice(idx) };
}

function isNoiseSubtitlePart(part, artist) {
    var p = trimText(part || "");
    if (!p) return true;
    if (KIND_ONLY_PART.test(p)) return true;
    if (COUNT_ONLY_PART.test(p)) return true;
    if (SOURCE_ONLY_PART.test(p)) return true;
    if (ARTIST_CONT_PART.test(p)) return true;
    if (artist && p.toLowerCase() === trimText(artist).toLowerCase()) return true;
    return false;
}

function joinExtraParts(parts, artist) {
    var kept = [];
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
        var p = trimText(parts[i] || "");
        if (isNoiseSubtitlePart(p, artist)) continue;
        var key = p.toLowerCase();
        if (seen[key]) continue;
        seen[key] = true;
        kept.push(p);
    }
    return kept.join(" \u00b7 ");
}

function dropKindParts(text) {
    var parts = trimText(text || "").split(/\s*[\u2022\u00b7]\s*/);
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
        if (parts[i] && !KIND_ONLY_PART.test(parts[i]) && !COUNT_ONLY_PART.test(parts[i])) kept.push(parts[i]);
    }
    return kept.join(" \u00b7 ");
}

// The artist / owner of an album or playlist page: the first part of the page
// header subtitle ("Ed Sheeran • Đĩa nhạc"), else its owner text. Kind-only
// parts and counts are not an owner. Returns "" when nothing useful is known.
function detailOwner(initialData) {
    var kindOrCount = /^(đĩa nhạc|đĩa đơn|album|single|ep|playlist|danh sách phát|công khai|riêng tư|không công khai|public|private|unlisted)$|^\d[\d.,\s]*\s*(bài hát|bài|video|song|songs|videos|tracks?)$/i;
    var header = initialData && initialData.header;
    if (!header) return "";
    var old = header.playlistHeaderRenderer;
    if (old) {
        var parts = getTextValue(old.subtitle).split(/\s*[\u2022\u00b7]\s*/);
        for (var i = 0; i < parts.length; i++) {
            if (parts[i] && !kindOrCount.test(parts[i])) return parts[i];
        }
        var owner = getTextValue(old.ownerText);
        return owner && !kindOrCount.test(owner) ? owner : "";
    }
    // Newer playlist header: the first metadata part with an avatar is the owner.
    var vm = header.pageHeaderRenderer && header.pageHeaderRenderer.content && header.pageHeaderRenderer.content.pageHeaderViewModel;
    var rows = vm && vm.metadata && vm.metadata.contentMetadataViewModel && vm.metadata.contentMetadataViewModel.metadataRows;
    var first = rows && rows.length && rows[0].metadataParts;
    if (first) {
        for (var j = 0; j < first.length; j++) {
            var stack = first[j].avatarStack && first[j].avatarStack.avatarStackViewModel;
            var name = stack ? getTextValue(stack.text) : "";
            if (name && !kindOrCount.test(name)) return name;
        }
    }
    return "";
}

function getTextValue(obj) {
    if (!obj) return "";
    if (typeof obj === "string") return trimText(obj);
    if (obj.simpleText) return trimText(obj.simpleText);
    if (obj.runs && obj.runs.length) {
        var out = [];
        for (var i = 0; i < obj.runs.length; i++) {
            if (obj.runs[i] && obj.runs[i].text) out.push(obj.runs[i].text);
        }
        return trimText(out.join(""));
    }
    if (obj.content) return trimText(obj.content);
    return "";
}

function parseDurationMs(durationStr) {
    if (!durationStr) return 0;
    if (typeof durationStr === "number") return durationStr;
    var str = trimText(durationStr);
    if (/^\d+$/.test(str)) return parseInt(str, 10) * 1000;
    var parts = str.split(":");
    if (parts.length === 2) {
        var m = parseInt(parts[0], 10) || 0;
        var s = parseInt(parts[1], 10) || 0;
        return (m * 60 + s) * 1000;
    }
    if (parts.length === 3) {
        var h = parseInt(parts[0], 10) || 0;
        var m2 = parseInt(parts[1], 10) || 0;
        var s2 = parseInt(parts[2], 10) || 0;
        return (h * 3600 + m2 * 60 + s2) * 1000;
    }
    return 0;
}

function extractVideoId(str) {
    var text = trimText(str);
    if (!text) return "";
    if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
    var vMatch = text.match(/[?&]v=([A-Za-z0-9_-]{11})/i);
    if (vMatch) return vMatch[1];
    var shortMatch = text.match(/youtu\.be\/([A-Za-z0-9_-]{11})/i);
    if (shortMatch) return shortMatch[1];
    var embedMatch = text.match(/\/(?:embed|shorts|v)\/([A-Za-z0-9_-]{11})/i);
    if (embedMatch) return embedMatch[1];
    return "";
}

function extractPlaylistId(str) {
    var text = trimText(str);
    if (!text) return "";
    var listMatch = text.match(/[?&]list=([A-Za-z0-9_-]+)/i);
    if (listMatch) return listMatch[1];
    if (/^PL[A-Za-z0-9_-]+$/i.test(text) || /^RD[A-Za-z0-9_-]+$/i.test(text)) return text;
    return "";
}

function extractChannelId(str) {
    var text = trimText(str);
    if (!text) return "";
    var cMatch = text.match(/\/(?:channel|c|user)\/([A-Za-z0-9_-]+)/i);
    if (cMatch) return cMatch[1];
    var atMatch = text.match(/@([A-Za-z0-9_.-]+)/i);
    if (atMatch) return atMatch[1];
    if (/^UC[A-Za-z0-9_-]{22}$/.test(text)) return text;
    return "";
}

function parseCardFromVideoRenderer(renderer) {
    if (!renderer || !renderer.videoId) return null;
    var id = renderer.videoId;
    var title = getTextValue(renderer.title);
    var byline = renderer.ownerText || renderer.longBylineText || renderer.shortBylineText;
    var extracted = extractArtistFromRuns(byline, false);
    var finalArtist = extracted.artist;
    var channelId = extracted.channelId;
    var durationMs = parseDurationMs(getTextValue(renderer.lengthText));
    var thumbnails = renderer.thumbnail && renderer.thumbnail.thumbnails ? renderer.thumbnail.thumbnails : null;
    var artworkUrl = chooseArtworkUrl(thumbnails, id);

    var extra = joinExtraParts([
        getTextValue(renderer.shortViewCountText || renderer.viewCountText),
        getTextValue(renderer.publishedTimeText)
    ], finalArtist);

    var card = {
        kind: "track",
        id: id,
        title: title || "Untitled",
        artists: finalArtist ? [{ id: channelId || "", title: finalArtist }] : [],
        artworkUrl: artworkUrl,
        webUrl: YT_BASE + "/watch?v=" + id
    };
    if (finalArtist) card.artist = finalArtist;
    if (extra) card.subtitle = extra;
    if (durationMs > 0) card.durationMs = durationMs;
    return card;
}

function lockupPartChannelId(textObj) {
    var runs = textObj && textObj.commandRuns ? textObj.commandRuns : [];
    for (var i = 0; i < runs.length; i++) {
        var cmd = runs[i] && runs[i].onTap && runs[i].onTap.innertubeCommand;
        if (isChannelBrowseEndpoint(cmd)) {
            return cmd.browseEndpoint.browseId || "";
        }
    }
    return "";
}

function lockupPartAlbumId(textObj) {
    var runs = textObj && textObj.commandRuns ? textObj.commandRuns : [];
    for (var i = 0; i < runs.length; i++) {
        var cmd = runs[i] && runs[i].onTap && runs[i].onTap.innertubeCommand;
        if (isAlbumBrowseEndpoint(cmd)) {
            return cmd.browseEndpoint.browseId || "";
        }
    }
    return "";
}

function parseCardFromLockup(lockup) {
    if (!lockup) return null;
    var id = lockup.contentId || "";
    var isPlaylist = false;
    if (lockup.contentType === "LOCKUP_CONTENT_TYPE_PLAYLIST" || /^RD|PL|VL/.test(id)) {
        isPlaylist = true;
    }
    if (!id && lockup.rendererContext && lockup.rendererContext.commandContext) {
        var onTap = lockup.rendererContext.commandContext.onTap;
        if (onTap && onTap.innertubeCommand) {
            if (onTap.innertubeCommand.watchEndpoint) {
                id = onTap.innertubeCommand.watchEndpoint.videoId || "";
            } else if (onTap.innertubeCommand.watchPlaylistEndpoint) {
                id = onTap.innertubeCommand.watchPlaylistEndpoint.playlistId || "";
                isPlaylist = true;
            }
        }
    }
    if (!id) return null;

    var title = "";
    if (lockup.metadata && lockup.metadata.lockupMetadataViewModel) {
        title = getTextValue(lockup.metadata.lockupMetadataViewModel.title);
    }
    if (!title && lockup.rendererContext && lockup.rendererContext.accessibilityContext) {
        title = lockup.rendererContext.accessibilityContext.label || "";
    }

    // Only a playlist / album title carries the kind prefix, never a song or video title.
    if (isPlaylist) title = stripKindPrefix(title);

    var metaParts = [];
    var linkedArtistParts = [];
    var channelId = "";
    var albumInfo = null;
    var plays = 0;
    var metaDurationMs = 0;

    if (lockup.metadata && lockup.metadata.lockupMetadataViewModel) {
        var vm = lockup.metadata.lockupMetadataViewModel;
        var rows = vm.metadataRows
            || (vm.metadata && vm.metadata.contentMetadataViewModel && vm.metadata.contentMetadataViewModel.metadataRows)
            || [];
        var maxRows = isPlaylist ? Math.min(rows.length, 1) : rows.length;
        for (var r = 0; r < maxRows; r++) {
            var parts = rows[r] && rows[r].metadataParts ? rows[r].metadataParts : [];
            for (var p = 0; p < parts.length; p++) {
                var textObj = parts[p] && parts[p].text;
                var txt = getTextValue(textObj);
                if (!txt) continue;
                var partCid = lockupPartChannelId(textObj);
                var partAid = !partCid ? lockupPartAlbumId(textObj) : "";
                var split = txt.split(/\s*[\u2022\u00b7]\s*/);
                for (var sp = 0; sp < split.length; sp++) {
                    var seg = trimText(split[sp]);
                    if (!seg || KIND_ONLY_PART.test(seg) || COUNT_ONLY_PART.test(seg)) continue;
                    if (partAid && !albumInfo) {
                        albumInfo = { id: partAid, title: seg };
                        continue;
                    }
                    if (partCid && !isNonArtistPart(seg) && !isSourceOnlyArtist(seg, isPlaylist)) {
                        if (!channelId) channelId = partCid;
                        linkedArtistParts.push(seg);
                        continue;
                    }
                    if (DURATION_ONLY_PART.test(seg)) {
                        var dm = parseDurationMs(seg);
                        if (dm > 0 && !metaDurationMs) metaDurationMs = dm;
                        continue;
                    }
                    var pl = parseCompactPlays(seg);
                    if (pl > 0 && !plays) {
                        plays = pl;
                        continue;
                    }
                    metaParts.push(seg);
                }
            }
        }
    }

    var artist = "";
    var restParts = [];
    if (linkedArtistParts.length) {
        var mergedLinked = mergeArtistParts(linkedArtistParts);
        artist = mergedLinked.artist;
        if (mergedLinked.rest.length) {
            artist = artist ? (artist + ", " + mergedLinked.rest.join(", ")) : mergedLinked.rest.join(", ");
        }
        restParts = metaParts;
    } else {
        var artistIdx = -1;
        for (var mp = 0; mp < metaParts.length; mp++) {
            if (!isNonArtistPart(metaParts[mp]) && !isSourceOnlyArtist(metaParts[mp], isPlaylist)) {
                artistIdx = mp;
                break;
            }
        }
        if (artistIdx >= 0) {
            var merged = mergeArtistParts(metaParts.slice(artistIdx));
            if (merged.artist && !isNonArtistPart(merged.artist) && !isSourceOnlyArtist(merged.artist, isPlaylist)) {
                artist = merged.artist;
                restParts = metaParts.slice(0, artistIdx).concat(merged.rest);
            } else {
                restParts = metaParts;
            }
        } else {
            restParts = metaParts;
        }
    }

    var extra = joinExtraParts(restParts, artist);

    var durationMs = 0;
    var thumbnails = null;
    var contentImage = lockup.contentImage;
    if (contentImage) {
        if (contentImage.thumbnailViewModel && contentImage.thumbnailViewModel.image && contentImage.thumbnailViewModel.image.sources) {
            thumbnails = contentImage.thumbnailViewModel.image.sources;
        } else if (contentImage.image && contentImage.image.sources) {
            thumbnails = contentImage.image.sources;
        } else if (contentImage.collectionThumbnailViewModel && contentImage.collectionThumbnailViewModel.primaryThumbnail && contentImage.collectionThumbnailViewModel.primaryThumbnail.thumbnailViewModel) {
            var primary = contentImage.collectionThumbnailViewModel.primaryThumbnail.thumbnailViewModel;
            if (primary.image && primary.image.sources) {
                thumbnails = primary.image.sources;
            }
        }

        var overlays = (contentImage.thumbnailViewModel && contentImage.thumbnailViewModel.overlays) || contentImage.overlays || [];
        for (var i = 0; i < overlays.length; i++) {
            var badges = overlays[i].thumbnailBottomOverlayViewModel ? overlays[i].thumbnailBottomOverlayViewModel.badges : [];
            for (var j = 0; j < (badges || []).length; j++) {
                var badge = badges[j].thumbnailBadgeViewModel;
                if (badge && badge.text) {
                    var d = parseDurationMs(getTextValue(badge.text));
                    if (d > 0) durationMs = d;
                }
            }
        }
    }
    if (!durationMs && metaDurationMs > 0) durationMs = metaDurationMs;
    var artworkUrl = chooseArtworkUrl(thumbnails, id);

    if (isPlaylist) {
        var plCard = {
            kind: "playlist",
            id: id,
            title: title || "Playlist",
            artworkUrl: artworkUrl,
            webUrl: YT_BASE + "/playlist?list=" + id
        };
        if (artist) plCard.artist = artist;
        if (extra) plCard.subtitle = extra;
        return plCard;
    }

    var trackCard = {
        kind: "track",
        id: id,
        title: title || "Untitled",
        artists: artist ? [{ id: channelId || "", title: artist }] : [],
        artworkUrl: artworkUrl,
        webUrl: YT_BASE + "/watch?v=" + id
    };
    if (artist) trackCard.artist = artist;
    if (albumInfo && albumInfo.title) {
        trackCard.album = albumInfo.title;
        if (albumInfo.id) trackCard.albums = [{ id: albumInfo.id, title: albumInfo.title }];
    }
    if (plays > 0) trackCard.plays = plays;
    if (extra) trackCard.subtitle = extra;
    if (durationMs > 0) trackCard.durationMs = durationMs;
    return trackCard;
}

function parseMusicCardShelf(renderer) {
    if (!renderer) return null;
    var titleObj = renderer.title;
    var title = getTextValue(titleObj);
    if (!title) return null;

    var ep = renderer.onTap || null;
    if (!ep && titleObj && titleObj.runs && titleObj.runs.length) {
        for (var i = 0; i < titleObj.runs.length; i++) {
            if (titleObj.runs[i] && titleObj.runs[i].navigationEndpoint) {
                ep = titleObj.runs[i].navigationEndpoint;
                break;
            }
        }
    }

    var thumbs = null;
    if (renderer.thumbnail && renderer.thumbnail.musicThumbnailRenderer) {
        var tn = renderer.thumbnail.musicThumbnailRenderer.thumbnail;
        thumbs = tn && tn.thumbnails ? tn.thumbnails : null;
    }

    var videoId = ep && ep.watchEndpoint && ep.watchEndpoint.videoId;
    var browse = ep && ep.browseEndpoint;
    var browseId = browse && browse.browseId ? browse.browseId : "";
    var pageType = browsePageType(ep);

    if (videoId) {
        var parsed = parseYtmSubtitleRuns(renderer.subtitle, false);
        var filteredExtra = [];
        for (var e = 0; e < parsed.extraParts.length; e++) {
            if (parsed.albumInfo && parsed.extraParts[e].toLowerCase() === parsed.albumInfo.title.toLowerCase()) continue;
            filteredExtra.push(parsed.extraParts[e]);
        }
        var extra = joinExtraParts(filteredExtra, parsed.artist);
        var trackCard = {
            kind: "track",
            id: videoId,
            title: title,
            artists: parsed.artist ? [{ id: parsed.channelId || "", title: parsed.artist }] : [],
            artworkUrl: chooseArtworkUrl(thumbs, videoId),
            webUrl: YT_BASE + "/watch?v=" + videoId
        };
        if (parsed.artist) trackCard.artist = parsed.artist;
        if (parsed.albumInfo && parsed.albumInfo.title) {
            trackCard.album = parsed.albumInfo.title;
            if (parsed.albumInfo.id) trackCard.albums = [{ id: parsed.albumInfo.id, title: parsed.albumInfo.title }];
        }
        if (parsed.plays > 0) trackCard.plays = parsed.plays;
        if (extra) trackCard.subtitle = extra;
        if (parsed.durationMs > 0) trackCard.durationMs = parsed.durationMs;
        return trackCard;
    }

    if (pageType === "MUSIC_PAGE_TYPE_ARTIST" || /^UC[A-Za-z0-9_-]{22}$/.test(browseId)) {
        if (!browseId) return null;
        var aParsed = parseYtmSubtitleRuns(renderer.subtitle, false);
        var aExtra = joinExtraParts(aParsed.extraParts, title);
        var artistCard = {
            kind: "artist",
            id: browseId,
            title: title,
            artworkUrl: chooseAvatarUrl(thumbs) || chooseArtworkUrl(thumbs, browseId),
            webUrl: YT_BASE + "/channel/" + browseId
        };
        if (aExtra) artistCard.subtitle = aExtra;
        return artistCard;
    }

    if (pageType === "MUSIC_PAGE_TYPE_ALBUM" || /^MPREb_/.test(browseId)) {
        var m = JSON.stringify(renderer).match(/"playlistId":"(OLAK5uy_[A-Za-z0-9_-]+)"/);
        if (!m) return null;
        var albParsed = parseYtmSubtitleRuns(renderer.subtitle, false);
        var albExtra = joinExtraParts(albParsed.extraParts, albParsed.artist);
        var albCard = {
            kind: "album",
            id: m[1],
            title: stripKindPrefix(title),
            artworkUrl: chooseArtworkUrl(thumbs, m[1]),
            webUrl: YT_BASE + "/playlist?list=" + m[1]
        };
        if (albParsed.artist) {
            albCard.artist = albParsed.artist;
            albCard.artists = [{ id: albParsed.channelId || "", title: albParsed.artist }];
        }
        if (albExtra) albCard.subtitle = albExtra;
        return albCard;
    }

    if (/^VL(PL|OLAK5uy_|RDCLAK5uy_)/.test(browseId) || (pageType === "MUSIC_PAGE_TYPE_PLAYLIST" && /^VL/.test(browseId))) {
        var listId = browseId.replace(/^VL/, "");
        var plParsed = parseYtmSubtitleRuns(renderer.subtitle, true);
        var plExtra = joinExtraParts(plParsed.extraParts, plParsed.artist);
        var plCard = {
            kind: "playlist",
            id: listId,
            title: stripKindPrefix(title),
            artworkUrl: chooseArtworkUrl(thumbs, listId),
            webUrl: YT_BASE + "/playlist?list=" + listId
        };
        if (plParsed.artist) {
            plCard.artist = plParsed.artist;
            plCard.artists = [{ id: plParsed.channelId || "", title: plParsed.artist }];
        }
        if (plExtra) plCard.subtitle = plExtra;
        return plCard;
    }

    return null;
}

function parseCardFromPlaylistRenderer(renderer) {
    if (!renderer || !renderer.playlistId) return null;
    var id = renderer.playlistId;
    var title = stripKindPrefix(getTextValue(renderer.title));
    var extracted = extractArtistFromRuns(renderer.longBylineText || renderer.shortBylineText, true);
    var artist = extracted.artist;
    var thumbnails = (renderer.thumbnails && renderer.thumbnails.length ? renderer.thumbnails[0].thumbnails : null)
        || (renderer.thumbnail && renderer.thumbnail.thumbnails ? renderer.thumbnail.thumbnails : null);

    var card = {
        kind: "playlist",
        id: id,
        title: title || "Playlist",
        artworkUrl: chooseArtworkUrl(thumbnails, id),
        webUrl: YT_BASE + "/playlist?list=" + id
    };
    if (artist) card.artist = artist;
    return card;
}

function parseCardFromChannelRenderer(renderer) {
    if (!renderer || !renderer.channelId) return null;
    var id = renderer.channelId;
    var title = getTextValue(renderer.title);
    var sub = getTextValue(renderer.subscriberCountText);
    var thumbnails = renderer.thumbnail && renderer.thumbnail.thumbnails ? renderer.thumbnail.thumbnails : null;

    var card = {
        kind: "artist",
        id: id,
        title: title || "YouTube Channel",
        artworkUrl: chooseAvatarUrl(thumbnails) || chooseArtworkUrl(thumbnails, id),
        webUrl: YT_BASE + "/channel/" + id
    };
    if (sub && !isNoiseSubtitlePart(sub, title)) card.subtitle = sub;
    return card;
}

function parseCardFromOfficialCard(vm) {
    var header = vm && vm.header && vm.header.pageHeaderViewModel;
    if (!header) return null;

    var title = getTextValue(
        header.title && header.title.dynamicTextViewModel
            ? header.title.dynamicTextViewModel.text
            : header.title
    );

    var id = "";
    var endpoints = collectRenderers(header, "browseEndpoint");
    for (var i = 0; i < endpoints.length; i++) {
        var bid = endpoints[i] && endpoints[i].browseId ? trimText(endpoints[i].browseId) : "";
        if (/^UC[A-Za-z0-9_-]{22}$/.test(bid)) {
            id = bid;
            break;
        }
    }
    if (!id) return null;

    var thumbnails = (header.image && header.image.contentPreviewImageViewModel && header.image.contentPreviewImageViewModel.image && header.image.contentPreviewImageViewModel.image.sources)
        || (header.image && header.image.decoratedAvatarViewModel && header.image.decoratedAvatarViewModel.avatar && header.image.decoratedAvatarViewModel.avatar.avatarViewModel && header.image.decoratedAvatarViewModel.avatar.avatarViewModel.image && header.image.decoratedAvatarViewModel.avatar.avatarViewModel.image.sources)
        || null;

    var sub = "";
    var rows = header.metadata && header.metadata.contentMetadataViewModel && header.metadata.contentMetadataViewModel.metadataRows;
    if (rows && rows.length) {
        for (var r = 0; r < rows.length && !sub; r++) {
            var parts = rows[r] && rows[r].metadataParts ? rows[r].metadataParts : [];
            for (var p = 0; p < parts.length; p++) {
                var text = getTextValue(parts[p] && parts[p].text);
                if (text && /subscriber|người đăng ký/i.test(text)) {
                    sub = text;
                    break;
                }
            }
        }
    }

    var card = {
        kind: "artist",
        id: id,
        title: title || "YouTube Channel",
        artworkUrl: chooseAvatarUrl(thumbnails),
        webUrl: YT_BASE + "/channel/" + id
    };
    if (sub && !isNoiseSubtitlePart(sub, title)) card.subtitle = sub;
    return card;
}

function parseCardsFromInitialData(initialData) {
    var items = [];
    var seen = {};
    var continuationToken = null;

    // Continuation token
    var continuations = collectRenderers(initialData, "continuationItemRenderer");
    for (var c = 0; c < continuations.length; c++) {
        var cont = continuations[c];
        if (cont && cont.continuationEndpoint && cont.continuationEndpoint.continuationCommand) {
            continuationToken = cont.continuationEndpoint.continuationCommand.token || null;
            if (continuationToken) break;
        }
    }

    // Video renderers
    var videoRenderers = collectRenderers(initialData, "videoRenderer");
    for (var i = 0; i < videoRenderers.length; i++) {
        var card = parseCardFromVideoRenderer(videoRenderers[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    // Compact video renderers (used in watch next/related)
    var compactRenderers = collectRenderers(initialData, "compactVideoRenderer");
    for (var k = 0; k < compactRenderers.length; k++) {
        var cCard = parseCardFromVideoRenderer(compactRenderers[k]);
        if (cCard && !seen[cCard.id]) {
            seen[cCard.id] = true;
            items.push(cCard);
        }
    }

    // LockupViewModels
    var lockups = collectRenderers(initialData, "lockupViewModel");
    for (var j = 0; j < lockups.length; j++) {
        var lockupCard = parseCardFromLockup(lockups[j]);
        if (lockupCard && !seen[lockupCard.id]) {
            seen[lockupCard.id] = true;
            items.push(lockupCard);
        }
    }

    return {
        items: items,
        next: continuationToken
    };
}

function buildPreferredHeaders(headers) {
    var out = {
        "Referer": YT_BASE + "/",
        "Accept-Language": YT_PREFERRED_HL + ",en;q=0.9"
    };
    headers = headers || {};
    for (var k in headers) {
        if (Object.prototype.hasOwnProperty.call(headers, k)) out[k] = headers[k];
    }
    return out;
}

// Storage helper: prefers cacheStorage (1 MiB), falls back to localStorage (64 KiB)
var CACHE_PREFIX = "yt:";

function getStorage() {
    if (typeof cacheStorage !== "undefined" && cacheStorage) {
        return cacheStorage;
    }
    if (typeof localStorage !== "undefined" && localStorage) {
        return localStorage;
    }
    return null;
}

function cacheGet(key) {
    var store = getStorage();
    if (!store) return null;
    try {
        var raw = store.getItem(CACHE_PREFIX + key);
        if (!raw) return null;
        var entry = safeJsonParse(raw);
        if (!entry || !entry.e || entry.e < Date.now()) {
            try {
                store.removeItem(CACHE_PREFIX + key);
            } catch (ignored) {}
            return null;
        }
        return entry.v;
    } catch (e) {
        return null;
    }
}

function cacheSet(key, value, ttlMs) {
    var store = getStorage();
    if (!store) return;
    try {
        var entry = {
            v: value,
            e: Date.now() + (ttlMs || 300000)
        };
        var raw = JSON.stringify(entry);
        try {
            store.setItem(CACHE_PREFIX + key, raw);
        } catch (quotaError) {
            // If quota exceeded, silently ignore and continue without caching
        }
    } catch (e) {}
}

function cacheRemove(key) {
    var store = getStorage();
    if (!store) return;
    try {
        store.removeItem(CACHE_PREFIX + key);
    } catch (ignored) {}
}

// Artwork helpers: ensures no letterboxed 4:3 hqdefault.jpg is used
function sanitizeArtworkUrl(url, videoId) {
    var str = String(url || "");
    if (!str && videoId) {
        return "https://i.ytimg.com/vi/" + videoId + "/hq720.jpg";
    }
    if (str.indexOf("hqdefault") !== -1) {
        str = str.replace(/\/hqdefault\./g, "/hq720.");
        if (str.indexOf("hqdefault") !== -1) {
            str = str.replace(/hqdefault/g, "hq720");
        }
    }
    return str;
}

// Channel / artist avatar: the largest variant, https, on a declared host,
// always rewritten to 512 px. Google image urls end in a size parameter
// ("=s88-c-k-...", "=w544-h544-p-l90-rj"); it is replaced by "=s512-c"
// (square crop), which any variant of the same image accepts.
function chooseAvatarUrl(thumbnails) {
    if (!thumbnails || !thumbnails.length) return "";
    var best = null;
    var bestW = -1;
    for (var i = 0; i < thumbnails.length; i++) {
        var t = thumbnails[i];
        if (!t || !t.url) continue;
        var w = t.width || 0;
        if (w >= bestW) { best = t; bestW = w; }
    }
    var url = String((best || {}).url || "");
    if (!url) return "";
    if (url.indexOf("//") === 0) url = "https:" + url;
    url = url.replace(/^http:\/\//, "https://");
    // One host serves every Google image; yt3.googleusercontent.com is declared.
    url = url.replace(/^https:\/\/(?:yt3\.ggpht\.com|lh\d+\.googleusercontent\.com)\//, "https://yt3.googleusercontent.com/");
    if (/^https:\/\/yt3\.googleusercontent\.com\//.test(url)) {
        // Any size parameter becomes =s512-c, whatever variant was largest: a
        // tiny one (88 px) would look blurry, and the image is served at 512.
        var m = url.match(/=(?:s\d+|w\d+-h\d+)(?:-[^=?\/]*)?$/);
        url = (m ? url.slice(0, m.index) : url) + "=s512-c";
    }
    return url;
}

function chooseArtworkUrl(thumbnails, videoId) {
    if (!thumbnails || !thumbnails.length) {
        return sanitizeArtworkUrl("", videoId);
    }

    // 1. Prioritize square thumbnail (album art, playlist art).
    // Prefer the largest square in [300, 800] px (e.g. 640x640 sddefault.jpg
    // instead of 1200x1200 maxresdefault.jpg, which i9.ytimg.com serves as
    // >2 MiB PNGs that exceed the app's cover download limit).
    var bestSquare = null;
    var largestSquare = null;
    for (var i = 0; i < thumbnails.length; i++) {
        var t = thumbnails[i];
        if (t && t.url && t.width && t.height && Math.abs(t.width - t.height) <= 2) {
            var w = t.width || 0;
            if (w >= 300 && w <= 800 && (!bestSquare || w > (bestSquare.width || 0))) {
                bestSquare = t;
            }
            if (!largestSquare || w > (largestSquare.width || 0)) {
                largestSquare = t;
            }
        }
    }
    var squareThumb = bestSquare || largestSquare;
    if (squareThumb && squareThumb.url) {
        return sanitizeArtworkUrl(squareThumb.url, videoId);
    }

    // 2. Look for hq720 or non-hqdefault
    var bestThumb = null;
    for (var j = thumbnails.length - 1; j >= 0; j--) {
        var thumb = thumbnails[j];
        if (!thumb || !thumb.url) continue;
        var u = String(thumb.url);
        if (u.indexOf("hq720") !== -1) {
            return sanitizeArtworkUrl(u, videoId);
        }
        if (u.indexOf("hqdefault") === -1 && !bestThumb) {
            bestThumb = thumb;
        }
    }

    if (bestThumb && bestThumb.url) {
        return sanitizeArtworkUrl(bestThumb.url, videoId);
    }

    var last = thumbnails[thumbnails.length - 1];
    var lastUrl = last && last.url ? last.url : (typeof last === "string" ? last : "");
    return sanitizeArtworkUrl(lastUrl, videoId);
}

function buildPlayerClientContext(client) {
    var src = client && client.context ? client.context : {};
    var out = {};
    for (var k in src) {
        if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    }
    if (!out.hl) out.hl = YT_PREFERRED_HL;
    if (!out.gl) out.gl = YT_PREFERRED_GL;
    if (!out.acceptLanguage) out.acceptLanguage = YT_PREFERRED_HL;
    if (typeof out.utcOffsetMinutes === "undefined") out.utcOffsetMinutes = 420;
    return out;
}

function postPlayer(videoId, contextInfo, client) {
    client = client || VISIONOS_CLIENT;
    var bodyObject = {
        videoId: videoId,
        contentCheckOk: true,
        racyCheckOk: true,
        context: {
            client: buildPlayerClientContext(client)
        }
    };
    if (client.name === "ANDROID_LEGACY" || /^(?:WEB|TV)/.test(client.name)) {
        bodyObject.playbackContext = { contentPlaybackContext: { html5Preference: "HTML5_PREF_WANTS" } };
        if (contextInfo.signatureTimestamp) {
            bodyObject.playbackContext.contentPlaybackContext.signatureTimestamp = contextInfo.signatureTimestamp;
        }
    }
    var requestHeaders = {
        "Content-Type": "application/json",
        "X-YouTube-Client-Name": client.clientNum,
        "X-YouTube-Client-Version": client.clientVersion,
        "Origin": YT_BASE,
        "Accept-Language": YT_PREFERRED_HL + ",en;q=0.9",
        "User-Agent": client.userAgent
    };
    if (contextInfo.visitorData) {
        requestHeaders["X-Goog-Visitor-Id"] = contextInfo.visitorData;
    }
    var apiUrl = YT_BASE + "/youtubei/v1/player?prettyPrint=false";
    if (contextInfo.apiKey) {
        apiUrl += "&key=" + contextInfo.apiKey;
    }
    var response = fetch(apiUrl, {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify(bodyObject)
    });
    var text = "";
    try {
        text = response.text();
    } catch (e) {}
    var json = safeJsonParse(text) || {};
    return {
        status: response.status,
        ok: response.ok,
        json: json,
        client: client
    };
}

// Vietnamese compact count: 850, 12,4 N (nghìn), 12,4 Tr (triệu), 1,2 Tỉ. "" when unknown.
function compactCountVi(n) {
    n = Number(n);
    if (!isFinite(n) || n <= 0) return "";
    var units = [[1e9, " Tỉ"], [1e6, " Tr"], [1e3, " N"]];
    for (var i = 0; i < units.length; i++) {
        if (n < units[i][0]) continue;
        var v = Math.round(n / units[i][0] * 10) / 10;
        // Unit is chosen after rounding: 999,950 is "1 Tr", not "1000 N".
        if (v >= 1000 && i > 0) { v = 1; i--; }
        return String(v).replace(".", ",") + units[i][1];
    }
    return String(Math.floor(n));
}

// "12,4 Tr người theo dõi", or "" when the count is unknown.
function followersText(n) {
    var c = compactCountVi(n);
    return c ? (c + " người theo dõi") : "";
}
