function execute(input) {
    return Response.success([
        { title: "Trending", script: "tab", input: "trending" },
        { title: "Hot Playlists", script: "tab", input: "playlists" }
    ]);
}
