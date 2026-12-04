function execute(input) {
    return Response.success([
        { title: "Khám phá", script: "tab", input: "discover" },
        { title: "Việt Nam", script: "tab", input: "vn" },
        { title: "US-UK", script: "tab", input: "usuk" },
        { title: "Châu Á", script: "tab", input: "asia" },
        { title: "Lo-fi", script: "tab", input: "lofi" }
    ]);
}
