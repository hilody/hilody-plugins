function execute(input) {
    return Response.success([
        { title: "Khám phá", script: "tab", input: "discover" },
        { title: "BXH Việt Nam", script: "tab", input: "chart" },
        { title: "Mới phát hành", script: "tab", input: "new" }
    ]);
}
