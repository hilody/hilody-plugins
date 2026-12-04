function execute(input) {
    return Response.success([
        { title: "Khám phá", script: "tab", input: "discover" },
        { title: "Thịnh hành", script: "tab", input: "trending" },
        { title: "Mới phát hành", script: "tab", input: "new" }
    ]);
}
