function execute(input) {
    return Response.success([
        { title: "Hot · 热歌榜", script: "tab", input: "hot" },
        { title: "Douyin · 抖音", script: "tab", input: "douyin" },
        { title: "经典老歌", script: "tab", input: "classic" },
        { title: "Anime · 动漫", script: "tab", input: "anime" }
    ]);
}
