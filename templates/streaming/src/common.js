/**
 * Shared helpers for the streaming plugin template.
 * Loaded by other scripts via `load("common.js")`.
 */

var API_BASE = "https://api.example.com";

function safeJsonParse(text) {
    try {
        return JSON.parse(text);
    } catch (e) {
        return null;
    }
}

/**
 * Convert an upstream track object into a Hilody Card.
 * Track cards should always provide `artist` (never repeat it in `subtitle`).
 */
function parseTrackCard(item) {
    if (!item || !item.id || !item.title) return null;
    var card = {
        kind: "track",
        id: String(item.id),
        title: String(item.title),
        artist: String(item.artist || "Unknown Artist")
    };
    if (item.album) card.album = String(item.album);
    if (item.durationMs > 0) card.durationMs = Math.round(item.durationMs);
    if (item.artworkUrl) card.artworkUrl = String(item.artworkUrl);
    if (item.webUrl) card.webUrl = String(item.webUrl);
    return card;
}
