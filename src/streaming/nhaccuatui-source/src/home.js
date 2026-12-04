function execute(input) {
    return Response.success([
        { title: "Khám phá", script: "tab", input: "discover" },
        { title: "Việt Nam", script: "tab", input: "area:Vietnam" },
        { title: "US-UK", script: "tab", input: "area:US-UK" },
        { title: "Châu Á", script: "tab", input: "area:Asia" }
    ]);
}
