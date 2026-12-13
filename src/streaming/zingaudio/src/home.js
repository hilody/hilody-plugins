function execute() {
    return Response.success([
        { title: "Mới cập nhật", script: "tab", input: "/moi-cap-nhat.html" },
        { title: "Truyện full", script: "tab", input: "/truyen-full.html" },
        { title: "Truyện audio", script: "tab", input: "/truyen-audio" },
        { title: "Tiên hiệp", script: "tab", input: "/tien-hiep" }
    ]);
}
