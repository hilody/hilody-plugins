function execute() {
    return Response.success([
        { title: "Recommended Originals", script: "tab", input: "/yc/list?t=1&l=&s=" },
        { title: "Latest Originals", script: "tab", input: "/yc/list?t=-1&l=&s=" },
        { title: "Recommended Covers", script: "tab", input: "/fc/list?t=1&l=&s=" },
        { title: "Latest Covers", script: "tab", input: "/fc/list?t=-1&l=&s=" }
    ]);
}
