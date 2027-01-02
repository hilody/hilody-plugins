var SC_API_BASE = "https://api-v2.soundcloud.com";
var SC_WEB_BASE = "https://soundcloud.com";
var FALLBACK_CLIENT_ID = "39AVoiZVrdvJEMFLH8T0c5WGshQaAPRJ";
var CACHE_PREFIX = "sc:";
var requestsLeft;
var refreshedClient;

function startRequests() {
    requestsLeft = 10;
    refreshedClient = false;
}

function scFetch(url, options) {
    if (!requestsLeft) throw new Error("SoundCloud request budget exhausted");
    requestsLeft--;
    return fetch(url, options);
}

var ERROR_KIND = {
    AUTH: "auth",
    RESTRICTED: "restricted",
    UNAVAILABLE: "unavailable",
    UNSUPPORTED: "unsupported", // Track does not allow streaming (streamable: false)
    NETWORK: "network",         // Network error, HTTP 5xx, or timeout
    INVALID_RESPONSE: "invalidResponse" // SoundCloud API response structure changed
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
            e: Date.now() + (ttlMs || 60000),
            v: value
        };
        cacheStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (e) {}
}

function cacheRemove(key) {
    try {
        cacheStorage.removeItem(CACHE_PREFIX + key);
    } catch (e) {}
}

