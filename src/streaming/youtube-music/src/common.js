var IS_MUSIC_SOURCE = true;
var YT_BASE = "https://www.youtube.com";
var YTM_BASE = "https://music.youtube.com";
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
    AUTH: "auth",
    RESTRICTED: "restricted",
    LIVE: "live",
    UNAVAILABLE: "unavailable",
    UNSUPPORTED: "unsupported",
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
var ARTIST_CONT_PART = /^(?:và\s+|and\s+|&\s*|,\s*|x\s+|\u00d7\s+|ft\.?\s+|feat\.?\s+)/i;
var ARTIST_SEP_TOKEN = /^(?:,|&|\+|x|\u00d7|và|and|with|ft\.?|feat\.?|featuring)$/i;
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

function looksLikeDescription(text) {
    var s = trimText(text || "").replace(/\u00a0/g, " ");
    if (!s) return false;
    if (/https?:\/\/|\bwww\./i.test(s)) return true;
    if (s.length > 100) return true;
    var segs = s.split(/\s*(?:,|&|\band\b|\bvà\b|\bft\.?|\bfeat\.?)\s*/i);
    for (var i = 0; i < segs.length; i++) {
        if (trimText(segs[i]).length > 60) return true;
    }
    var clean = s.replace(/\b(?:ft|feat|mr|mrs|ms|dr|jr|sr|st|vs|vol|no|inc|ltd|co|prod)\./gi, "");
    if (clean.length > 25 && /[a-z\u00C0-\u024F]{3,}\.\s+\S/i.test(clean)) return true;
    if (clean.length > 25 && /\s\S+.*\s\S+\.$/.test(clean)) return true;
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
    if (pageType) {
        return pageType === "MUSIC_PAGE_TYPE_ARTIST" || pageType === "MUSIC_PAGE_TYPE_USER_CHANNEL";
    }
    var webMeta = ep.commandMetadata && ep.commandMetadata.webCommandMetadata;
    var webType = webMeta && webMeta.webPageType;
    var url = (webMeta && webMeta.url) || browse.canonicalBaseUrl || "";
    if (url && /\/(?:playlists|videos|streams|shorts|podcasts|releases|community|posts|channels|about|featured|store|search)(?:[/?#]|$)/i.test(url)) {
        return false;
    }
    if (webType) {
        return webType === "WEB_PAGE_TYPE_CHANNEL";
    }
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

function pushBulletSplitTokens(tokens, rawText, rowIndex) {
    if (!rawText) return;
    var parts = String(rawText).split(/(\s*[\u2022\u00b7]\s*)/);
    for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        if (!p) continue;
        if (/^\s*[\u2022\u00b7]\s*$/.test(p)) {
            tokens.push({ isBullet: true, rowIndex: rowIndex });
        } else if (trimText(p)) {
            tokens.push({ text: p, rowIndex: rowIndex });
        }
    }
}

function pushCommandRunTokens(tokens, textObj, rowIndex, isAvatar, fallbackChannelId, avatarCount) {
    var txt = getTextValue(textObj);
    if (!txt) return;
    var runs = textObj && textObj.commandRuns ? textObj.commandRuns : [];
    if (isAvatar) {
        var avCid = "";
        var names = [];
        for (var a = 0; a < runs.length; a++) {
            var aCmd = runs[a] && runs[a].onTap && runs[a].onTap.innertubeCommand;
            if (!isChannelBrowseEndpoint(aCmd)) continue;
            var id = aCmd.browseEndpoint.browseId || "";
            if (!avCid) avCid = id;
            var from = runs[a].startIndex || 0;
            var name = typeof runs[a].length === "number" ? trimText(txt.slice(from, from + runs[a].length)) : "";
            if (name && name !== txt) names.push({ id: id, title: name });
        }
        tokens.push({
            text: txt, channelId: avCid || fallbackChannelId || "", isAvatar: true, rowIndex: rowIndex,
            names: names.length > 1 ? names : null,
            // One text for several people: no single person's ID belongs to it.
            shared: avatarCount > 1 || names.length > 0
        });
        return;
    }
    if (!runs.length) {
        pushBulletSplitTokens(tokens, txt, rowIndex);
        return;
    }
    // Single commandRun covering the entire text (or without explicit slice bounds): keep whole without splitting on bullet.
    var hasSlice = false;
    for (var r = 0; r < runs.length; r++) {
        var st = typeof runs[r].startIndex === "number" ? runs[r].startIndex : 0;
        var ln = typeof runs[r].length === "number" ? runs[r].length : txt.length;
        if (st > 0 || st + ln < txt.length) {
            hasSlice = true;
            break;
        }
    }
    if (!hasSlice) {
        var cid = "";
        var aid = "";
        var hasCmd = false;
        for (var c = 0; c < runs.length; c++) {
            var cmd = runs[c] && runs[c].onTap && runs[c].onTap.innertubeCommand;
            if (!cmd) continue;
            hasCmd = true;
            if (isChannelBrowseEndpoint(cmd)) { cid = cmd.browseEndpoint.browseId || ""; break; }
            if (isAlbumBrowseEndpoint(cmd)) { aid = cmd.browseEndpoint.browseId || ""; break; }
        }
        if (cid) {
            tokens.push({ text: txt, channelId: cid, rowIndex: rowIndex });
        } else if (aid) {
            tokens.push({ text: txt, albumId: aid, rowIndex: rowIndex });
        } else if (hasCmd) {
            tokens.push({ text: txt, isOtherLink: true, rowIndex: rowIndex });
        } else {
            pushBulletSplitTokens(tokens, txt, rowIndex);
        }
        return;
    }
    // Partial commandRuns: emit each linked slice and bullet-split unlinked gaps.
    var sorted = runs.slice().sort(function(x, y) { return (x.startIndex || 0) - (y.startIndex || 0); });
    var cursor = 0;
    for (var s = 0; s < sorted.length; s++) {
        var run = sorted[s];
        var start = typeof run.startIndex === "number" ? run.startIndex : 0;
        var len = typeof run.length === "number" ? run.length : (txt.length - start);
        if (start < cursor) continue;
        if (start > cursor) {
            pushBulletSplitTokens(tokens, txt.slice(cursor, start), rowIndex);
        }
        var sliceText = txt.slice(start, start + len);
        var sCmd = run && run.onTap && run.onTap.innertubeCommand;
        if (trimText(sliceText)) {
            if (isChannelBrowseEndpoint(sCmd)) {
                tokens.push({ text: sliceText, channelId: sCmd.browseEndpoint.browseId || "", rowIndex: rowIndex });
            } else if (isAlbumBrowseEndpoint(sCmd)) {
                tokens.push({ text: sliceText, albumId: sCmd.browseEndpoint.browseId || "", rowIndex: rowIndex });
            } else if (sCmd) {
                tokens.push({ text: sliceText, isOtherLink: true, rowIndex: rowIndex });
            } else {
                pushBulletSplitTokens(tokens, sliceText, rowIndex);
            }
        }
        cursor = start + len;
    }
    if (cursor < txt.length) {
        pushBulletSplitTokens(tokens, txt.slice(cursor), rowIndex);
    }
}

function tokensFromRuns(textObj) {
    var tokens = [];
    if (!textObj) return tokens;
    if (textObj.runs && textObj.runs.length) {
        for (var i = 0; i < textObj.runs.length; i++) {
            var run = textObj.runs[i];
            var raw = run && run.text ? String(run.text) : "";
            if (!raw) continue;
            var ep = run && run.navigationEndpoint;
            if (isChannelBrowseEndpoint(ep)) {
                tokens.push({ text: raw, channelId: ep.browseEndpoint.browseId || "", rowIndex: 0 });
            } else if (isAlbumBrowseEndpoint(ep)) {
                tokens.push({ text: raw, albumId: ep.browseEndpoint.browseId || "", rowIndex: 0 });
            } else if (ep && (ep.browseEndpoint || ep.watchEndpoint || ep.urlEndpoint)) {
                tokens.push({ text: raw, isOtherLink: true, rowIndex: 0 });
            } else {
                pushBulletSplitTokens(tokens, raw, 0);
            }
        }
        return tokens;
    }
    pushCommandRunTokens(tokens, textObj, 0, false, "");
    return tokens;
}

// One `artists` entry per linked person; plain text of the artist line has no ID.
function pushLinkedArtist(list, token, name) {
    if (token.names) {
        for (var i = 0; i < token.names.length; i++) list.push(token.names[i]);
    } else {
        list.push(token.shared || !token.channelId ? { title: name } : { id: token.channelId, title: name });
    }
}

// Unlinked text next to links: drop the joining words ("& Bob" -> "Bob", "và 2 người khác" -> nothing).
// A joining word is one only with a space on its outer side, else it is the name ("Lil Nas X").
function pushUnlinkedArtist(list, raw, hasSeparator) {
    var name = trimText(raw);
    if (/^[,&+]/.test(name) || (/^\s/.test(raw) && !hasSeparator)) name = name.replace(ARTIST_CONT_PART, "");
    name = name.replace(/\s*[,&]+$/, "");
    if (/\s$/.test(raw)) name = name.replace(/\s+(?:và|and|with|x|\u00d7|\+|ft\.?|feat\.?)$/i, "");
    name = trimText(name);
    if (!name || ARTIST_SEP_TOKEN.test(name)) return;
    if (/^\d+\s*(?:(?:người|nghệ sĩ)\s+)?(?:khác|others?|more)(?=\s|$)/i.test(name)) return;
    if (/^(?:(?:nhiều|các|many|and)\s+)?(?:(?:người|nghệ sĩ)\s+)?(?:khác|others?|more)$/i.test(name)) return;
    list.push({ title: name });
}

// Single consolidated extractor for artist, channelId, albumInfo, plays, durationMs, and extraParts.
// Used by search (videoRenderer, playlistRenderer, lockupViewModel), tab, and ytm parsers.
function extractCardMetadata(tokens, opts) {
    opts = opts || {};
    var allowYtMusic = !!opts.allowYtMusic;
    var allowUnlinkedFallback = opts.allowUnlinkedFallback !== false;
    var result = {
        artist: "",
        artists: [],
        channelId: "",
        albumInfo: null,
        plays: 0,
        durationMs: 0,
        extraParts: []
    };
    if (!tokens || !tokens.length) return result;

    // Group tokens into bullet-delimited segments; album tokens are extracted directly.
    var segments = [];
    var curSeg = [];
    function flushSeg() {
        if (curSeg.length) {
            segments.push(curSeg);
            curSeg = [];
        }
    }
    for (var i = 0; i < tokens.length; i++) {
        var tok = tokens[i];
        if (tok.isBullet) {
            flushSeg();
            continue;
        }
        if (tok.albumId) {
            flushSeg();
            var albTitle = trimText(tok.text || "");
            if (albTitle && !result.albumInfo) {
                result.albumInfo = { id: tok.albumId, title: albTitle };
            }
            continue;
        }
        curSeg.push(tok);
    }
    flushSeg();

    var linkedArtists = [];
    var people = [];
    var linkedChannelId = "";
    var seenChannelIds = {};
    var plainSegs = [];

    for (var s = 0; s < segments.length; s++) {
        var seg = segments[s];
        var segHasChannel = false;
        var segRowIndex = seg[0] && typeof seg[0].rowIndex === "number" ? seg[0].rowIndex : 0;
        for (var k = 0; k < seg.length; k++) {
            if (seg[k].channelId || seg[k].isAvatar) {
                segHasChannel = true;
                break;
            }
        }
        if (segHasChannel) {
            var segArtist = "";
            var segPeople = [];
            var hasSegArtist = false;
            var pendingSep = "";
            for (var j = 0; j < seg.length; j++) {
                var tk = seg[j];
                // The app splits an artist line on " x ", not on the multiplication sign.
                var raw = String(tk.text || "").replace(/(^|\s)\u00d7(?=\s|$)/g, "$1x");
                var t = trimText(raw);
                if (!t) continue;
                var isLinked = !!(tk.channelId || tk.isAvatar);
                if (isLinked) {
                    if (isSourceOnlyArtist(t, allowYtMusic)) continue;
                    // Playlist lockups repeat the same channel browseId on the "Playlist" / "Danh sách phát" badge.
                    if (tk.channelId && seenChannelIds[tk.channelId] && KIND_ONLY_PART.test(t)) continue;
                    if (tk.channelId) {
                        if (!linkedChannelId) linkedChannelId = tk.channelId;
                        seenChannelIds[tk.channelId] = true;
                    }
                    if (hasSegArtist) {
                        if (pendingSep) {
                            segArtist += pendingSep;
                        } else if (!/(?:,\s*|\s+(?:và|and|&|x|\u00d7|ft\.?|feat\.?)\s*)$/i.test(segArtist)) {
                            segArtist += ", ";
                        }
                    }
                    segArtist += t;
                    pushLinkedArtist(segPeople, tk, t);
                    hasSegArtist = true;
                    pendingSep = "";
                } else if (!tk.isOtherLink) {
                    if (ARTIST_SEP_TOKEN.test(t)) {
                        if (hasSegArtist) {
                            pendingSep = (t === ",") ? ", " : (" " + t + " ");
                        }
                    } else if (!isNonArtistPart(t) && !isSourceOnlyArtist(t, allowYtMusic) && !looksLikeDescription(t)) {
                        if (hasSegArtist) {
                            if (pendingSep) {
                                segArtist += pendingSep;
                            } else if (ARTIST_CONT_PART.test(t)) {
                                segArtist += (t.charAt(0) === "," ? "" : " ");
                            } else {
                                segArtist += ", ";
                            }
                        }
                        segArtist += t;
                        pushUnlinkedArtist(segPeople, raw, !!pendingSep);
                        hasSegArtist = true;
                        pendingSep = "";
                    }
                }
            }
            segArtist = trimText(segArtist);
            if (segArtist && !isSourceOnlyArtist(segArtist, allowYtMusic)) {
                linkedArtists.push(segArtist);
                people = people.concat(segPeople);
            }
            continue;
        }

        // Plain segment (no channel link / avatar)
        var rawPieces = [];
        for (var m = 0; m < seg.length; m++) {
            if (seg[m].isOtherLink) continue;
            rawPieces.push(String(seg[m].text || ""));
        }
        var joined = trimText(rawPieces.join(""));
        if (!joined || KIND_ONLY_PART.test(joined) || COUNT_ONLY_PART.test(joined) || looksLikeDescription(joined)) {
            continue;
        }
        if (DURATION_ONLY_PART.test(joined)) {
            var dm = parseDurationMs(joined);
            if (dm > 0 && !result.durationMs) result.durationMs = dm;
            continue;
        }
        var pl = parseCompactPlays(joined);
        if (pl > 0 && !result.plays) {
            result.plays = pl;
            continue;
        }
        plainSegs.push({ text: joined, rowIndex: segRowIndex });
    }

    if (linkedArtists.length) {
        result.artist = linkedArtists.join(", ");
        result.artists = people.slice(0, 10);
        result.channelId = linkedChannelId;
        for (var e = 0; e < plainSegs.length; e++) {
            result.extraParts.push(plainSegs[e].text);
        }
        return result;
    }

    if (allowUnlinkedFallback) {
        var artistIdx = -1;
        for (var p = 0; p < plainSegs.length; p++) {
            if (plainSegs[p].rowIndex === 0
                && !isNonArtistPart(plainSegs[p].text)
                && !isSourceOnlyArtist(plainSegs[p].text, allowYtMusic)
                && !looksLikeDescription(plainSegs[p].text)) {
                artistIdx = p;
                break;
            }
        }
        if (artistIdx >= 0) {
            var row0Tail = [];
            var otherRows = [];
            for (var q = artistIdx; q < plainSegs.length; q++) {
                if (plainSegs[q].rowIndex === 0) row0Tail.push(plainSegs[q].text);
                else otherRows.push(plainSegs[q].text);
            }
            var merged = mergeArtistParts(row0Tail);
            if (merged.artist && !isNonArtistPart(merged.artist) && !isSourceOnlyArtist(merged.artist, allowYtMusic) && !looksLikeDescription(merged.artist)) {
                result.artist = merged.artist;
                result.artists = [{ title: merged.artist }];
                for (var b = 0; b < artistIdx; b++) result.extraParts.push(plainSegs[b].text);
                for (var r1 = 0; r1 < merged.rest.length; r1++) result.extraParts.push(merged.rest[r1]);
                for (var r2 = 0; r2 < otherRows.length; r2++) result.extraParts.push(otherRows[r2]);
                return result;
            }
        }
    }

    for (var u = 0; u < plainSegs.length; u++) {
        result.extraParts.push(plainSegs[u].text);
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
    var embedMatch = text.match(/\/(?:embed|shorts|live|v)\/(?!videoseries|live_stream)([A-Za-z0-9_-]{11})/i);
    if (embedMatch) return embedMatch[1];
    return "";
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

var CACHE_PREFIX = "ytm:";

function usingWebSession() {
    return typeof localConfig !== "undefined" && localConfig.getItem("webSession") === true;
}

function readVisitor(key) {
    if (usingWebSession()) return "";
    var entry = safeJsonParse(localStorage.getItem(CACHE_PREFIX + key));
    return entry && entry.e > Date.now() && typeof entry.v === "string" ? entry.v : "";
}

function saveVisitor(key, value, ttlMs) {
    if (usingWebSession() || !value) return;
    var raw = JSON.stringify({ v: value, e: Date.now() + ttlMs });
    try {
        localStorage.setItem(CACHE_PREFIX + key, raw);
    } catch (e) {
        if (e.name !== "QuotaExceededError") throw e;
        // Older versions also kept pages in this store.
        localStorage.clear();
        localStorage.setItem(CACHE_PREFIX + key, raw);
    }
}

function cacheGet(key) {
    try {
        var raw = cacheStorage.getItem(CACHE_PREFIX + key);
        if (!raw) return null;
        var entry = safeJsonParse(raw);
        if (!entry || !entry.e || entry.e < Date.now()) {
            try {
                cacheStorage.removeItem(CACHE_PREFIX + key);
            } catch (ignored) {}
            return null;
        }
        return entry.v;
    } catch (e) {
        return null;
    }
}

function cacheSet(key, value, ttlMs) {
    try {
        var entry = {
            v: value,
            e: Date.now() + (ttlMs || 300000)
        };
        cacheStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (e) {}
}

function cacheRemove(key) {
    try {
        cacheStorage.removeItem(CACHE_PREFIX + key);
    } catch (ignored) {}
}

// Artwork helpers: drop signing query on hq720.jpg so YouTube serves 1280x720
// instead of the 720x404 crop, without turning working URLs into 404s.
function sanitizeArtworkUrl(url, videoId) {
    var str = String(url || "");
    if (!str && videoId) {
        return "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg";
    }
    // Only strip query when the API itself returned /hq720.jpg (not hq720_custom_N.jpg,
    // whose unsigned URL is 404, and never rewrite hqdefault -> hq720 which can 404).
    var m = /^https?:\/\/(i\.ytimg\.com\/vi\/[^\/?#]+\/hq720\.jpg)\?/i.exec(str);
    if (m) {
        return "https://" + m[1];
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
        // Lists only offer album art at 60-226 px: ask for 544 px of the same image.
        var art = String(squareThumb.url).replace(/^https:\/\/(?:yt3\.ggpht\.com|lh\d+\.googleusercontent\.com)\//, "https://yt3.googleusercontent.com/");
        if (/^https:\/\/yt3\.googleusercontent\.com\//.test(art)) {
            return art.replace(/=(?:s\d+|w\d+-h\d+)(?:-[^=?\/]*)?$/, "=w544-h544-l90-rj");
        }
        return sanitizeArtworkUrl(art, videoId);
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
