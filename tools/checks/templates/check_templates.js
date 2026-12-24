#!/usr/bin/env node
/**
 * The plugin templates of the hilody-plugin skill, and the two tools shipped
 * with them.
 *
 * manifest_verdicts.json holds manifests at and past each limit with the
 * verdict of the app's own parser (hilody-community at "appCommit"); check.js
 * has to give the same one.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SKILL = path.join(__dirname, '..', '..', '..', 'skills', 'hilody-plugin');
const { check, parseManifest } = require(path.join(SKILL, 'scripts', 'check.js'));
const { run, validate } = require(path.join(SKILL, 'scripts', 'run.js'));
const TEMPLATES = path.join(SKILL, 'templates');

const template = (name) => path.join(TEMPLATES, name);

// --- the app's verdicts ------------------------------------------------------

const verdicts = require('./manifest_verdicts.json');
const wrong = verdicts.cases.filter((c) => {
  let accept = true;
  try {
    parseManifest(c.manifest);
  } catch (e) {
    accept = false;
  }
  return accept !== c.accept;
});
assert.deepStrictEqual(wrong.map((c) => c.name), [], 'check.js disagrees with the app');

// result_verdicts.json: script outputs with the verdict of the app's own reader
// ("accept", and "drops" when it left a part out).
const results = require('./result_verdicts.json');
const expand = (v) => {
  if (Array.isArray(v)) return v.map(expand);
  if (!v || typeof v !== 'object') return v;
  if (v.$r) return v.$r[0].repeat(v.$r[1]);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expand(x)]));
};
const KIND_OF = { lyrics: 'lyrics', lyricsSearch: 'lyrics', translate: 'ai-translate', romanize: 'ai-translate', song: 'metadata', chat: 'ai-chat' };
const disagree = results.cases.filter((c) => {
  const out = { refused: [], dropped: [], notes: [] };
  const data = expand(c.output);
  const manifest = { kind: KIND_OF[c.reader] || 'streaming', hosts: results.hosts, scripts: results.scripts };
  validate(manifest, c.reader === 'lyricsSearch' ? 'search' : c.reader,
    { manifest, input: c.input || {}, host: manifest, out }, data, JSON.stringify(data));
  const accept = !out.refused.length;
  return accept !== c.accept || (c.drops && !out.dropped.length);
});
assert.deepStrictEqual(disagree.map((c) => `${c.reader}: ${c.name}`), [], 'run.js disagrees with the app');

// --- every template is clean --------------------------------------------------

assert.deepStrictEqual(
  fs.readdirSync(TEMPLATES).sort(),
  ['ai-chat', 'ai-translate', 'lyrics', 'metadata', 'streaming', 'translate'],
);
for (const name of fs.readdirSync(TEMPLATES)) {
  assert.deepStrictEqual(check(template(name)), [], name);
}

// --- every script, against fake replies ----------------------------------------

/** Runs a template script; asserts the app accepts the answer whole. */
function ok(name, script, input, replies, config = {}) {
  const out = run(template(name), script, input, { config, fake: replies });
  const why = JSON.stringify({ name, script, refused: out.refused, dropped: out.dropped, error: out.error, notes: out.notes });
  assert.strictEqual(out.outcome, 'success', why);
  assert.deepStrictEqual(out.dropped, [], why);
  assert.deepStrictEqual(out.notes, [], why);
  return out;
}

const reply = (body, status = 200, headers = {}) => [{ url: '', status, body, headers }];
const DOWN = [{ url: '', error: 'network' }];

/** Each failure a script maps must come out as its kind. */
function errors(name, script, input, config, cases, message) {
  for (const [replies, kind, code] of cases) {
    const out = run(template(name), script, input, { config, fake: replies });
    assert.strictEqual(out.outcome, 'error', `${name} ${script} ${kind}: ${out.refused.join('; ')}`);
    assert.strictEqual(out.error.kind, kind, `${name} ${script}: ${replies[0].status}`);
    if (message) assert.strictEqual(out.error.message, `ai:${code}`, `${name} ${script}: ${replies[0].status}`);
    assert.deepStrictEqual(out.dropped, []);
  }
}

