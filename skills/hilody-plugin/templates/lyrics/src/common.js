var API = 'https://api.example.com/v1';

function apiError(res) {
  var status = res.status;
  var message = 'api.example.com answered HTTP ' + status;
  if (status === 401 || status === 403) return Response.error(message, { kind: 'auth' });
  if (status === 402) return Response.error(message, { kind: 'quota' });
  if (status === 429) {
    var wait = parseInt(res.header('retry-after'), 10);
    return Response.error(message, { kind: 'rateLimited', retryAfterSec: wait >= 0 ? wait : undefined });
  }
  if (status >= 500) return Response.error(message, { kind: 'server' });
  return Response.error(message, { kind: 'invalidResponse' });
}

// Returns { data } or { error }; data is null for a 404.
function apiGet(path, queries) {
  var headers = { accept: 'application/json' };
  var key = localConfig.getItem('apiKey');
  if (key) headers.authorization = 'Bearer ' + key;
  var res;
  try {
    res = fetch(API + path, { headers: headers, queries: queries, timeout: 15000 });
  } catch (e) {
    // An uncaught fetch error would be reported as a broken plugin.
    return { error: Response.error('Could not reach api.example.com', { kind: 'network' }) };
  }
  if (res.status === 404) return { data: null };
  if (!res.ok) return { error: apiError(res) };
  try {
    var data = res.json();
    if (data && typeof data === 'object') return { data: data };
  } catch (e) {}
  return { error: Response.error('api.example.com did not send JSON', { kind: 'invalidResponse' }) };
}
