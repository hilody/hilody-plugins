function execute(input) {
    return Response.success([
        { title: "Recently Added", script: "tab", input: "recent" },
        { title: "Most Played", script: "tab", input: "frequent" },
        { title: "Favorites", script: "tab", input: "starred" }
    ]);
}