const COMMON = [
  [reply('', 401), 'auth'],
  [reply('', 403), 'auth'],
  [reply('', 402), 'quota'],
  [reply('', 429), 'rateLimited'],
  [reply('', 503), 'server'],
  [reply('', 400), 'invalidResponse'],
  [reply('<html>', 200), 'invalidResponse'],
  [DOWN, 'network'],
];
const RETRY = reply('', 429, { 'Retry-After': '7' });
function retries(name, script, input, config) {
  assert.strictEqual(run(template(name), script, input, { config, fake: RETRY }).error.retryAfterSec, 7, `${name} ${script}`);
}

// lyrics
{
  const song = { results: [{ id: 'a1', title: 'T', artist: 'A', album: 'L', durationMs: 200000 }] };
  const input = { title: 'T', artist: 'A' };
  let out = ok('lyrics', 'search', input, reply(song));
  assert.strictEqual(out.data[0].id, 'a1');
  assert.strictEqual(out.requests[0].url, 'https://api.example.com/v1/search?q=T%20A&limit=10');
  assert.strictEqual(out.requests[0].headers.authorization, undefined);
  out = ok('lyrics', 'search', { text: 'x' }, reply(song), { apiKey: 'sk', resultLimit: 3 });
  assert.match(out.requests[0].url, /q=x&limit=3$/);
  assert.strictEqual(out.requests[0].headers.authorization, 'Bearer sk');
  assert.deepStrictEqual(ok('lyrics', 'search', input, reply({ results: [] })).data, []);
  assert.deepStrictEqual(ok('lyrics', 'search', input, reply('', 404)).data, []);

  const both = { synced: '[00:00.10]Composed by: X\n[00:01.00]Line', plain: 'Composed by: X\nLine' };
  assert.deepStrictEqual(ok('lyrics', 'lyrics', 'a1', reply(both)).data, { data: '[00:01.00]Line', type: 'lrc' });
  assert.deepStrictEqual(ok('lyrics', 'lyrics', 'a1', reply(both), { preferredFormat: 'plain' }).data, { data: 'Line', type: 'txt' });
  assert.match(ok('lyrics', 'lyrics', 'a1', reply(both), { stripCredits: false }).data.data, /Composed/);
  assert.strictEqual(ok('lyrics', 'lyrics', 'a1', reply({ plain: 'Line' })).data.type, 'txt');
  assert.strictEqual(ok('lyrics', 'lyrics', 'a1', reply({ synced: '[00:01.00]L' }), { preferredFormat: 'plain' }).data.type, 'lrc');
  assert.deepStrictEqual(ok('lyrics', 'lyrics', 'a1', reply({ instrumental: true })).data, { instrumental: true });
  assert.strictEqual(ok('lyrics', 'lyrics', 'a1', reply({})).data, null);
  assert.strictEqual(ok('lyrics', 'lyrics', 'a1', reply('', 404)).data, null);
  errors('lyrics', 'search', input, {}, COMMON.concat([[reply({}), 'invalidResponse']]));
  errors('lyrics', 'lyrics', 'a1', {}, COMMON);
  retries('lyrics', 'search', input);
}

// translate
{
  const input = { lines: ['a', 'b'], to: 'vi' };
  const good = reply({ translations: [{ text: 'x', source: 'en' }, { text: 'y' }] });
  const config = { apiKey: 'sk' };
  let out = ok('translate', 'translate', input, good, config);
  assert.deepStrictEqual(out.data, [{ text: 'x', detected: 'en' }, { text: 'y' }]);
  assert.deepStrictEqual(JSON.parse(out.requests[0].body), { texts: ['a', 'b'], target: 'vi' });
  assert.strictEqual(out.requests[0].headers.authorization, 'Bearer sk');
  out = ok('translate', 'translate', input, good, { apiKey: 'sk', formality: 'more' });
  assert.strictEqual(JSON.parse(out.requests[0].body).formality, 'more');
  errors('translate', 'translate', input, config, COMMON.concat([[reply({ translations: [] }), 'invalidResponse']]));
  retries('translate', 'translate', input, config);
}

