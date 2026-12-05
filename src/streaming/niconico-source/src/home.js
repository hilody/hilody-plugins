function execute(input) {
    return Response.success([
        { title: "VOCALOID", script: "tab", input: "vocaloid" },
        { title: "Utaite", script: "tab", input: "utaite" },
        { title: "Touhou", script: "tab", input: "touhou" },
        { title: "Music", script: "tab", input: "music" }
    ]);
}
