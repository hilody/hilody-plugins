function execute(input) {
    return Response.success([
        { title: "Discover", script: "tab", input: "discover" },
        { title: "Trending", script: "tab", input: "trending" },
        { title: "Top Charts", script: "tab", input: "charts" },
        { title: "New Releases", script: "tab", input: "new_releases" },
        { title: "Playlists", script: "tab", input: "playlists" }
    ]);
}
