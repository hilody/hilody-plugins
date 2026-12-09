/**
 * Home page entry point for the streaming source.
 *
 * Input:  {}
 * Output: Either a page ({ sections, items }) or an array of tabs:
 *         [{ title, script, input? }, ...]
 */
function execute() {
    return Response.success([
        { title: "Trending", script: "tab", input: "trending" },
        { title: "New Releases", script: "tab", input: "new" }
    ]);
}
