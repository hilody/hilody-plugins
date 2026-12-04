function execute(input) {
    return Response.success([
        { title: "BXH âm nhạc", script: "tab", input: "rank" },
        { title: "Thịnh hành", script: "tab", input: "popular" },
        { title: "Mới đăng", script: "tab", input: "new" }
    ]);
}
