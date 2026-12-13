function execute() {
    return Response.success([
        { title: "Mới nhất", script: "tab", input: "" },
        { title: "Kỳ án", script: "tab", input: "kỳ án" },
        { title: "Truyện ma", script: "tab", input: "truyện ma" },
        { title: "Linh dị", script: "tab", input: "linh dị" },
        { title: "Trinh thám", script: "tab", input: "trinh thám" },
        { title: "Audio phim", script: "tab", input: "audio phim" }
    ]);
}
