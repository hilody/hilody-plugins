#!/usr/bin/env node
/**
 * The plugin templates of the hilody-plugin skill, and the two tools shipped
 * with them.
 *
 * manifest_verdicts.json holds manifests at and past each limit with the
 * baseline from the app parser, updated for host-api.md as of the app commit in
 * tools/app-commit.txt. check.js has to give the same one.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const SKILL = path.join(__dirname, '..', '..', '..', 'skills', 'hilody-plugin');
const { check, parseManifest } = require(path.join(SKILL, 'scripts', 'check.js'));
const { run, validate, wallTime, CHILD } = require(path.join(SKILL, 'scripts', 'run.js'));
const TEMPLATES = path.join(SKILL, 'templates');

const template = (name) => path.join(TEMPLATES, name);

// --- the app's verdicts ------------------------------------------------------
//
// The two files are the verdicts of the app at that commit and are never edited
// here. SUPERSEDED names the cases the contract now answers the other way; each
// has to keep disagreeing, so a stale name fails too. Replace both files and
// clear the list when the app ships its own copies of the new contract.
const SUPERSEDED = require('./superseded_verdicts.js');

const appCommit = fs.readFileSync(path.join(__dirname, '..', '..', 'app-commit.txt'), 'utf8').trim().slice(0, 9);
const verdicts = require('./manifest_verdicts.json');
// The manifest verdicts are written with `metadata.type` and one-word script
// names. Each is rewritten to role names, as the app does for an installed
// plugin of that form, so their limits keep testing the reader.
const LYRICS = { search: 'lyrics.search', lyrics: 'lyrics.get' };
const TRANSLATE = { translate: 'translate.lines', romanize: 'romanize.lines' };
const MUSIC = Object.fromEntries(['search', 'stream', 'home', 'genre', 'album', 'artist', 'playlist', 'related', 'lyrics']
  .map((name) => [name, `music.${name}`]).concat([['autocomplete', 'music.suggest'], ['resolve', 'music.link']]));
const RENAMES = {
  lyrics: LYRICS, translate: TRANSLATE, 'ai-translate': TRANSLATE, streaming: MUSIC,
  metadata: { song: 'info.search' }, 'ai-chat': { chat: 'chat.reply' },
};
const renameScripts = (scripts, table) => Object.fromEntries(Object.entries(scripts)
  .map(([key, file]) => [Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key, file]));
function upgrade(root) {
  const metadata = root && root.metadata;
  const type = metadata && metadata.type;
  if (!Object.prototype.hasOwnProperty.call(RENAMES, type)) return root;
  delete metadata.type;
  if (type === 'ai-translate' || type === 'ai-chat') metadata.usesAi = true;
  if (root.script && typeof root.script === 'object' && !Array.isArray(root.script)) {
    root.script = renameScripts(root.script, RENAMES[type]);
  }
  return root;
}
const wrong = verdicts.cases.filter((c) => {
  let accept = true;
  try {
    parseManifest(c.manifest, upgrade);
  } catch (e) {
    accept = false;
  }
  return accept !== c.accept;
});
assert.deepStrictEqual(wrong.map((c) => c.name).sort(), Object.keys(SUPERSEDED.manifest).sort(), 'check.js disagrees with the app');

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
// The result verdicts name the script by its old name.
const SCRIPT_OF = {
  ...MUSIC, lyrics: 'lyrics.get', lyricsSearch: 'lyrics.search', translate: 'translate.lines',
  romanize: 'romanize.lines', song: 'info.search', chat: 'chat.reply',
};
const resultScripts = renameScripts(results.scripts, MUSIC);
// Their detail answers have the header at the top and "items"; the same values
// are moved to {info, tracks}, so the limits on them are still tried.
const HEADER = ['title', 'subtitle', 'artist', 'artists', 'artworkUrl', 'webUrl', 'description', 'year', 'trackCount'];
function detail(output, input) {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return output;
  const { info, items, tracks, ...rest } = output;
  const header = Object.fromEntries(HEADER.filter((key) => key in rest).map((key) => [key, rest[key]]));
  for (const key of HEADER) delete rest[key];
  const list = tracks === undefined || tracks === null ? items : tracks;
  if (list !== undefined) rest.tracks = list;
  if (!(input && input.next)) rest.info = info === undefined || info === null ? header : info;
  return rest;
}
const disagree = results.cases.filter((c) => {
  const out = { refused: [], dropped: [], notes: [] };
  const data = ['album', 'playlist', 'artist'].includes(c.reader) ? detail(expand(c.output), c.input) : expand(c.output);
  const manifest = { kind: KIND_OF[c.reader] || 'streaming', scripts: resultScripts };
  validate(manifest, SCRIPT_OF[c.reader] || c.reader,
    { manifest, input: c.input || {}, host: manifest, out }, data, JSON.stringify(data));
  const accept = !out.refused.length;
  // The baseline only recorded some drops. URL cases also assert retention.
  const checkDrops = c.drops || /artworkUrl|webUrl|^picture /.test(c.name);
  return accept !== c.accept || (checkDrops && c.drops !== !!out.dropped.length);
});
assert.deepStrictEqual(disagree.map((c) => `${c.reader}: ${c.name}`).sort(), Object.keys(SUPERSEDED.results).sort(), 'run.js disagrees with the app');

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
  let out = ok('lyrics', 'lyrics.search', input, reply(song));
  assert.strictEqual(out.data[0].id, 'a1');
  assert.strictEqual(out.requests[0].url, 'https://api.example.com/v1/search?q=T%20A&limit=10');
  assert.strictEqual(out.requests[0].headers.authorization, undefined);
  out = ok('lyrics', 'lyrics.search', { text: 'x' }, reply(song), { apiKey: 'sk', resultLimit: 3 });
  assert.match(out.requests[0].url, /q=x&limit=3$/);
  assert.strictEqual(out.requests[0].headers.authorization, 'Bearer sk');
  assert.deepStrictEqual(ok('lyrics', 'lyrics.search', input, reply({ results: [] })).data, []);
  assert.deepStrictEqual(ok('lyrics', 'lyrics.search', input, reply('', 404)).data, []);

  const both = { synced: '[00:00.10]Composed by: X\n[00:01.00]Line', plain: 'Composed by: X\nLine' };
  assert.deepStrictEqual(ok('lyrics', 'lyrics.get', { id: 'a1' }, reply(both)).data, { data: '[00:01.00]Line', type: 'lrc' });
  assert.deepStrictEqual(ok('lyrics', 'lyrics.get', { id: 'a1' }, reply(both), { preferredFormat: 'plain' }).data, { data: 'Line', type: 'txt' });
  assert.match(ok('lyrics', 'lyrics.get', { id: 'a1' }, reply(both), { stripCredits: false }).data.data, /Composed/);
  assert.strictEqual(ok('lyrics', 'lyrics.get', { id: 'a1' }, reply({ plain: 'Line' })).data.type, 'txt');
  assert.strictEqual(ok('lyrics', 'lyrics.get', { id: 'a1' }, reply({ synced: '[00:01.00]L' }), { preferredFormat: 'plain' }).data.type, 'lrc');
  assert.deepStrictEqual(ok('lyrics', 'lyrics.get', { id: 'a1' }, reply({ instrumental: true })).data, { instrumental: true });
  assert.strictEqual(ok('lyrics', 'lyrics.get', { id: 'a1' }, reply({})).data, null);
  assert.strictEqual(ok('lyrics', 'lyrics.get', { id: 'a1' }, reply('', 404)).data, null);
  errors('lyrics', 'lyrics.search', input, {}, COMMON.concat([[reply({}), 'invalidResponse']]));
  errors('lyrics', 'lyrics.get', { id: 'a1' }, {}, COMMON);
  retries('lyrics', 'lyrics.search', input);
}

// translate
{
  const input = { lines: ['a', 'b'], to: 'vi' };
  const good = reply({ translations: [{ text: 'x', source: 'en' }, { text: 'y' }] });
  const config = { apiKey: 'sk' };
  let out = ok('translate', 'translate.lines', input, good, config);
  assert.deepStrictEqual(out.data, [{ text: 'x', detected: 'en' }, { text: 'y' }]);
  assert.deepStrictEqual(JSON.parse(out.requests[0].body), { texts: ['a', 'b'], target: 'vi' });
  assert.strictEqual(out.requests[0].headers.authorization, 'Bearer sk');
  out = ok('translate', 'translate.lines', input, good, { apiKey: 'sk', formality: 'more' });
  assert.strictEqual(JSON.parse(out.requests[0].body).formality, 'more');
  errors('translate', 'translate.lines', input, config, COMMON.concat([[reply({ translations: [] }), 'invalidResponse']]));
  retries('translate', 'translate.lines', input, config);
}

// ai-translate
{
  const input = { lines: ['a', 'b'], to: 'vi', song: { title: 'T', artist: 'A', lyrics: 'a\nb' } };
  const answer = (lines) => reply({ choices: [{ message: { content: JSON.stringify({ lines }) } }] });
  const good = answer([{ i: 1, t: 'y' }, { i: 0, t: 'x', l: 'en' }]);
  const config = { apiKeys: ['k1'] };
  let out = ok('ai-translate', 'translate.lines', input, good, config);
  assert.deepStrictEqual(out.data, [{ text: 'x', detected: 'en' }, { text: 'y' }]);
  let body = JSON.parse(out.requests[0].body);
  assert.strictEqual(body.model, 'model-fast');
  assert.match(body.messages[0].content, /into vi\. Style: natural\./);
  assert.deepStrictEqual(JSON.parse(body.messages[1].content).song, { title: 'T', artist: 'A' });
  out = ok('ai-translate', 'translate.lines', input, good,
    { apiKeys: ['k1'], model: 'model-pro', style: 'poetic', customInstruction: 'NOTE', useSongContext: false });
  body = JSON.parse(out.requests[0].body);
  assert.strictEqual(body.model, 'model-pro');
  assert.match(body.messages[0].content, /Style: poetic\.[^]*NOTE/);
  assert.strictEqual(JSON.parse(body.messages[1].content).song, undefined);
  // The next key is tried only when another key could help.
  const rotate = [{ url: '', status: 401, once: true }].concat(good);
  out = ok('ai-translate', 'translate.lines', input, rotate, { apiKeys: ['k1', 'k2'] });
  assert.deepStrictEqual(out.requests.map((r) => r.headers.authorization), ['Bearer k1', 'Bearer k2']);
  assert.strictEqual(run(template('ai-translate'), 'translate.lines', input, { config: { apiKeys: ['k1', 'k2'] }, fake: reply('', 500) }).requests.length, 1);
  errors('ai-translate', 'translate.lines', input, config,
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
  let out = ok('ai-chat', 'chat.reply', input, sse([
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
  out = ok('ai-chat', 'chat.reply', second, sse([delta({ content: 'Done' }, 'stop')]), { apiKeys: ['k1'], model: 'model-fast', maxOutputTokens: 512 });
  assert.deepStrictEqual(out.data, { finish: 'stop', text: 'Done', toolCalls: [] });
  body = JSON.parse(out.requests[0].body);
  assert.strictEqual(body.tools, undefined);
  assert.strictEqual(body.max_tokens, 512);
  assert.deepStrictEqual(body.messages.slice(2), [
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search_library', arguments: '{"query":"x"}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'R' },
  ]);
  // The saved model is used when the run names none.
  out = ok('ai-chat', 'chat.reply', Object.assign({}, input, { model: '' }), sse([delta({ content: 'a' })]), { apiKeys: ['k1'], model: 'model-fast' });
  assert.strictEqual(JSON.parse(out.requests[0].body).model, 'model-fast');
  assert.strictEqual(ok('ai-chat', 'chat.reply', input, sse([delta({ content: 'a' }, 'length')]), config).data.finish, 'length');
  assert.strictEqual(ok('ai-chat', 'chat.reply', input, sse([delta({}, 'content_filter')]), config).data.finish, 'blocked');
  // Arguments the model cut short stay a string, which the app answers with an error.
  out = run(template('ai-chat'), 'chat.reply', input, { config, fake: sse([delta({ tool_calls: [{ index: 0, id: 'c', function: { name: 'search_library', arguments: '{"q' } }] })]) });
  assert.strictEqual(out.data.toolCalls[0].args, '{"q');
  const rotate = [{ url: '', status: 429, once: true }].concat(sse([delta({ content: 'a' })]));
  assert.strictEqual(ok('ai-chat', 'chat.reply', input, rotate, { apiKeys: ['k1', 'k2'] }).requests.length, 2);

  errors('ai-chat', 'chat.reply', input, config, [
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
  errors('ai-chat', 'chat.reply', Object.assign({}, input, { v: 2 }), config, [[reply(''), 'invalidResponse', 'bad_request']], true);
  retries('ai-chat', 'chat.reply', input, config);
}

// streaming
{
  const track = { id: 't1', title: 'T', artist: 'A', durationMs: 1000, artworkUrl: 'https://cdn.example.com/a.jpg', webUrl: 'https://example.com/track/t1' };
  const list = reply({ items: [track], hasMore: true });
  const none = reply({ items: [] });
  let out = ok('streaming', 'music.search', { query: 'q' }, list);
  assert.strictEqual(out.data.sections[0].items[0].id, 't1');
  assert.strictEqual(out.data.next, '2');
  assert.match(ok('streaming', 'music.search', { query: 'q', next: '2' }, list).requests[0].url, /q=q&page=2$/);
  assert.deepStrictEqual(ok('streaming', 'music.search', { query: 'q' }, none).data, { items: [], next: null });
  const home = ok('streaming', 'music.home', {}, []).data;
  for (const tab of home) {
    assert.match(ok('streaming', tab.script, { input: tab.input }, list).requests[0].url, new RegExp(`/feeds/${tab.input}\\?page=1$`));
  }
  assert.deepStrictEqual(ok('streaming', 'tab', { input: 'new' }, none).data.items, []);

  const media = reply({ url: 'https://cdn.example.com/t1.mp3', mimeType: 'audio/mpeg', bitrate: 320 });
  assert.match(ok('streaming', 'music.stream', { id: 't1' }, media).requests[0].url, /bitrate=320$/);
  assert.match(ok('streaming', 'music.stream', { id: 't1' }, media, { quality: '128' }).requests[0].url, /bitrate=128$/);

  const link = 'https://www.example.com/track/t1';
  const manifest = require(path.join(TEMPLATES, 'streaming', 'plugin.json'));
  assert.match(link, new RegExp(manifest.metadata.regexp));
  assert.strictEqual(ok('streaming', 'music.link', { url: link }, reply(track)).data.id, 't1');
  errors('streaming', 'music.link', { url: 'https://example.com/album/1' }, {}, [[reply(''), 'unsupported']]);

  const notList = [reply({}), 'invalidResponse'];
  const gone = [[reply('', 404), 'unavailable'], [reply('', 410), 'unavailable']];
  errors('streaming', 'music.search', { query: 'q' }, {}, COMMON.concat([notList]));
  errors('streaming', 'tab', { input: 'new' }, {}, COMMON.concat(gone, [notList]));
  // A 403 for one track is that track, not the whole source.
  const one = COMMON.map((c) => (c[0][0].status === 403 ? [c[0], 'restricted'] : c)).concat(gone, [notList]);
  errors('streaming', 'music.stream', { id: 't1' }, {}, one);
  errors('streaming', 'music.link', { url: link }, {}, one);
  retries('streaming', 'music.search', { query: 'q' });
}

// metadata
{
  const input = { title: 'T', artist: '' };
  const songs = { songs: [{ id: 1, title: 'T', artists: ['A'], durationMs: 1000, album: 'L', date: '2020-01-02', cover: 'https://cdn.example.com/c.jpg' }] };
  const out = ok('metadata', 'info.search', input, reply(songs));
  assert.strictEqual(out.data[0].releases[0].album, 'L');
  assert.strictEqual(out.requests[0].url, 'https://api.example.com/v1/songs?title=T&artist=');
  assert.deepStrictEqual(ok('metadata', 'info.search', input, reply({ songs: [] })).data, []);
  assert.deepStrictEqual(ok('metadata', 'info.search', input, reply('', 404)).data, []);
  errors('metadata', 'info.search', input, {}, COMMON.concat([[reply({}), 'invalidResponse']]));
  retries('metadata', 'info.search', input);
}

// --- the tools say no when they should ------------------------------------------

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilody-plugin-'));
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  fs.mkdirSync(path.join(dir, 'src'));
  write('plugin.json', JSON.stringify({
    metadata: { apiVersion: 1, name: 'N', version: 1 },
    script: { 'info.search': 'song.js', extra: 'extra.js' },
  }));
  write('src/song.js', 'load("gone.js");\nfunction execute() {\n  localConfig.getItem("key");\n  fetch("http://8.8.8.8/x");\n}\n');
  write('src/extra.js', 'var x = ;\n');
  const problems = check(dir).map((p) => `${p.level} ${p.place}: ${p.what}`).join('\n');
  assert.match(problems, /error src\/song\.js:1: load\("gone\.js"\)/);
  assert.match(problems, /warning src\/song\.js:3: reads the setting "key"/);
  assert.match(problems, /error src\/song\.js:4: http requires a local address/);
  assert.match(problems, /error src\/extra\.js:1: syntax error/);

  const script = (body, fake = []) => {
    write('src/song.js', `function execute() {\n${body}\n}\n`);
    write('src/extra.js', '');
    return run(dir, 'info.search', { title: 'T', artist: '' }, { fake });
  };
  let out = script('Html.parse("<p>"); return Response.success([]);');
  assert.strictEqual(out.outcome, 'cannot');
  out = script('try { load("crypto.js"); } catch (e) {} return Response.success([]);');
  assert.strictEqual(out.outcome, 'cannot');
  out = script('fetch("http://8.8.8.8/x"); return Response.success([]);');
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

// --- what a template does that no reply above shows --------------------------------

{
  const delta = (d, finish) => ({ choices: [{ delta: d, finish_reason: finish || null }] });
  const events = (chunks, done = true) => reply(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + (done ? 'data: [DONE]\n\n' : ''));
  const tools = [{ name: 'search_library', description: 'd', parameters: { type: 'object' } }];
  const input = { v: 1, model: 'model-fast', system: '', boundary: 'b', messages: [], tools, toolChoice: 'auto', options: { maxOutputTokens: 100 } };
  const config = { apiKeys: ['k1', 'k2'] };
  const chat = (fake, more) => run(template('ai-chat'), 'chat.reply', Object.assign({}, input, more), { config, fake });

  let out = chat(events([delta({ content: 'a' })]));
  assert.strictEqual(out.requests[0].headers.authorization, 'Bearer k1');
  assert.strictEqual(JSON.parse(out.requests[0].body).max_tokens, 100);
  assert.strictEqual(chat(reply('', 500)).requests.length, 1, 'another key does not help a 500');
  // A connection that closes without finish_reason or [DONE] is a cut reply.
  assert.strictEqual(chat(events([delta({ content: 'half' })], false)).error.message, 'ai:server');
  assert.strictEqual(chat(events([delta({ content: 'all' }, 'stop')], false)).data.finish, 'stop');
  assert.strictEqual(chat(events([delta({ content: 'a' }), { error: { message: 'x' } }])).error.message, 'ai:server');
  // Calls without an index: a new id starts a call, the rest belongs to the last.
  out = chat(events([
    delta({ tool_calls: [{ id: 'c1', function: { name: 'search_library', arguments: '{"q":' } }] }),
    delta({ tool_calls: [{ function: { arguments: '1}' } }] }),
    delta({ tool_calls: [{ id: 'c2', function: { name: 'search_library', arguments: '{}' } }] }, 'tool_calls'),
  ]));
  assert.deepStrictEqual(out.data.toolCalls.map((c) => [c.providerId, c.args]), [['c1', { q: 1 }], ['c2', {}]]);
  out = chat(events([delta({ tool_calls: [{ index: 0, id: 'c', function: { name: 'search_library', arguments: '{}' } }] }, 'length')]));
  assert.strictEqual(out.data.finish, 'length');
  const failed = { type: 'tool_result', id: 'i', name: 'search_library', content: [{ type: 'text', text: 'R' }], isError: true };
  out = chat(events([delta({ content: 'a' })]), { messages: [{ role: 'tool', parts: [failed] }] });
  assert.strictEqual(JSON.parse(out.requests[0].body).messages[0].content, 'Error: R');
  // Short pieces are gathered, a long one goes at once.
  out = chat(events(['a', 'b', 'c', 'x'.repeat(300), 'd'].map((t) => delta({ content: t }))));
  assert.strictEqual(out.emits.map((e) => e.d).join(''), `abc${'x'.repeat(300)}d`);
  assert.ok(out.emits.length < 5, `${out.emits.length} emits`);

  const two = { lines: ['a', 'b'], to: 'vi' };
  const lines = (list) => reply({ choices: [{ message: { content: JSON.stringify({ lines: list }) } }] });
  const translate = (fake) => run(template('ai-translate'), 'translate.lines', two, { config: { apiKeys: ['k'] }, fake });
  out = translate(lines([{ i: 0, t: 'x' }, { i: 0, t: 'again' }, { i: 1, t: 'y' }, { i: 2, t: 'z' }, { i: 0.5, t: 'z' }]));
  assert.deepStrictEqual(out.data, [{ text: 'x' }, { text: 'y' }]);
  assert.deepStrictEqual(JSON.parse(out.requests[0].body).response_format, { type: 'json_object' });
  assert.strictEqual(translate(reply('', 429, { 'Retry-After': '7' })).error.retryAfterSec, 7);

  out = run(template('streaming'), 'music.stream', { id: 'a/b?c' }, { fake: reply('', 404) });
  assert.match(out.requests[0].url, /\/tracks\/a%2Fb%3Fc\/stream/);

  const song = (i) => ({ id: `s${i}`, title: 'T', artists: ['A'], durationMs: 1000.5 });
  const songs = [null, { title: 'no id' }].concat(Array.from({ length: 12 }, (_, i) => song(i)));
  out = run(template('metadata'), 'info.search', { title: 'T', artist: '' }, { fake: reply({ songs }) });
  assert.strictEqual(out.outcome, 'success', out.refused.join());
  assert.deepStrictEqual(out.dropped, []);
  assert.strictEqual(out.data.length, 10);
  assert.strictEqual(out.data[0].durationMs, 1001);
}

// --- packages ------------------------------------------------------------------

/** A zip of `[name, content, {…}]` entries; the options break one record. */
function zip(files, { tail = Buffer.alloc(0) } = {}) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content, o = {}] of files) {
    const data = Buffer.from(content);
    const method = o.method === undefined ? 8 : o.method;
    const packed = method === 8 ? zlib.deflateRawSync(data) : data;
    const n = Buffer.from(name);
    const crc = o.crc === undefined ? zlib.crc32(data) : o.crc;
    const extra = Buffer.alloc(o.localExtra || 0);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(o.flags || 0, 6);
    head.writeUInt16LE(method, 8);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(n.length, 26);
    head.writeUInt16LE(extra.length, 28);
    local.push(head, n, extra, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    head.copy(entry, 8, 6, 30);
    entry.writeUInt16LE(0, 30);
    entry.writeUInt32LE(((o.mode || 0) << 16) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, n);
    offset += head.length + n.length + extra.length + packed.length;
  }
  const directory = Buffer.concat(central.concat(tail));
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length - tail.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat(local.concat(directory, end));
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hilody-checks-'));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
const CHECK = path.join(SKILL, 'scripts', 'check.js');
const RUN = path.join(SKILL, 'scripts', 'run.js');
const cli = (script, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const errorsOf = (target) => check(target).filter((p) => p.level === 'error').map((p) => `${p.place}: ${p.what}`).join('\n');

{
  const manifest = JSON.stringify({
    metadata: { apiVersion: 1, name: 'N', version: 1 },
    script: { 'info.search': 'song.js' },
  });
  const script = 'function execute() { return Response.success([]); }';
  const good = [['plugin.json', manifest], ['src/song.js', script]];
  const png = Buffer.alloc(24);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(png);
  png.writeUInt32BE(64, 16);
  png.writeUInt32BE(64, 20);
  const read = (bytes) => {
    const file = path.join(temp, 'p.zip');
    fs.writeFileSync(file, bytes);
    return check(file);
  };
  const clean = (name, bytes) => assert.deepStrictEqual(read(bytes), [], name);
  const refused = (name, bytes, why) => assert.match(read(bytes).filter((p) => p.level === 'error').map((p) => `${p.place}: ${p.what}`).join('\n'), why, name);
  const dropped = (name, bytes, why) => {
    const found = read(bytes);
    assert.deepStrictEqual(found.map((p) => p.level), ['warning'], name);
    assert.match(found[0].what, why, name);
  };

  clean('a plain package', zip(good));
  clean('a stored entry', zip([good[0], ['src/song.js', script, { method: 0 }]]));
  clean('a wrapping folder', zip(good.map(([n, c]) => [`x/${n}`, c])));
  clean('Finder files before the folder', zip([['__MACOSX/plugin.json', '{}']].concat(good.map(([n, c]) => [`x/${n}`, c]))));
  clean('an icon', zip(good.concat([['icon.png', png]])));
  refused('wrong checksum', zip([good[0], ['src/song.js', script, { crc: 1 }]]), /checksum/);
  refused('encrypted', zip([good[0], ['src/song.js', script, { flags: 1 }]]), /encrypted/);
  refused('unknown compression', zip([good[0], ['src/song.js', script, { method: 12 }]]), /compression/);
  refused('51 entries', zip(good.concat(Array.from({ length: 49 }, (_, i) => [`f${i}`, '']))), /^zip: over 50/);
  refused('5 MiB unpacked', zip(good.concat([['big', Buffer.alloc(5 * 1024 * 1024)]])), /over 5 MiB/);
  // Under 5 MiB unpacked, over it with the records of long names.
  const long = Array.from({ length: 40 }, (_, i) => [`${i}${'n'.repeat(1000)}`, '']);
  refused('5 MiB zipped', zip(good.concat(long, [['big', Buffer.alloc(5 * 1024 * 1024 - 2000), { method: 0 }]])), /package is over 5 MiB/);
  refused('a path that leaves', zip(good.concat([['../x', '']])), /unsafe entry/);
  refused('a symlink', zip(good.concat([['link', 'x', { mode: 0xa1ff }]])), /unsafe entry/);
  refused('two names in two cases', zip(good.concat([['SRC/Song.js', '']])), /same name/);
  refused('a long local extra field', zip([good[0], ['src/song.js', script, { localExtra: 1025 }]]), /over-long/);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  refused('a zip64 locator', zip(good, { tail: locator }), /zip64/);
  refused('a missing script', zip([good[0]]), /src\/song\.js is missing/);
  dropped('an icon with a wrong checksum', zip(good.concat([['icon.png', png, { crc: 1 }]])), /drops it/);
  dropped('an encrypted icon', zip(good.concat([['icon.png', png, { flags: 1 }]])), /drops it/);
  dropped('an icon that is no PNG', zip(good.concat([['icon.png', 'x']])), /not a PNG/);

  fs.writeFileSync(path.join(temp, 'p.zip'), zip(good));
  assert.strictEqual(cli(CHECK, path.join(temp, 'p.zip')).status, 0);
  fs.writeFileSync(path.join(temp, 'p.zip'), zip([good[0]]));
  assert.strictEqual(cli(CHECK, path.join(temp, 'p.zip')).status, 1);
  assert.strictEqual(cli(CHECK).status, 2);
}

// --- script rules ----------------------------------------------------------------

/** A plugin folder with the given manifest and one script file. */
function plugin(name, manifest, script) {
  const dir = path.join(temp, name);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(dir, 'src', 's.js'), script);
  return dir;
}

{
  const manifest = {
    metadata: { apiVersion: 1, name: 'N', version: 1 },
    script: { 'music.search': 's.js', 'music.stream': 's.js' },
  };
  const findings = (code, more) => check(plugin('rules', more || manifest, code));
  const found = (code, level, why) => assert.ok(findings(code).some((p) => p.level === level && why.test(p.what)), `${code}: ${JSON.stringify(findings(code))}`);
  const clean = (code) => assert.deepStrictEqual(findings(code), [], code);
  const body = (code) => `function execute() {\n${code}\n}`;

  clean('function execute() {}');
  clean('var execute = function () {};');
  clean('var a = `x${1 ? `{` : ""}y`; function execute() {}');
  clean('if (1) /["{]/.test("a"); function execute() {}');
  clean('var i = 0; while (i++ / 2 < 1) {} function execute() {}');
  found('var x = 1;', 'error', /no global function execute/);
  found('var s = "function execute() {}";', 'error', /no global function execute/);
  found('const execute = () => 1;', 'error', /const or let/);
  found('let execute = function () {};', 'error', /const or let/);
  found('const API = "x", execute = function () {};', 'error', /const or let/);
  for (const code of ['(function () { globalThis.execute = function () {}; })();', 'execute = function () {};', 'this["execute"] = function () {};',
    '(function (g) { g.execute = function () {}; })(this);', 'if (1) { function execute() {} }']) {
    found(code, 'warning', /not checked here/);
  }
  found(body('fetch("https://api.example.com/").then(function () {});'), 'warning', /never runs/);
  for (const code of ['async function execute() {}', 'var execute = async () => 1;', 'globalThis.execute = async function () {};']) {
    found(code, 'error', /must not be async/);
  }
  for (const code of ['require("x")', 'setTimeout(f, 1)', 'setInterval(f, 1)', 'new XMLHttpRequest()', 'new WebSocket(u)', 'eval("1")',
    'Function("1")', 'new URL(u)', 'new URLSearchParams()', 'new TextEncoder()', 'new TextDecoder()', 'new Intl.NumberFormat()',
    'Buffer.from("a")', 'process.env', 'structuredClone(a)', 'new Headers()', 'new AbortController()']) {
    found(body(code), 'error', /does not exist/);
  }
  clean(body('if (typeof URL !== "undefined") new URL("x");'));
  found(body('var o = { process: 1 }; process.env;'), 'error', /does not exist/);
  clean(body('var o = { eval() {} }; o.eval(); [f].map(function (setTimeout) { setTimeout(); });'));
  clean(body('load("s" + ".js"); var t = "load(\'gone.js\') setTimeout(x)"; // require(x)'));
  found(body('load("gone.js")'), 'error', /there is no src\/gone\.js/);
  clean(body('localConfig.getItem("a", "b");'));
  found(body('localConfig.getItem("a");'), 'warning', /does not declare/);

  clean(body('var u = "https://other.example.org/";'));
  for (const url of ['https://other.example.org/', 'https://api.example.com:8443/', 'https://api.example.com:443/',
    'https://[::1]/', 'https://127.0.0.1/', 'http://10.0.0.1:80/', 'http://localhost/']) {
    clean(body('fetch("' + url + '")'));
  }
  found(body('fetch("http://api.example.com/")'), 'warning', /local address/);
  found(body('fetch("http://8.8.8.8/")'), 'error', /local address/);
  found(body('fetch("ftp://localhost/")'), 'error', /invalid URL/);
  found(body('fetch("https://a:b@api.example.com/")'), 'error', /user or password/);
  clean(body('fetch("https://api.example.com/", { headers: { Referer: "https://a.example.org/", "origin": "https://b.example.org" } });'));

  const config = Object.assign({}, manifest, { config: { unused: { title: 'U', mode: 'toggle' } } });
  assert.match(findings('function execute() {}', config)[0].what, /no script reads it/);
  const linked = (regexp, scripts) => ({ metadata: Object.assign({ regexp }, manifest.metadata), script: scripts });
  assert.match(findings('function execute() {}', linked('^x', manifest.script))[0].what, /without a "music.link"/);
  assert.match(findings('function execute() {}', linked(null, Object.assign({ 'music.link': 's.js' }, manifest.script)))[0].what, /never called/);
}

// --- what the runner refuses -----------------------------------------------------

{
  const manifest = {
    metadata: { apiVersion: 1, name: 'N', version: 1 },
    script: { 'music.search': 's.js', 'music.stream': 's.js', 'music.suggest': 's.js' },
    config: { server: { title: 'S', mode: 'list', format: 'url' } },
  };
  const dir = plugin('runner', manifest, `function execute(u) {
    try { fetch(u); } catch (e) { return Response.error(e.name); }
    return Response.success([]);
  }`);
  // The app's verdict on each URL, with these hosts and saved "url" settings.
  const { checkUrl } = require('../../harness/app_rules');
  assert.strictEqual(checkUrl('http://nas.lan/', () => ['8.8.8.8', '10.1.2.3']), '10.1.2.3');
  assert.throws(() => checkUrl('http://localhost/', () => ['8.8.8.8']), { name: 'BlockedHostError' });
  // "unresolvable" is not the app's URL judgement: it lets these through, but
  // Dart keeps the name percent-encoded, so no request can reach a server.
  const differ = [...results.urls, ...results.unresolvable.map((url) => ({ url, accept: false }))].filter((c) => {
    if (c.accept) assert.doesNotThrow(() => checkUrl(c.url), c.url);
    else assert.throws(() => checkUrl(c.url), { name: 'BlockedHostError' }, c.url);
    const out = run(dir, 'music.stream', c.url, { config: { server: results.userUrls }, fake: reply('') });
    return (out.requests.length === 1 && !out.requests[0].blocked) !== c.accept;
  });
  assert.deepStrictEqual(differ.map((c) => c.url), [], 'run.js disagrees with the app on a URL');

  const script = (code, options) => {
    const at = plugin('runner', manifest, `function execute(input) {\n${code}\n}`);
    return run(at, 'music.suggest', {}, Object.assign({ fake: reply('') }, options));
  };
  const URL_ = '"https://api.example.com/"';
  const failsWith = (code, why, options) => assert.match(script(code, options).refused.join('\n'), why, code);
  const fine = (code, options) => {
    const out = script(code, options);
    assert.strictEqual(out.outcome, 'success', `${code}: ${out.refused.join()}`);
    return out;
  };

  const sent = fine(`fetch(${URL_}, { headers: { Host: "x", "Proxy-A": "y", "X-A": "z" }, queries: { q: "a b*" } }); return Response.success(["a"]);`).requests[0];
  assert.deepStrictEqual(sent.headers, { 'X-A': 'z' });
  assert.strictEqual(sent.url, 'https://api.example.com/?q=a%20b%2A');
  assert.strictEqual(fine('fetch("https://foo.123/x", { queries: { q: "a b" } }); return Response.success(["a"]);').requests[0].url, 'https://foo.123/x?q=a%20b');
  failsWith('fetch("https://api.example.com:65536/x"); return Response.success([]);', /BlockedHostError/);
  failsWith(`fetch(${URL_}, { headers: { "X A": "z" } }); return Response.success([]);`, /InvalidRequestError/);
  failsWith(`fetch(${URL_}, { body: "x" }); return Response.success([]);`, /InvalidRequestError/);
  failsWith(`fetch(${URL_}, { method: "PUT" }); return Response.success([]);`, /GET or POST/);
  failsWith(`fetch(${URL_}, { body: 5 }); return Response.success([]);`, /body must be/);
  failsWith(`fetch(${URL_}, { headers: "abc" }); return Response.success([]);`, /must be objects/);
  failsWith(`fetch(${URL_}, { method: "POST", body: new Array(1048578).join("a") }); return Response.success([]);`, /InvalidRequestError/);
  for (const name of ['headers', 'queries']) {
    const many = (n, v) => `var o = {}; for (var i = 0; i < ${n}; i++) o["k" + i] = ${v}; fetch(${URL_}, { ${name}: o }); return Response.success([]);`;
    failsWith(many(257, '"1"'), /InvalidRequestError/);
    failsWith(many(257, 'null'), /InvalidRequestError/);
    failsWith(many(5, 'new Array(65537).join("a")'), /InvalidRequestError/);
  }
  failsWith(`fetch(${URL_}); return Response.success([]);`, /InvalidResponseError/, { fake: reply('a'.repeat(4 * 1024 * 1024 + 1)) });
  failsWith('return Response.success([new Array(2097160).join("a")]);', /over 2 MiB/);
  failsWith('var v = new Array(66000).join("a"); localStorage.setItem("k", v); return Response.success([]);', /QuotaExceededError/);
  // A translate plugin may ask for a short wall time; the others are fixed.
  assert.deepStrictEqual([['streaming', 'music.suggest'], ['streaming', 'music.search'], ['lyrics', 'lyrics.search'], ['metadata', 'info.search'], ['ai-chat', 'chat.reply']]
    .map(([kind, key]) => wallTime({ kind, root: {} }, key)), [5900, 20900, 30900, 30000, 300000]);
  const quick = plugin('quick', {
    metadata: { apiVersion: 1, name: 'N', version: 1 },
    script: { 'translate.lines': 's.js' },
    translate: { languages: ['vi'], timeoutSec: 1 },
  }, 'function execute() { for (;;) {} }');
  assert.match(run(quick, 'translate.lines', {}).refused.join(), /timeout: over 1900 ms/);

  // A failed request behind an empty answer is what the app reports.
  const swallow = `try { fetch(${URL_}); } catch (e) {} return Response.success([]);`;
  failsWith(swallow, /reports the failed request/, { fake: DOWN });
  failsWith(`fetch(${URL_}); return Response.success([]);`, /reports the failed request \(HTTP 503\)/, { fake: reply('', 503) });
  fine(`try { fetch(${URL_}); } catch (e) {} return Response.success(["a"]);`, { fake: DOWN });

  assert.deepStrictEqual(fine('return Response.success([[typeof Intl, typeof WebAssembly, btoa("a"), atob("YQ==")].join(" ")]);').data,
    ['undefined undefined YQ== a']);

  const out = script('return Response.success([]);', { config: { other: 1 } });
  assert.match(out.notes.join(), /not a setting/);
  assert.match(run(path.join(temp, 'gone'), 'music.search', {}).refused.join(), /no such folder/);
  assert.match(run(template('lyrics'), 'nothing', {}).refused.join(), /no script "nothing"/);
  assert.match(run(template('translate'), 'translate.lines', {}).refused.join(), /required settings are empty: apiKey/);
  const custom = run(template('ai-translate'), 'translate.lines', { lines: [], to: 'vi' }, { config: { apiKeys: ['k'] }, fake: DOWN });
  assert.deepStrictEqual(custom.notes, []);
  const typed = plugin('typed', {
    metadata: manifest.metadata,
    script: manifest.script,
    config: { model: { title: 'M', mode: 'select', custom: true, required: true, options: [{ value: 'a', title: 'A' }] } },
  }, 'function execute() { return Response.success([localConfig.getItem("model")]); }');
  assert.deepStrictEqual(run(typed, 'music.suggest', {}, { config: { model: 'my-own' } }).data, ['my-own']);

  // Unlike the other kinds, "no such song" stands even after a 503.
  const unsure = plugin('unsure', { metadata: { apiVersion: 1, name: 'N', version: 1 }, script: { 'info.search': 's.js' } },
    'function execute() { fetch("https://api.example.com/"); return Response.success([]); }');
  assert.strictEqual(run(unsure, 'info.search', { title: 'T', artist: '' }, { fake: reply('', 503) }).outcome, 'success');

  // The command line: 0 accepted, 1 refused, 2 wrong usage, 3 cannot tell.
  const code = (body, ...args) => cli(RUN, plugin('cli', manifest, `function execute() { ${body} }`), 'music.suggest', ...args);
  const done = code('return Response.success([]);');
  assert.strictEqual(done.status, 0, done.stderr);
  assert.match(done.stderr, /only plugins you trust/);
  assert.match(done.stdout, /not checked here:/);
  assert.strictEqual(code('return Response.error("x");').status, 1);
  assert.strictEqual(code('return Response.error("x");', '{}', '--expect', 'server').status, 0);
  assert.strictEqual(code('return Response.error("x", { kind: "restrict" });', '{}', '--expect', 'server').status, 1);
  assert.strictEqual(code('return Response.success([]);', '{}', '--expect', 'auth').status, 1);
  assert.strictEqual(code('return Response.success(["a", "a"]);').status, 1);
  const no = code('return Response.success({});');
  assert.strictEqual(no.status, 1);
  assert.match(no.stdout, /^returned:/m);
  assert.doesNotMatch(no.stdout, /result: success/);
  assert.strictEqual(code('Html.parse(""); return Response.success([]);').status, 3);
  assert.strictEqual(cli(RUN).status, 2);
  assert.strictEqual(code('', 'not json').status, 2);
  const fakes = path.join(temp, 'fakes.json');
  fs.writeFileSync(fakes, '[{ "status": 200 }]');
  assert.strictEqual(code('return Response.success([]);', '{}', '--fake', fakes).status, 2);
  assert.strictEqual(cli(CHECK, '--help').status, 0);
  const help = cli(RUN, '--help');
  assert.strictEqual(help.status, 0);
  assert.match(help.stdout, /not checked here:/);
}

// DNS answers are pinned. Only HTTP filters the result, including mixed answers.
for (const [protocol, answers, expected] of [
  ['http', ['8.8.8.8', '198.18.0.1', '64:ff9b::808:808', '2001:db8::1'], []],
  ['http', ['8.8.8.8', '10.1.2.3', 'fd00::1', 'fec0::1', '64:ff9b::a00:1', '2001:db8::1'], ['10.1.2.3', 'fd00::1', 'fec0::1', '64:ff9b::a00:1']],
  ['https', ['8.8.8.8', '127.0.0.1', '::1'], ['8.8.8.8', '127.0.0.1', '::1']],
]) {
  const fake = `
    const addresses = ${JSON.stringify(answers)}.map(address => ({ address, family: require('net').isIP(address) }));
    require('dns').promises.lookup = async () => addresses;
    require('${protocol}').request = (url, options) => {
      options.lookup('nas.lan', { all: true }, (e, rows) => {
        process.stdout.write(JSON.stringify(rows.map(r => r.address)));
        process.exit(0);
      });
    };`;
  const child = spawnSync(process.execPath, ['-e', fake + CHILD], {
    input: JSON.stringify({ url: protocol + '://nas.lan:8080/', host: 'nas.lan', method: 'GET', headers: {}, timeout: 100 }),
    encoding: 'utf8',
  });
  assert.strictEqual(child.status, 0, child.stderr);
  assert.deepStrictEqual(JSON.parse(child.stdout), expected.length ? expected : { error: 'BlockedHostError' });
}

// A real request names itself like the app, unpacks gzip and goes to the address that was checked.
for (const [own, agent] of [[{}, /^Hilody /], [{ 'User-Agent': 'Mine/1' }, /^Mine/]]) {
  const fake = `
    require('dns').promises.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
    require('https').request = (url, options) => {
      const req = new (require('events'))();
      const sent = {};
      req.setHeader = (name, value) => { sent[name.toLowerCase()] = value; };
      req.hasHeader = (name) => name in sent;
      for (const name in options.headers) req.setHeader(name, options.headers[name]);
      req.end = () => options.lookup('api.example.com', {}, (e, address) => setImmediate(() => {
        const res = require('stream').Readable.from([require('zlib').gzipSync(JSON.stringify({ sent, address }))]);
        req.emit('response', Object.assign(res, { statusCode: 200, headers: { 'content-encoding': 'gzip' } }));
      }));
      return req;
    };`;
  const child = spawnSync(process.execPath, ['-e', fake + CHILD], {
    input: JSON.stringify({ url: 'https://api.example.com/', host: 'api.example.com', method: 'GET', headers: own, body: null, timeout: 5000 }),
    encoding: 'utf8',
  });
  const seen = JSON.parse(Buffer.from(JSON.parse(child.stdout).body, 'base64'));
  assert.match(seen.sent['user-agent'], agent);
  assert.strictEqual(seen.address, '93.184.216.34');
}

console.log(`ok templates (${verdicts.cases.length} manifest and ${results.cases.length} result verdicts, app ${appCommit})`);
