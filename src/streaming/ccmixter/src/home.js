function execute(input) {
    return Response.success([
        { title: "Discover", script: "tab", input: "discover" },
        { title: "Top Rated", script: "tab", input: "top" },
        { title: "Latest", script: "tab", input: "latest" },
        { title: "Remixes", script: "tab", input: "remixes" }
    ]);
}
