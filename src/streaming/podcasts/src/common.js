/**
 * Shared helpers for the Hilody Podcasts streaming plugin (Apple iTunes API).
 */

var ITUNES_BASE = "https://itunes.apple.com";
var PODCAST_CACHE_PREFIX = "podcasts:ep:";
var PODCAST_CACHE_INDEX = "podcasts:ep:index";
var PODCAST_CACHE_MAX = 200;

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    RATE_LIMITED: "rateLimited",
    UNAVAILABLE: "unavailable",
    INVALID_RESPONSE: "invalidResponse"
};

var PODCAST_GENRES = [
    { id: "1324", title: "Society & Culture", group: "Popular" },
    { id: "1310", title: "Music", group: "Popular" },
    { id: "1303", title: "Comedy", group: "Popular" },
    { id: "1304", title: "Education", group: "Popular" },
    { id: "1318", title: "Technology", group: "Popular" },
    { id: "1321", title: "Business", group: "Popular" },
    { id: "1512", title: "Health & Fitness", group: "Lifestyle" },
    { id: "1301", title: "Arts", group: "Lifestyle" },
    { id: "1488", title: "True Crime", group: "Stories" },
    { id: "1483", title: "Fiction", group: "Stories" },
    { id: "1487", title: "History", group: "Knowledge" },
    { id: "1489", title: "News", group: "Knowledge" }
];

// The app plays an episode only when the first host of its URL is in
// metadata.hosts (redirects are free). A script cannot read the manifest, so
// the list is repeated here.
var STREAM_HOSTS = [
    "itunes.apple.com",
    "*.mzstatic.com",
    "anchor.fm",
    "*.podtrac.com",
    "pdst.fm",
    "mgln.ai",
    "traffic.megaphone.fm",
    "pscrb.fm",
    "prfx.byspotify.com",
    "podtrac.com",
    "rss.art19.com",
    "tracking.swap.fm",
    "feeds.soundcloud.com",
    "sphinx.acast.com",
    "jt.ximalaya.com",
    "audio.vnecdn.net",
    "clrtpod.com",
    "pdrl.fm",
    "media.blubrry.com",
    "c10.patreonusercontent.com"
];

