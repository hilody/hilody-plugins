function execute(input) {
    var tabs = [
        { title: "Discover", script: "tab", input: "discover" },
        { title: "Top Charts", script: "tab", input: "chart" },
        { title: "New Releases", script: "tab", input: "new" }
    ];
    // The user lets this plugin use the account signed in on its web page.
    if (localConfig.getItem("webSession") === true) {
        tabs.push({ title: "History", script: "tab", input: "history" });
        tabs.push({ title: "Subscriptions", script: "tab", input: "subscriptions" });
    }
    return Response.success(tabs);
}
