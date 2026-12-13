function execute() {
    return Response.success([
        { title: "Latest", script: "tab", input: "create_date" },
        { title: "Popular", script: "tab", input: "dl_count" },
        { title: "Top Rated", script: "tab", input: "rate_average_2dp" },
        { title: "With Subtitles", script: "tab", input: "subtitle" },
        { title: "New Releases", script: "tab", input: "release" }
    ]);
}