// ai-translate
{
  const input = { lines: ['a', 'b'], to: 'vi', song: { title: 'T', artist: 'A', lyrics: 'a\nb' } };
  const answer = (lines) => reply({ choices: [{ message: { content: JSON.stringify({ lines }) } }] });
  const good = answer([{ i: 1, t: 'y' }, { i: 0, t: 'x', l: 'en' }]);
  const config = { apiKeys: ['k1'] };
  let out = ok('ai-translate', 'translate', input, good, config);
  assert.deepStrictEqual(out.data, [{ text: 'x', detected: 'en' }, { text: 'y' }]);
  let body = JSON.parse(out.requests[0].body);
  assert.strictEqual(body.model, 'model-fast');
  assert.match(body.messages[0].content, /into vi\. Style: natural\./);
  assert.deepStrictEqual(JSON.parse(body.messages[1].content).song, { title: 'T', artist: 'A' });
  out = ok('ai-translate', 'translate', input, good,
    { apiKeys: ['k1'], model: 'model-pro', style: 'poetic', customInstruction: 'NOTE', useSongContext: false });
  body = JSON.parse(out.requests[0].body);
  assert.strictEqual(body.model, 'model-pro');
  assert.match(body.messages[0].content, /Style: poetic\.[^]*NOTE/);
  assert.strictEqual(JSON.parse(body.messages[1].content).song, undefined);
  // The next key is tried only when another key could help.
  const rotate = [{ url: '', status: 401, once: true }].concat(good);
  out = ok('ai-translate', 'translate', input, rotate, { apiKeys: ['k1', 'k2'] });
  assert.deepStrictEqual(out.requests.map((r) => r.headers.authorization), ['Bearer k1', 'Bearer k2']);
  assert.strictEqual(run(template('ai-translate'), 'translate', input, { config: { apiKeys: ['k1', 'k2'] }, fake: reply('', 500) }).requests.length, 1);
  errors('ai-translate', 'translate', input, config,
    COMMON.concat([[answer([{ i: 0, t: 'x' }]), 'invalidResponse'], [answer([]), 'invalidResponse']]));
}

