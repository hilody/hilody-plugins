/**
 * Home tabs for TikTok streaming plugin.
 *
 * Output: array of tab descriptors referencing tab.js.
 */
function execute() {
    return Response.success([
        { title: "Singing & Dancing", script: "tab", input: "119" },
        { title: "Explore", script: "tab", input: "120" },
        { title: "Lipsync", script: "tab", input: "110" },
        { title: "Anime & Comics", script: "tab", input: "100" },
        { title: "Show", script: "tab", input: "101" }
    ]);
}
