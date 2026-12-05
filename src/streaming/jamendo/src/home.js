function execute(input) {
    return Response.success([
        { title: "Discover", script: "tab", input: "discover" },
        { title: "Trending", script: "tab", input: "trending" },
        { title: "New Releases", script: "tab", input: "new" }
    ]);
}