function chooseArtworkUrl(artworkUrl, avatarUrl) {
    var raw = artworkUrl || avatarUrl || "";
    if (!raw) return "";
    var str = String(raw);
    // Replace -large.<ext> or -t500x500.<ext> with -t1080x1080.<same ext>
    return str.replace(/-(?:large|t500x500)\.([a-z0-9]+)(?=$|[?#])/i, "-t1080x1080.$1");
}

function isSoundCloudUrl(str) {
    return /^https?:\/\/(?:www\.|m\.)?soundcloud\.com(?:\/|$)/i.test(trimText(str));
}

function extractTrackId(input) {
    var text = trimText(input);
    if (!text) return "";

    // Direct numeric ID (e.g. 24715050)
    if (/^\d{1,12}$/.test(text)) {
        return text;
    }

    // URN format (e.g. soundcloud:tracks:24715050)
    var urnMatch = text.match(/soundcloud:tracks:(\d+)/i);
    if (urnMatch && urnMatch[1]) {
        return urnMatch[1];
    }

    return "";
}

// The `timeout` left until `until`; none without a limit. The host ignores one under 1 ms.
function timeLeft(until) {
    return until ? Math.max(1, until - Date.now()) : undefined;
}

function scrapeClientIdFromWeb(until) {
    if (requestsLeft < 3) return null; // home, one asset and API retry
    try {
        var rsp = scFetch(SC_WEB_BASE, {
            timeout: timeLeft(until),
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            }
        });
        if (!rsp.ok) return null;
        var html = rsp.text();
        var re = /https:\/\/a-v2\.sndcdn\.com\/assets\/[^\"]+\.js/g;
        var urls = [];
        var m;
        while ((m = re.exec(html)) !== null) {
            urls.push(m[0]);
        }
        // Inspect in reverse order (app/vendor scripts containing client_id are near the end)
        for (var i = urls.length - 1; i >= 0 && i >= urls.length - 4 && requestsLeft > 1; i--) {
            var jsRsp = scFetch(urls[i], {
                timeout: timeLeft(until),
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
                }
            });
            if (jsRsp.ok) {
                var jsCode = jsRsp.text();
                var cidMatch = jsCode.match(/client_id[:=]["']([a-zA-Z0-9]{32})["']/);
                if (cidMatch && cidMatch[1]) {
                    return cidMatch[1];
                }
            }
        }
    } catch (e) {}
    return null;
}

// The user's own client id, or one that worked before (unless `forceFresh`); "" when neither.
function rememberedClientId(forceFresh) {
    // 1. Check user override in settings
    try {
        if (typeof localConfig !== "undefined" && localConfig.getItem) {
            var cfg = trimText(localConfig.getItem("clientId") || "");
            if (cfg) return cfg;
        }
    } catch (e) {}

    // 2. Check storage cache
    if (!forceFresh) {
        var entry = safeJsonParse(localStorage.getItem("sc:client_id"));
        var cached = entry && entry.e > Date.now() && entry.v;
        if (cached && typeof cached === "string" && cached.length === 32) {
            return cached;
        }
    }
    return "";
}

function saveClientId(id) {
    var entry = JSON.stringify({ e: Date.now() + 24 * 60 * 60 * 1000, v: id });
    try {
        localStorage.setItem("sc:client_id", entry);
    } catch (e) {
        if (e.name !== "QuotaExceededError") throw e;
        localStorage.clear();
        localStorage.setItem("sc:client_id", entry);
    }
}

function getClientId(forceFresh, until) {
    var known = rememberedClientId(forceFresh);
    if (known) return known;

    // 3. Dynamic scrape from soundcloud.com if forceFresh
    if (forceFresh) {
        var scraped = scrapeClientIdFromWeb(until);
        if (scraped) {
            saveClientId(scraped);
            return scraped;
        }
    }

    // 4. Default fallback client ID
    return FALLBACK_CLIENT_ID;
}

function fetchWithAuth(url, options, trackAuth) {
    options = options || {};
    var headers = options.headers || {};
    headers["User-Agent"] = headers["User-Agent"] || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    headers["Referer"] = headers["Referer"] || (SC_WEB_BASE + "/");
    options.headers = headers;
    // A caller's `timeout` covers the new client id and the retry too.
    var until = options.timeout ? Date.now() + options.timeout : 0;

    var clientId = getClientId(false);
    var delimiter = url.indexOf("?") === -1 ? "?" : "&";
    var authedUrl = url + delimiter + "client_id=" + encodeURIComponent(clientId);
    if (trackAuth) {
        authedUrl += "&track_authorization=" + encodeURIComponent(trackAuth);
    }

    var rsp = scFetch(authedUrl, options);
    // If 401 Unauthorized, client_id likely expired -> scrape fresh and retry once
    if (rsp.status === 401) {
        if (refreshedClient || !requestsLeft) return rsp;
        refreshedClient = true;
        localStorage.removeItem("sc:client_id");
        clientId = getClientId(true, until);
        var retryUrl = url + delimiter + "client_id=" + encodeURIComponent(clientId);
        if (trackAuth) {
            retryUrl += "&track_authorization=" + encodeURIComponent(trackAuth);
        }
        if (until) options.timeout = timeLeft(until);
        rsp = scFetch(retryUrl, options);
    }
    // The built-in id has worked: remember it, as a scraped one already is.
    if (rsp.ok && clientId === FALLBACK_CLIENT_ID) saveClientId(clientId);
    return rsp;
}

function parseDurationMs(duration) {
    var n = Number(duration);
    if (isNaN(n) || n <= 0) return 0;
    return Math.round(n);
}

// SoundCloud lists a "SNIP" track (Go+ only) with duration 30000: only a 30 s
// preview exists and stream.js refuses it, so it must not appear as a song.
// "BLOCK" tracks cannot be played in the region either; a "failed" upload has no audio at all.
function isPlayableTrack(track) {
    return !(track && (track.policy === "SNIP" || track.policy === "BLOCK" || track.state === "failed"));
}

// A playlist / album response fully describes only its first few tracks; the
// rest are stubs ({id, kind, policy, ...} without title or duration). Fetch the
// stubs in batches of 50 so every card has a title and a duration.
function hydrateTrackStubs(rawTracks) {
    var stubIds = [];
    var positions = [];
    for (var i = 0; i < rawTracks.length; i++) {
        var t = rawTracks[i];
        if (t && t.id && !t.title && isPlayableTrack(t)) {
            positions.push(i);
            stubIds.push(String(t.id));
        }
    }
    if (!stubIds.length) return rawTracks;
    var full = {};
    for (var start = 0; start < stubIds.length; start += 50) {
        if (!requestsLeft) {
            rawTracks = rawTracks.slice(0, positions[start]);
            break;
        }
        var batch = stubIds.slice(start, start + 50);
        var rsp = fetchWithAuth(SC_API_BASE + "/tracks?ids=" + batch.join(","));
        var list = rsp && rsp.ok ? safeJsonParse(rsp.text()) : null;
        if (!Array.isArray(list)) continue;
        for (var j = 0; j < list.length; j++) {
            if (list[j] && list[j].id) full[String(list[j].id)] = list[j];
        }
    }
    var out = [];
    for (var k = 0; k < rawTracks.length; k++) {
        var raw = rawTracks[k];
        out.push(raw && raw.id && !raw.title && full[String(raw.id)] ? full[String(raw.id)] : raw);
    }
    return out;
}

function parseTrackCard(track) {
    if (!track) return null;
    if (!isPlayableTrack(track)) return null;
    var id = track.id ? String(track.id) : "";
    if (!id) return null;

    var title = trimText(track.title) || "Untitled";

    var artist = "";
    var userId = "";
    if (track.user) {
        artist = trimText(track.user.username || track.user.full_name || "");
        if (track.user.id) userId = String(track.user.id);
    }
    if (artist.toLowerCase() === "soundcloud") artist = "";

    var durationMs = parseDurationMs(track.duration);
    var artworkUrl = chooseArtworkUrl(track.artwork_url, track.user && track.user.avatar_url);
    var webUrl = track.permalink_url || (SC_WEB_BASE + "/tracks/" + id);

    var genre = trimText(track.genre || "");
    var plays = Number(track.playback_count);

    var card = {
        kind: "track",
        id: id,
        title: title,
        artists: artist ? [userId ? { id: userId, title: artist } : { title: artist }] : [],
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (artist) card.artist = artist;
    if (genre && genre.toLowerCase() !== artist.toLowerCase() && genre.toLowerCase() !== "soundcloud") {
        card.subtitle = genre;
    }
    if (isFinite(plays) && plays > 0) card.plays = Math.floor(plays);
    if (durationMs > 0) card.durationMs = durationMs;
    return card;
}

function parsePlaylistCard(playlist) {
    if (!playlist) return null;
    var id = playlist.id ? String(playlist.id) : "";
    if (!id) return null;

    var title = trimText(playlist.title) || "Playlist";
    var artist = "";
    if (playlist.user) {
        artist = trimText(playlist.user.username || playlist.user.full_name || "");
    }
    var knownArtist = artist && artist.toLowerCase() !== "soundcloud" ? artist : "";

    var artworkUrl = chooseArtworkUrl(playlist.artwork_url, playlist.user && playlist.user.avatar_url);
    var webUrl = playlist.permalink_url || (SC_WEB_BASE + "/playlists/" + id);

    var card = {
        kind: "playlist",
        id: id,
        title: title,
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (knownArtist) card.artist = knownArtist;
    return card;
}

function parseUserCard(user) {
    if (!user) return null;
    var id = user.id ? String(user.id) : (user.permalink ? String(user.permalink) : "");
    if (!id) return null;

    var name = trimText(user.username || user.full_name || "");
    var subs = followersText(user.followers_count);
    var artworkUrl = chooseArtworkUrl(user.avatar_url);
    var webUrl = user.permalink_url || (SC_WEB_BASE + "/" + id);

    var card = {
        kind: "artist",
        id: id,
        title: name || "Artist",
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (subs) card.subtitle = subs;
    return card;
}

// English compact count: 850, 12.4K, 12.4M, 1.2B. "" when unknown.
function compactCount(n) {
    n = Number(n);
    if (!isFinite(n) || n <= 0) return "";
    var units = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
    for (var i = 0; i < units.length; i++) {
        if (n < units[i][0]) continue;
        var v = Math.round(n / units[i][0] * 10) / 10;
        // Unit is chosen after rounding: 999,950 is "1M", not "1000K".
        if (v >= 1000 && i > 0) { v = 1; i--; }
        return String(v) + units[i][1];
    }
    return String(Math.floor(n));
}

// "12.4M followers", or "" when the count is unknown.
function followersText(n) {
    var c = compactCount(n);
    return c ? (c + " followers") : "";
}

// The collection of a good answer, or { failure }: a failed load is not an empty list.
function scList(rsp) {
    if (!rsp.ok) {
        return { failure: Response.error("SoundCloud HTTP " + rsp.status, { kind: rsp.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.NETWORK }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.collection)) {
        return { failure: Response.error("Invalid SoundCloud response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    return { list: json.collection };
}
