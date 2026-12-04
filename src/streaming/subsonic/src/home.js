function execute(input) {
    return Response.success([
        { title: "Mới thêm", script: "tab", input: "recent" },
        { title: "Nghe nhiều", script: "tab", input: "frequent" },
        { title: "Yêu thích", script: "tab", input: "starred" }
    ]);
}
