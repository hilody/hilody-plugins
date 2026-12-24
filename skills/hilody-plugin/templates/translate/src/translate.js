var API = 'https://api.example.com/v1/translate';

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

// input: { lines, to, song }. The answer has one item per line, in order.
function execute(input) {
  var body = { texts: input.lines, target: input.to };
  var formality = localConfig.getItem('formality');
  if (formality !== 'default') body.formality = formality;

  var res;
  try {
    res = fetch(API, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + localConfig.getItem('apiKey') },
      body: body,
      timeout: 25000
    });
  } catch (e) {
    return Response.error('Could not reach api.example.com', { kind: 'network' });
  }
  if (!res.ok) return apiError(res);

  var list;
  try {
    list = res.json().translations;
  } catch (e) {}
  if (!Array.isArray(list) || list.length !== input.lines.length) {
    return Response.error('Reply does not have one translation per line', { kind: 'invalidResponse' });
  }
  return Response.success(list.map(function (item) {
    return { text: String((item && item.text) || ''), detected: (item && item.source) || undefined };
  }));
}
