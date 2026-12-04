function execute(input) {
    return Response.success([
        { title: "VOCALOID", script: "tab", input: "vocaloid" },
        { title: "Hát lại", script: "tab", input: "utaite" },
        { title: "Touhou", script: "tab", input: "touhou" },
        { title: "Âm nhạc", script: "tab", input: "music" }
    ]);
}
