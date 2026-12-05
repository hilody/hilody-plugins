function execute(input) {
    return Response.success([
        { title: "Live Concerts", script: "tab", input: "etree" },
        { title: "78 RPM", script: "tab", input: "rpm78" },
        { title: "Classical", script: "tab", input: "classical" },
        { title: "Audiobooks", script: "tab", input: "audiobooks" }
    ]);
}