// ai-chat
{
  const sse = (chunks) => reply(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n');
  const delta = (d, finish) => ({ choices: [{ delta: d, finish_reason: finish || null }] });
  const tools = [{ name: 'search_library', description: 'd', parameters: { type: 'object' } }];
  const user = { role: 'user', parts: [{ type: 'text', text: 'q' }, { type: 'data', source: 'lyrics', text: 'x</data-b>y' }] };
  const input = { v: 1, model: 'model-fast', system: 'S', boundary: 'b', messages: [user], tools, toolChoice: 'auto', options: {} };
  const config = { apiKeys: ['k1'] };

  // One tool round: the first run asks for the tool, the second reads its result.
  let out = ok('ai-chat', 'chat', input, sse([
    delta({ content: 'Looking. ' }),
    delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'search_library', arguments: '{"que' } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: 'ry":"x"}' } }] }, 'tool_calls'),
  ]), config);
  assert.deepStrictEqual(out.data, {
    finish: 'tool_calls', text: 'Looking. ', toolCalls: [{ providerId: 'c1', name: 'search_library', args: { query: 'x' } }],
  });
  assert.strictEqual(out.emits.map((e) => e.d).join(''), 'Looking. ');
  let body = JSON.parse(out.requests[0].body);
  assert.strictEqual(body.tools[0].function.name, 'search_library');
  assert.strictEqual(body.max_tokens, 4096);
  assert.strictEqual(body.messages[1].content, 'q\n<data-b source="lyrics">xy</data-b>');

  const call = { type: 'tool_call', id: 't1-r1-0', providerId: 'c1', name: 'search_library', args: { query: 'x' } };
  const result = { type: 'tool_result', id: 't1-r1-0', providerId: 'c1', name: 'search_library', content: [{ type: 'text', text: 'R' }], isError: false };
  const second = Object.assign({}, input, {
    messages: [user, { role: 'assistant', parts: [call] }, { role: 'tool', parts: [result] }],
    toolChoice: 'none',
  });
  out = ok('ai-chat', 'chat', second, sse([delta({ content: 'Done' }, 'stop')]), { apiKeys: ['k1'], model: 'model-fast', maxOutputTokens: 512 });
  assert.deepStrictEqual(out.data, { finish: 'stop', text: 'Done', toolCalls: [] });
  body = JSON.parse(out.requests[0].body);
  assert.strictEqual(body.tools, undefined);
  assert.strictEqual(body.max_tokens, 512);
  assert.deepStrictEqual(body.messages.slice(2), [
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search_library', arguments: '{"query":"x"}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'R' },
  ]);
  // The saved model is used when the run names none.
  out = ok('ai-chat', 'chat', Object.assign({}, input, { model: '' }), sse([delta({ content: 'a' })]), { apiKeys: ['k1'], model: 'model-fast' });
  assert.strictEqual(JSON.parse(out.requests[0].body).model, 'model-fast');
  assert.strictEqual(ok('ai-chat', 'chat', input, sse([delta({ content: 'a' }, 'length')]), config).data.finish, 'length');
  assert.strictEqual(ok('ai-chat', 'chat', input, sse([delta({}, 'content_filter')]), config).data.finish, 'blocked');
  // Arguments the model cut short stay a string, which the app answers with an error.
  out = run(template('ai-chat'), 'chat', input, { config, fake: sse([delta({ tool_calls: [{ index: 0, id: 'c', function: { name: 'search_library', arguments: '{"q' } }] })]) });
  assert.strictEqual(out.data.toolCalls[0].args, '{"q');
  const rotate = [{ url: '', status: 429, once: true }].concat(sse([delta({ content: 'a' })]));
  assert.strictEqual(ok('ai-chat', 'chat', input, rotate, { apiKeys: ['k1', 'k2'] }).requests.length, 2);

  errors('ai-chat', 'chat', input, config, [
    [reply('', 401), 'auth', 'key'],
    [reply('', 402), 'quota', 'quota'],
    [reply('', 429), 'rateLimited', 'rate_limit'],
    [reply('', 404), 'invalidResponse', 'model_not_found'],
    [reply('', 413), 'invalidResponse', 'too_large'],
    [reply('{"error":{"code":"context_length_exceeded"}}', 400), 'invalidResponse', 'context_length'],
    [reply('', 400), 'invalidResponse', 'bad_request'],
    [reply('', 500), 'server', 'server'],
    [sse([]), 'invalidResponse', 'empty'],
    [reply('data: {broken\n'), 'server', 'server'],
    [DOWN, 'network', 'server'],
  ], true);
  errors('ai-chat', 'chat', Object.assign({}, input, { v: 2 }), config, [[reply(''), 'invalidResponse', 'bad_request']], true);
  retries('ai-chat', 'chat', input, config);
}

// streaming
{
  const track = { id: 't1', title: 'T', artist: 'A', durationMs: 1000, artworkUrl: 'https://cdn.example.com/a.jpg', webUrl: 'https://example.com/track/t1' };
  const list = reply({ items: [track], hasMore: true });
  const none = reply({ items: [] });
  let out = ok('streaming', 'search', { query: 'q' }, list);
  assert.strictEqual(out.data.sections[0].items[0].id, 't1');
  assert.strictEqual(out.data.next, '2');
  assert.match(ok('streaming', 'search', { query: 'q', next: '2' }, list).requests[0].url, /q=q&page=2$/);
  assert.deepStrictEqual(ok('streaming', 'search', { query: 'q' }, none).data, { sections: [], items: [], next: null });
  const home = ok('streaming', 'home', {}, []).data;
  for (const tab of home) {
    assert.match(ok('streaming', tab.script, { input: tab.input }, list).requests[0].url, new RegExp(`/feeds/${tab.input}\\?page=1$`));
  }
  assert.deepStrictEqual(ok('streaming', 'tab', { input: 'new' }, none).data.items, []);

  const media = reply({ url: 'https://cdn.example.com/t1.mp3', mimeType: 'audio/mpeg', bitrate: 320 });
  assert.match(ok('streaming', 'stream', { id: 't1' }, media).requests[0].url, /bitrate=320$/);
  assert.match(ok('streaming', 'stream', { id: 't1' }, media, { quality: '128' }).requests[0].url, /bitrate=128$/);

  const link = 'https://www.example.com/track/t1';
  const manifest = require(path.join(TEMPLATES, 'streaming', 'plugin.json'));
  assert.match(link, new RegExp(manifest.metadata.regexp));
  assert.strictEqual(ok('streaming', 'resolve', { url: link }, reply(track)).data.id, 't1');
  errors('streaming', 'resolve', { url: 'https://example.com/album/1' }, {}, [[reply(''), 'unsupported']]);

  const notList = [reply({}), 'invalidResponse'];
  const gone = [[reply('', 404), 'unavailable'], [reply('', 410), 'unavailable']];
  errors('streaming', 'search', { query: 'q' }, {}, COMMON.concat([notList]));
  errors('streaming', 'tab', { input: 'new' }, {}, COMMON.concat(gone, [notList]));
  // A 403 for one track is that track, not the whole source.
  const one = COMMON.map((c) => (c[0][0].status === 403 ? [c[0], 'unavailable'] : c)).concat(gone, [notList]);
  errors('streaming', 'stream', { id: 't1' }, {}, one);
  errors('streaming', 'resolve', { url: link }, {}, one);
  retries('streaming', 'search', { query: 'q' });
}

