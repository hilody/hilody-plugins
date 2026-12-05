function execute(input) {
    return Response.success([
        { title: "Top Voted", script: "tab", input: "topvote" },
        { title: "Most Played", script: "tab", input: "topclick" },
        { title: "Vietnam", script: "tab", input: "vn" },
        { title: "Countries", script: "tab", input: "countries" }
    ]);
}
