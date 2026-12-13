/**
 * Home tabs for Podcasts plugin.
 */
function execute() {
    return Response.success([
        { title: "Top Podcasts", script: "tab", input: "top" },
        { title: "Society & Culture", script: "tab", input: "1324" },
        { title: "Music", script: "tab", input: "1310" },
        { title: "Comedy", script: "tab", input: "1303" },
        { title: "Education", script: "tab", input: "1304" },
        { title: "Technology", script: "tab", input: "1318" }
    ]);
}
