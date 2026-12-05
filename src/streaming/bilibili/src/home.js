function execute(input) {
    return Response.success([
        { title: "Music Charts", script: "tab", input: "rank" },
        { title: "Trending", script: "tab", input: "popular" },
        { title: "New Uploads", script: "tab", input: "new" }
    ]);
}
