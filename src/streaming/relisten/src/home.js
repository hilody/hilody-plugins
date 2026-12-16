function execute(input) {
    return Response.success([
        { title: "On This Day", script: "tab", input: "today" },
        { title: "Recently Played", script: "tab", input: "live" },
        { title: "Recently Added", script: "tab", input: "recent" },
        { title: "Bands", script: "tab", input: "artists" }
    ]);
}
