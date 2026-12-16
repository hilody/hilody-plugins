/**
 * Home tabs for the Hilody LibriVox streaming plugin.
 * Makes zero network requests.
 */

function execute() {
    return Response.success([
        { title: "Featured", script: "tab", input: "featured" },
        { title: "New Releases", script: "tab", input: "recent" },
        { title: "Fiction", script: "tab", input: "genre:General Fiction" },
        { title: "Science Fiction", script: "tab", input: "genre:Science Fiction" },
        { title: "Detective & Mystery", script: "tab", input: "genre:Detective Fiction" },
        { title: "Short Stories", script: "tab", input: "genre:Short Stories" },
        { title: "History", script: "tab", input: "genre:History" },
        { title: "Poetry", script: "tab", input: "genre:Poetry" }
    ]);
}
