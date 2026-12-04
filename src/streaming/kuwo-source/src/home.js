function execute(input) {
    return Response.success([
        { title: "Tìm · 热歌", script: "tab", input: "hot" },
        { title: "Tìm · 抖音", script: "tab", input: "douyin" },
        { title: "Tìm · 经典老歌", script: "tab", input: "classic" },
        { title: "Tìm · 动漫", script: "tab", input: "anime" }
    ]);
}