function playable(url) {
    var m = /^https:\/\/([A-Za-z0-9.-]+)(?=[\/?#]|$)/.exec(String(url || ""));
    if (!m) return false;
    var host = m[1].toLowerCase();
    var parent = "*" + host.slice(host.indexOf("."));
    return STREAM_HOSTS.indexOf(host) >= 0 || STREAM_HOSTS.indexOf(parent) >= 0;
}

function trimText(v) {
    if (v == null) return "";
    return String(v).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function getCountry() {
    try {
        if (typeof localConfig !== "undefined" && localConfig && typeof localConfig.getItem === "function") {
            var c = trimText(localConfig.getItem("country") || "").toLowerCase();
            if (/^[a-z]{2}$/.test(c)) return c;
        }
    } catch (e) {}
    return "vn";
}

function getGenreTitle(id) {
    for (var i = 0; i < PODCAST_GENRES.length; i++) {
        if (PODCAST_GENRES[i].id === String(id)) return PODCAST_GENRES[i].title;
    }
    return "Top Podcasts";
}

function fetchItunesJson(url) {
    var res = fetch(url, {
        headers: { "Accept": "application/json" },
        timeout: 15000
    });
    if (res.status === 429) {
        return { ok: false, error: "Apple Podcasts rate limited", kind: ERROR_KIND.RATE_LIMITED };
    }
    if (!res.ok) {
        return { ok: false, error: "Apple Podcasts HTTP " + res.status, kind: ERROR_KIND.SERVER };
    }
    var json = safeJsonParse(res.text());
    if (!json || typeof json !== "object") {
        return { ok: false, error: "Invalid JSON from Apple Podcasts", kind: ERROR_KIND.INVALID_RESPONSE };
    }
    return { ok: true, json: json };
}

function upgradeArtworkUrl(url) {
    url = trimText(url);
    if (!url) return "";
    url = url.replace(/^http:\/\//i, "https://");
    return url.replace(/\/\d+x\d+bb\./i, "/600x600bb.");
}

function isAllowedArtwork(url) {
    return /^https:\/\/[a-z0-9-]+\.mzstatic\.com\//i.test(String(url || ""));
}

function sanitizeArtist(name) {
    var s = trimText(name);
    if (!s || s.toLowerCase() === "podcasts") return "Podcast Host";
    return s;
}

function episodeMimeType(ext, contentType, url) {
    var ct = trimText(contentType).toLowerCase();
    var e = trimText(ext).toLowerCase();
    if (e === "m4a" || e === "mp4" || /\.m4a(?:[?#]|$)/i.test(String(url || ""))) return "audio/mp4";
    if (e === "aac" || /\.aac(?:[?#]|$)/i.test(String(url || ""))) return "audio/aac";
    if (e === "ogg" || /\.ogg(?:[?#]|$)/i.test(String(url || ""))) return "audio/ogg";
    if (ct === "audio" || e === "mp3") return "audio/mpeg";
    return "audio/mpeg";
}

function cacheEpisode(id, record) {
    if (!id || !record || !record.url) return;
    try {
        if (typeof cacheStorage === "undefined" || !cacheStorage) return;
        cacheStorage.setItem(PODCAST_CACHE_PREFIX + id, JSON.stringify(record));
        var idx = safeJsonParse(cacheStorage.getItem(PODCAST_CACHE_INDEX)) || [];
        if (!Array.isArray(idx)) idx = [];
        var next = [id];
        for (var i = 0; i < idx.length; i++) {
            if (idx[i] && idx[i] !== id) {
                if (next.length < PODCAST_CACHE_MAX) next.push(idx[i]);
                else cacheStorage.removeItem(PODCAST_CACHE_PREFIX + idx[i]);
            }
        }
        cacheStorage.setItem(PODCAST_CACHE_INDEX, JSON.stringify(next));
    } catch (e) {}
}

function readCachedEpisode(id) {
    if (!id) return null;
    try {
        if (typeof cacheStorage === "undefined" || !cacheStorage) return null;
        return safeJsonParse(cacheStorage.getItem(PODCAST_CACHE_PREFIX + id));
    } catch (e) {
        return null;
    }
}

function parseRssChartEntry(entry) {
    if (!entry) return null;
    var idObj = entry.id && entry.id.attributes ? entry.id.attributes : {};
    var id = trimText(idObj["im:id"] || "");
    var title = trimText(entry["im:name"] && entry["im:name"].label);
    if (!id || !title) return null;
    var artist = sanitizeArtist(entry["im:artist"] && entry["im:artist"].label);
    var imgs = entry["im:image"] || [];
    var art = "";
    if (Array.isArray(imgs) && imgs.length > 0) {
        art = upgradeArtworkUrl(imgs[imgs.length - 1].label || "");
    }
    var card = {
        kind: "album",
        id: id,
        title: title,
        artist: artist
    };
    if (art && isAllowedArtwork(art)) card.artworkUrl = art;
    var link = entry.link && entry.link.attributes ? trimText(entry.link.attributes.href) : "";
    if (link) card.webUrl = link;
    return card;
}

function parsePodcastShowResult(item) {
    if (!item || !item.collectionId) return null;
    var title = trimText(item.collectionName || item.trackName);
    if (!title) return null;
    var card = {
        kind: "album",
        id: String(item.collectionId),
        title: title,
        artist: sanitizeArtist(item.artistName)
    };
    var art = upgradeArtworkUrl(item.artworkUrl600 || item.artworkUrl100 || "");
    if (art && isAllowedArtwork(art)) card.artworkUrl = art;
    if (item.collectionViewUrl) card.webUrl = String(item.collectionViewUrl);
    if (item.primaryGenreName && trimText(item.primaryGenreName).toLowerCase() !== card.artist.toLowerCase()) {
        card.subtitle = trimText(item.primaryGenreName);
    }
    return card;
}

function parseEpisodeResult(item, fallbackArtist, fallbackAlbum, fallbackArt) {
    if (!item || !item.trackId || !playable(item.episodeUrl)) return null;
    var title = trimText(item.trackName);
    if (!title) return null;
    var showId = String(item.collectionId || "");
    var epId = showId ? (showId + ":" + String(item.trackId)) : String(item.trackId);
    var artist = sanitizeArtist(item.artistName || fallbackArtist || item.collectionName);
    var album = trimText(item.collectionName || fallbackAlbum || "");
    var art = upgradeArtworkUrl(item.artworkUrl600 || item.artworkUrl160 || fallbackArt || "");
    var mime = episodeMimeType(item.episodeFileExtension, item.episodeContentType, item.episodeUrl);

    cacheEpisode(epId, {
        url: String(item.episodeUrl),
        mimeType: mime,
        showId: showId,
        trackId: String(item.trackId)
    });

    var card = {
        kind: "track",
        id: epId,
        title: title,
        artist: artist
    };
    if (album) {
        card.album = album;
        if (showId) card.albums = [{ id: showId, title: album }];
    }
    if (item.trackTimeMillis > 0) card.durationMs = Math.round(Number(item.trackTimeMillis));
    if (art && isAllowedArtwork(art)) card.artworkUrl = art;
    if (item.trackViewUrl) card.webUrl = String(item.trackViewUrl);
    return card;
}
