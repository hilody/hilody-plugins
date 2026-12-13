function execute() {
    return Response.success([
        { title: "Archive", script: "tab", input: "/Archive" },
        { title: "Youtube", script: "tab", input: "/Youtube" }
    ]);
}
