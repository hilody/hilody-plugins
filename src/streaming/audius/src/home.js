function execute(input) {
    return Response.success([
        { title: "Thịnh hành", script: "tab", input: "trending" },
        { title: "Mới", script: "tab", input: "new" },
        { title: "Playlist hot", script: "tab", input: "playlists" }
    ]);
}
