function execute(input) {
    return Response.success([
        { title: "Search · 热歌", script: "tab", input: "hot" },
        { title: "Search · 抖音", script: "tab", input: "douyin" },
        { title: "Search · 经典老歌", script: "tab", input: "classic" },
        { title: "Search · 动漫", script: "tab", input: "anime" }
    ]);
}
