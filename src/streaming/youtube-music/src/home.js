function execute(input) {
    return Response.success([
        { title: "Discover", script: "tab", input: "discover" },
        { title: "Top Charts", script: "tab", input: "chart" },
        { title: "Trending & New", script: "tab", input: "new" }
    ]);
}
