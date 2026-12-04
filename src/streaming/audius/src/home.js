function execute(input) {
    return Response.success([
        { title: "Thịnh hành", script: "tab", input: "trending" },
        { title: "Underground", script: "tab", input: "underground" },
        { title: "Playlist hot", script: "tab", input: "playlists" }
    ]);
}
