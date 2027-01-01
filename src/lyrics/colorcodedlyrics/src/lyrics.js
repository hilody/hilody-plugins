// Fetch and parse lyrics from Color Coded Lyrics (colorcodedlyrics.com).
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }

  var postId = id.trim();
  if (!/^\d+$/.test(postId)) return Response.error('Invalid song ID', { kind: 'invalidResponse' });
  var url = CCL_HOST + '/wp-json/wp/v2/posts/' + encodeURIComponent(postId);
  var res = fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept': 'application/json'
    }
  });

  if (res.status === 404) {
    return Response.success(null);
  }

  if (res.status === 429) {
    var retryHeader = res.header('retry-after');
    var retrySec = retryHeader && /^\d+$/.test(retryHeader) ? parseInt(retryHeader, 10) : undefined;
    return Response.error('Color Coded Lyrics rate limited', { kind: 'rateLimited', retryAfterSec: retrySec });
  }

  if (res.status !== 200) {
    return Response.error('Color Coded Lyrics HTTP ' + res.status, { kind: 'server' });
  }

  var post;
  try {
    post = JSON.parse(res.text());
  } catch (e) {
    return Response.error('Invalid JSON from Color Coded Lyrics', { kind: 'invalidResponse' });
  }

  if (!post || !post.content || typeof post.content.rendered !== 'string') {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  var html = post.content.rendered;
  if (!html.trim()) return Response.success(null);
  if (/verify (?:that )?you are human|just a moment\.\.\.|cf-chl-|<title>\s*access denied/i.test(html)) return Response.error('Blocked by the lyrics service', { kind: 'server' });
  var sections = extractSections(html);
  if (!sections || sections.length === 0) {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  var result = formatSections(sections);
  return result ? Response.success(result) : Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
}