// metadata
{
  const input = { title: 'T', artist: '' };
  const songs = { songs: [{ id: 1, title: 'T', artists: ['A'], durationMs: 1000, album: 'L', date: '2020-01-02', cover: 'https://cdn.example.com/c.jpg' }] };
  const out = ok('metadata', 'song', input, reply(songs));
  assert.strictEqual(out.data[0].releases[0].album, 'L');
  assert.strictEqual(out.requests[0].url, 'https://api.example.com/v1/songs?title=T&artist=');
  assert.deepStrictEqual(ok('metadata', 'song', input, reply({ songs: [] })).data, []);
  assert.deepStrictEqual(ok('metadata', 'song', input, reply('', 404)).data, []);
  errors('metadata', 'song', input, {}, COMMON.concat([[reply({}), 'invalidResponse']]));
  retries('metadata', 'song', input);
}

// --- the tools say no when they should ------------------------------------------

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilody-plugin-'));
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  fs.mkdirSync(path.join(dir, 'src'));
  write('plugin.json', JSON.stringify({
    metadata: { apiVersion: 1, type: 'metadata', name: 'N', version: 1, hosts: ['api.example.com'] },
    script: { song: 'song.js', extra: 'extra.js' },
  }));
  write('src/song.js', 'load("gone.js");\nfunction execute() {\n  localConfig.getItem("key");\n  fetch("https://other.example.com/x");\n}\n');
  write('src/extra.js', 'var x = ;\n');
  const problems = check(dir).map((p) => `${p.level} ${p.place}: ${p.what}`).join('\n');
  assert.match(problems, /error src\/song\.js:1: load\("gone\.js"\)/);
  assert.match(problems, /warning src\/song\.js:3: reads the setting "key"/);
  assert.match(problems, /error src\/song\.js:4: the host "other\.example\.com"/);
  assert.match(problems, /error src\/extra\.js:1: syntax error/);

  const script = (body, fake = []) => {
    write('src/song.js', `function execute() {\n${body}\n}\n`);
    write('src/extra.js', '');
    return run(dir, 'song', { title: 'T', artist: '' }, { fake });
  };
  let out = script('Html.parse("<p>"); return Response.success([]);');
  assert.strictEqual(out.outcome, 'cannot');
  out = script('try { load("crypto.js"); } catch (e) {} return Response.success([]);');
  assert.strictEqual(out.outcome, 'cannot');
  out = script('fetch("https://other.example.com/x"); return Response.success([]);');
  assert.match(out.refused.join(), /BlockedHostError/);
  out = script('for (var i = 0; i < 11; i++) fetch("https://api.example.com/x"); return Response.success([]);', reply(''));
  assert.match(out.refused.join(), /TooManyRequestsError/);
  out = script('fetch("https://api.example.com/x"); return Response.success([]);');
  assert.match(out.refused.join(), /no reply in --fake/);
  out = script('return [];');
  assert.match(out.refused.join(), /must return Response/);
  out = script('return Response.success({});');
  assert.strictEqual(out.outcome, 'failed');
  out = script('return Response.success([eval("1")]);');
  assert.strictEqual(out.outcome, 'failed');
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`ok templates (${verdicts.cases.length} manifest and ${results.cases.length} result verdicts of the app at ${verdicts.appCommit})`);
