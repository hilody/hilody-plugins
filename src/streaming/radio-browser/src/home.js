function execute(input) {
    return Response.success([
        { title: "Bình chọn cao", script: "tab", input: "topvote" },
        { title: "Nghe nhiều", script: "tab", input: "topclick" },
        { title: "Việt Nam", script: "tab", input: "vn" },
        { title: "Quốc gia", script: "tab", input: "countries" }
    ]);
}
