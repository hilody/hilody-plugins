var API = 'https://api.example.com/v1/chat/completions';

function fail(res) {
  var status = res.status;
  var message = 'api.example.com answered HTTP ' + status;
  if (status === 401 || status === 403) return { kind: 'auth', message: message };
  if (status === 402) return { kind: 'quota', message: message };
  if (status === 429) {
    var wait = parseInt(res.header('retry-after'), 10);
    return { kind: 'rateLimited', message: message, wait: wait >= 0 ? wait : undefined };
  }
  if (status >= 500) return { kind: 'server', message: message };
  return { kind: 'invalidResponse', message: message };
}

function prompt(to) {
  var text = 'Translate each lyric line into ' + to + '. Style: ' + localConfig.getItem('style') + '.\n' +
    'Answer with JSON {"lines":[{"i":0,"t":"translation","l":"source language code"}]}, ' +
    'one item for every input item, with the same i.';
  var extra = localConfig.getItem('customInstruction');
  return extra ? text + '\n' + extra : text;
}

// input: { lines, to, song }. The answer has one item per line, in order.
function execute(input) {
  var user = { lines: input.lines.map(function (line, i) { return { i: i, t: line }; }) };
  if (localConfig.getItem('useSongContext') && input.song) {
    user.song = { title: input.song.title, artist: input.song.artist };
  }
  var body = {
    model: localConfig.getItem('model'),
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: prompt(input.to) },
      { role: 'user', content: JSON.stringify(user) }
    ]
  };

  var keys = localConfig.getItem('apiKeys') || [];
  var failure = { kind: 'auth', message: 'No API key' };
  var res;
  for (var k = 0; k < keys.length; k++) {
    try {
      res = fetch(API, { method: 'POST', headers: { authorization: 'Bearer ' + keys[k] }, body: body, timeout: 80000 });
    } catch (e) {
      return Response.error('Could not reach api.example.com', { kind: 'network' });
    }
    if (res.ok) return read(res, input.lines.length);
    failure = fail(res);
    // Another key can only help with these.
    if (failure.kind !== 'auth' && failure.kind !== 'quota' && failure.kind !== 'rateLimited') break;
  }
  return Response.error(failure.message, { kind: failure.kind, retryAfterSec: failure.wait });
}

function read(res, count) {
  var byIndex = {};
  var found = 0;
  try {
    JSON.parse(res.json().choices[0].message.content).lines.forEach(function (item) {
      if (Number.isInteger(item.i) && item.i >= 0 && item.i < count && typeof item.t === 'string' && !byIndex[item.i]) {
        byIndex[item.i] = item;
        found++;
      }
    });
  } catch (e) {}
  if (found !== count) {
    return Response.error('The model did not answer every line', { kind: 'invalidResponse' });
  }
  var out = [];
  for (var i = 0; i < count; i++) out.push({ text: byIndex[i].t, detected: byIndex[i].l || undefined });
  return Response.success(out);
}
