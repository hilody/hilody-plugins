function execute(input) {
    return Response.success([
        { title: "Thịnh hành", script: "tab", input: "trending" },
        { title: "Playlist hot", script: "tab", input: "playlists" }
    ]);
}
