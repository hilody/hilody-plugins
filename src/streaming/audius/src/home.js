function execute(input) {
    return Response.success([
        { title: "Trending", script: "tab", input: "trending" },
        { title: "Underground", script: "tab", input: "underground" },
        { title: "Hot Playlists", script: "tab", input: "playlists" }
    ]);
}
