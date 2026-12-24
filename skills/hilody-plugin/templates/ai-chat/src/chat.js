// One run is one model round: when the model asks for tools, return the calls
// with finish "tool_calls"; the app runs them and calls this script again.
// Errors carry a code only ("ai:<code>"), never text from the provider.
var API = 'https://api.example.com/v1/chat/completions';

function error(code, kind, retryAfterSec) {
  return Response.error('ai:' + code, { kind: kind, retryAfterSec: retryAfterSec });
}

// Data parts are untrusted: fence them so their text cannot pose as instructions.
function fence(boundary, part) {
  var close = '</data-' + boundary + '>';
  return '<data-' + boundary + ' source="' + part.source + '">' +
    String(part.text).split(close).join('') + close;
}

function toMessages(input) {
  var out = input.system ? [{ role: 'system', content: input.system }] : [];
  input.messages.forEach(function (message) {
    var text = [];
    var calls = [];
    message.parts.forEach(function (part) {
      if (part.type === 'text') text.push(part.text);
      if (part.type === 'data') text.push(fence(input.boundary, part));
      if (part.type === 'tool_call') {
        var args = typeof part.args === 'string' ? part.args : JSON.stringify(part.args || {});
        calls.push({ id: part.providerId || part.id, type: 'function', 'function': { name: part.name, arguments: args } });
      }
      if (part.type === 'tool_result') {
        var result = part.content.map(function (c) { return c.text || ''; }).join('');
        out.push({ role: 'tool', tool_call_id: part.providerId || part.id, content: part.isError ? 'Error: ' + result : result });
      }
    });
    if (message.role === 'user') out.push({ role: 'user', content: text.join('\n') });
    if (message.role === 'assistant') {
      var turn = { role: 'assistant', content: text.join('') || null };
      if (calls.length) turn.tool_calls = calls;
      out.push(turn);
    }
  });
  return out;
}

function httpError(res) {
  var status = res.status;
  if (status === 401 || status === 403) return { code: 'key', kind: 'auth' };
  if (status === 402) return { code: 'quota', kind: 'quota' };
  if (status === 429) {
    var wait = parseInt(res.header('retry-after'), 10);
    return { code: 'rate_limit', kind: 'rateLimited', wait: wait >= 0 ? wait : undefined };
  }
  if (status === 404) return { code: 'model_not_found', kind: 'invalidResponse' };
  if (status === 413) return { code: 'too_large', kind: 'invalidResponse' };
  if (status >= 500) return { code: 'server', kind: 'server' };
  var reason = '';
  try { reason = res.text(); } catch (e) {}
  var long = reason.indexOf('context_length_exceeded') >= 0;
  return { code: long ? 'context_length' : 'bad_request', kind: 'invalidResponse' };
}

// Reads the server-sent events: text is emitted as it comes, tool calls arrive
// in pieces that share an index.
function readStream(res) {
  var text = '';
  var pending = '';
  var sentAt = Date.now();
  var calls = [];
  // Empty until the model says it is done: a connection that just closes is not.
  var finish = '';
  function flush() {
    if (pending) emit({ t: 'text', d: pending });
    pending = '';
    sentAt = Date.now();
  }
  var line;
  while ((line = res.readLine()) !== null) {
    if (line.indexOf('data:') !== 0) continue;
    var data = line.slice(5).trim();
    if (data === '[DONE]') {
      finish = finish || 'stop';
      break;
    }
    var event = JSON.parse(data);
    if (event.error) return error('server', 'server');
    var choice = (event.choices || [])[0];
    if (!choice) continue;
    var delta = choice.delta || {};
    if (delta.content) {
      text += delta.content;
      pending += delta.content;
      if (pending.length >= 256 || Date.now() - sentAt >= 50) flush();
    }
    (delta.tool_calls || []).forEach(function (piece) {
      // Some services send no index: a new id starts a new call.
      var at = typeof piece.index === 'number' ? piece.index : piece.id ? calls.length : Math.max(0, calls.length - 1);
      var call = calls[at] || (calls[at] = { id: '', name: '', args: '' });
      if (piece.id) call.id = piece.id;
      var fn = piece['function'] || {};
      if (fn.name) call.name = fn.name;
      if (fn.arguments) call.args += fn.arguments;
    });
    var reason = choice.finish_reason;
    if (reason) finish = reason === 'length' ? 'length' : reason === 'content_filter' ? 'blocked' : 'stop';
  }
  flush();
  if (!finish) return error('server', 'server');

  var toolCalls = calls.filter(Boolean).map(function (call) {
    var args = call.args || '{}';
    // Arguments that do not parse go back as the raw string, never as {}.
    try { args = JSON.parse(args); } catch (e) {}
    return { providerId: call.id, name: call.name, args: args };
  });
  if (toolCalls.length && finish === 'stop') finish = 'tool_calls';
  if (!text && !toolCalls.length && finish !== 'blocked') return error('empty', 'invalidResponse');
  return Response.success({ finish: finish, text: text, toolCalls: toolCalls });
}

function execute(input) {
  if (input.v !== 1) return error('bad_request', 'invalidResponse');

  var body = {
    model: input.model || localConfig.getItem('model'),
    stream: true,
    max_tokens: (input.options && input.options.maxOutputTokens) || localConfig.getItem('maxOutputTokens'),
    messages: toMessages(input)
  };
  if (input.tools && input.tools.length && input.toolChoice !== 'none') {
    body.tools = input.tools.map(function (tool) {
      return { type: 'function', 'function': { name: tool.name, description: tool.description, parameters: tool.parameters } };
    });
  }

  var keys = localConfig.getItem('apiKeys') || [];
  var failure = { code: 'key', kind: 'auth' };
  for (var k = 0; k < keys.length; k++) {
    var res;
    try {
      res = fetch(API, { method: 'POST', stream: true, headers: { authorization: 'Bearer ' + keys[k] }, body: body });
      if (res.ok) return readStream(res);
      failure = httpError(res);
      res.close();
    } catch (e) {
      return error('server', e.name === 'NetworkError' ? 'network' : 'server');
    }
    // Another key can only help with these.
    if (failure.kind !== 'auth' && failure.kind !== 'quota' && failure.kind !== 'rateLimited') break;
  }
  return error(failure.code, failure.kind, failure.wait);
}
