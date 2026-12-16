function execute() {
    return Response.success([
        { title: "Latest", script: "tab", input: "latest" },
        { title: "Trending", script: "tab", input: "hot" },
        { title: "Recommended", script: "tab", input: "best" },
        { title: "Top Plays", script: "tab", input: "rank:all" },
        { title: "Top Creators", script: "tab", input: "creators" }
    ]);
}
