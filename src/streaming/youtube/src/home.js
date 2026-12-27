function execute(input) {
    var tabs = [
        { title: "Discover", script: "tab", input: "discover" },
        { title: "Top Charts", script: "tab", input: "chart" }
    ];
    // The user lets this plugin use the account signed in on its web page.
    if (localConfig.getItem("webSession") === true) {
        tabs.push({ title: "History", script: "tab", input: "history" });
        tabs.push({ title: "Subscriptions", script: "tab", input: "subscriptions" });
        tabs.push({ title: "Playlists", script: "tab", input: "playlists" });
    }
    tabs.push({ title: "New Releases", script: "tab", input: "new" });
    return Response.success(tabs);
}
