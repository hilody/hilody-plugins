// Offline tests of romanize.js, run against every AI translate plugin:
// `node tools/checks/translate/check_romanize.js`. The sample lines are
// "Sakura Sakura" (public domain) or written for this check.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPlugin, makeResponse } = require('../../harness/translate_harness');

const ROOT = path.join(__dirname, '..', '..', '..', 'src', 'ai-translate');
const SLUGS = fs.readdirSync(ROOT).sort();

const openAi = {
  read: (body) => ({ system: body.messages[0].content, user: body.messages[1].content,
    maxTokens: body.max_tokens || body.max_completion_tokens }),
  reply: (text) => makeResponse(200, { choices: [{ message: { content: text }, finish_reason: 'stop' }] }),
};
const APIS = {
  'gemini-translate': {
    read: (body) => ({ system: body.systemInstruction.parts[0].text, user: body.contents[0].parts[0].text,
      maxTokens: body.generationConfig.maxOutputTokens }),
    reply: (text) => makeResponse(200, { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }),
  },
  'claude-translate': {
    read: (body) => ({ system: [].concat(body.system).map((b) => b.text || b).join(''), user: body.messages[0].content,
      maxTokens: body.max_tokens }),
    reply: (text) => makeResponse(200, { content: [{ type: 'text', text }], stop_reason: 'end_turn' }),
  },
};

/** The answer giving [marked[line]] as "l" and "r<i>" as "t"; `null` drops the line. */
const model = (marked = {}) => (sent) => sent.lines
  .filter(({ t }) => marked[t] !== null)
  .map(({ i, t }) => ({ i, t: 'r' + i, l: marked[t] === undefined ? t : marked[t] }));

function run(slug, input, { replies = [model()], config = {}, clock } = {}) {
  const api = APIS[slug] || openAi;
  const calls = [];
  const queue = replies.slice();
  const fetch = (url, options) => {
    const call = api.read(JSON.parse(options.body));
    call.sent = JSON.parse(call.user);
    calls.push(call);
    const next = queue.shift();
    if (!next) throw new Error('unexpected fetch #' + calls.length);
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? api.reply(JSON.stringify({ lines: next(call.sent) })) : next;
  };
  const logs = [];
  const plugin = loadPlugin(path.join(ROOT, slug), { fetch, logs, script: 'romanize', config: { apiKeys: 'k1', ...config } });
  const realNow = Date.now;
  if (clock) Date.now = () => clock.shift();
  try {
    const result = plugin.execute(input);
    assert.deepStrictEqual(logs, [], 'no logging of lyrics');
    return { result, calls };
  } finally {
    Date.now = realNow;
  }
}

const ja = (lines, extra) => ({ lines, from: 'ja', ruby: true, ...extra });
const SAKURA = ['野山も里も', 'さくら さくら', '見渡す限り', '花ざかり'];
const MARKS = {
  '野山も里も': '[野山|のやま]も[里|さと]も',
  '見渡す限り': '[見渡|みわた]す[限|かぎ]り',
  '花ざかり': '[花|はな]ざかり',
};

let n = 0;
let slug;
const t = (name, f) => { try { f(); n++; } catch (e) { console.error('FAIL', slug, name); throw e; } };

const first = fs.readFileSync(path.join(ROOT, SLUGS[0], 'src', 'romanize.js'));
assert.strictEqual(SLUGS.length, 10);

for (slug of SLUGS) {
  t('same script and manifest block', () => {
    assert.ok(first.equals(fs.readFileSync(path.join(ROOT, slug, 'src', 'romanize.js'))));
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, slug, 'plugin.json'), 'utf8'));
    assert.strictEqual(manifest.script.romanize, 'romanize.js');
    assert.deepStrictEqual(manifest.romanize,
      { languages: ['ja', 'zh', 'ko'], ruby: true, maxLines: 30, maxChars: 1500, timeoutSec: 90 });
  });

  t('one item per line in order, segments rebuild the line', () => {
    const lines = [...SAKURA, '', '♪'];
    const { result, calls } = run(slug, ja(lines), {
      replies: [(sent) => model(MARKS)(sent).reverse()],
    });
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(calls[0].sent.lines.map((x) => x.i), [0, 1, 2, 3]);
    assert.deepStrictEqual(result.ok.map((x) => x.text), ['r0', 'r1', 'r2', 'r3', '', '']);
    assert.deepStrictEqual(result.ok[0].segments, [
      { text: '野山', ruby: 'のやま' }, { text: 'も' }, { text: '里', ruby: 'さと' }, { text: 'も' }]);
    assert.strictEqual(result.ok[1].segments, undefined);
    for (const i of [0, 2, 3]) assert.strictEqual(result.ok[i].segments.map((s) => s.text).join(''), lines[i]);
  });

  t('spaces and punctuation folded, segments cut from the original', () => {
    const lines = ['花\u3000さく！', '里〜 さと？'];
    const { result, calls } = run(slug, ja(lines), {
      replies: [model({ [lines[0]]: '[花|はな] さく!', [lines[1]]: '[里|さと]～\u3000さと?' })],
    });
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(result.ok[0].segments, [{ text: '花', ruby: 'はな' }, { text: '\u3000さく！' }]);
    assert.deepStrictEqual(result.ok[1].segments, [{ text: '里', ruby: 'さと' }, { text: '〜 さと？' }]);
  });

  t('counter and iteration marks take ruby', () => {
    const lines = ['一ヶ月', '時々', '𠮟る'];
    const { result } = run(slug, ja(lines), {
      replies: [model({ '一ヶ月': '[一ヶ月|いっかげつ]', '時々': '[時々|ときどき]', '𠮟る': '[𠮟|しか]る' })],
    });
    assert.deepStrictEqual(result.ok[0].segments, [{ text: '一ヶ月', ruby: 'いっかげつ' }]);
    assert.deepStrictEqual(result.ok[1].segments, [{ text: '時々', ruby: 'ときどき' }]);
    assert.deepStrictEqual(result.ok[2].segments, [{ text: '𠮟', ruby: 'しか' }, { text: 'る' }]);
  });

  t('incomplete or misplaced marks keep the text without ruby, no retry', () => {
    const lines = ['花と里', '花ざかり', '光る', '里', '7番'];
    const { result, calls } = run(slug, ja(lines), {
      replies: [model({ '花と里': '[花|はな]と里', '花ざかり': '花ざかり', '光る': '[光る|ひかる]', '里': '[里|]', '7番': '[7|なな][番|ばん]' })],
    });
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(result.ok, lines.map((_, i) => ({ text: 'r' + i })));
  });

  t('"l" of another line: asked again alone, then empty', () => {
    const { result, calls } = run(slug, ja(SAKURA), {
      replies: [model({ '花ざかり': '[花|はな]' }), model({ '花ざかり': '[野|の]ざかり' })],
    });
    assert.strictEqual(calls.length, 2);
    assert.deepStrictEqual(calls[1].sent.lines, [{ i: 3, t: '花ざかり' }]);
    assert.deepStrictEqual(result.ok[3], { text: '' });
    assert.strictEqual(result.ok[1].text, 'r1');
  });

  t('a dropped line is filled by the retry', () => {
    const { result } = run(slug, ja(SAKURA), { replies: [model({ '花ざかり': null }), model(MARKS)] });
    assert.strictEqual(result.ok[3].text, 'r3');
  });

  t('retry off, slow first answer, failing retry: the lines read are kept', () => {
    const dropped = model({ '花ざかり': null });
    for (const options of [
      { replies: [dropped], config: { retryUntranslated: 'false' } },
      { replies: [dropped], clock: [0, 30001] },
      { replies: [dropped, makeResponse(500, {})] },
      { replies: [dropped, new Error('offline')] },
    ]) {
      const { result, calls } = run(slug, ja(SAKURA), options);
      assert.strictEqual(calls.length, options.replies.length);
      assert.deepStrictEqual(result.ok.map((x) => x.text), ['r0', 'r1', 'r2', '']);
    }
    assert.strictEqual(run(slug, ja(SAKURA), { replies: [dropped, model()], clock: [0, 30000] }).calls.length, 2);
  });

  t('more than half unusable fails, from four lines up', () => {
    const half = model({ '見渡す限り': null, '花ざかり': null });
    assert.strictEqual(run(slug, ja(SAKURA), { replies: [half, half] }).result.ok.length, 4);
    const most = model({ '野山も里も': null, '見渡す限り': null, '花ざかり': null });
    assert.strictEqual(run(slug, ja(SAKURA), { replies: [most, most] }).result.kind, 'invalidResponse');
    const none = () => [];
    assert.deepStrictEqual(run(slug, ja(SAKURA.slice(0, 3)), { replies: [none, none] }).result.ok,
      [{ text: '' }, { text: '' }, { text: '' }]);
  });

  t('429 and 401 keep their kind', () => {
    const limited = run(slug, ja(SAKURA), {
      replies: [makeResponse(429, { error: { message: 'slow down' } }, { 'retry-after': '30' })] }).result;
    assert.strictEqual(limited.kind, 'rateLimited');
    // Qwen's client always says 2 s; romanize passes on what the client reports.
    assert.strictEqual(limited.retryAfterSec, slug === 'qwen-translate' ? 2 : 30);
    assert.strictEqual(run(slug, ja(SAKURA), { replies: [makeResponse(401, {})] }).result.kind, 'auth');
  });

  t('no key, bad input', () => {
    const noKey = run(slug, ja(SAKURA), { config: { apiKeys: '' }, replies: [] });
    assert.strictEqual(noKey.result.kind, 'auth');
    assert.match(noKey.result.error, /Add an API key/);
    for (const input of [{}, ja([1]), ja(SAKURA, { from: 'yue' }), ja(SAKURA, { from: 'toString' })]) {
      const { result, calls } = run(slug, input, { replies: [] });
      assert.ok(result.error);
      assert.strictEqual(calls.length, 0);
    }
  });

  t('korean and ruby off: no marks asked, no segments', () => {
    const ko = run(slug, { lines: ['빛나는 별'], from: 'ko', ruby: true });
    assert.deepStrictEqual(ko.result.ok, [{ text: 'r0' }]);
    assert.match(ko.calls[0].system, /Revised Romanization/);
    const plain = run(slug, ja(['花'], { ruby: false }), { replies: [model({ '花': '[花|はな]' })] });
    assert.deepStrictEqual(plain.result.ok, [{ text: 'r0' }]);
    for (const call of [ko.calls[0], plain.calls[0]]) assert.ok(!call.system.includes('[original|reading]'));
    const zh = run(slug, { lines: ['夜空'], from: 'zh', ruby: true }, { replies: [model({ '夜空': '[夜|yè][空|kōng]' })] });
    assert.deepStrictEqual(zh.result.ok[0].segments, [{ text: '夜', ruby: 'yè' }, { text: '空', ruby: 'kōng' }]);
    assert.match(zh.calls[0].system, /Pinyin/);
    assert.ok(!zh.calls[0].system.includes('Hepburn'));
  });

  t('a line with brackets takes only "t"', () => {
    const { result, calls } = run(slug, ja(['[花] | 里']), { replies: [model({ '[花] | 里': 'x' })] });
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(result.ok, [{ text: 'r0' }]);
  });

  t('token floor, translation settings left out, lyrics only beyond the chunk', () => {
    const config = { maxOutputTokens: 256, style: 'poetic', customInstruction: 'ZZCUSTOM', systemPrompt: 'ZZPROMPT' };
    const lyrics = SAKURA.join('\n') + '\n朝日ににおう';
    const { calls } = run(slug, ja(SAKURA, { song: { lyrics } }), { config });
    assert.strictEqual(calls[0].maxTokens, slug === 'openai-compatible-translate' ? 256 : 8192);
    assert.ok(!/ZZ|STYLE:/.test(calls[0].system + calls[0].user));
    assert.match(calls[0].system, /Mark every kanji/);
    assert.deepStrictEqual(calls[0].sent.song, { lyrics });
    assert.strictEqual(run(slug, ja(SAKURA, { song: { lyrics: SAKURA.join('\n') } })).calls[0].sent.song, undefined);
    assert.strictEqual(run(slug, ja(SAKURA, { song: { lyrics } }), { config: { useSongContext: 'false' } }).calls[0].sent.song, undefined);
  });
}

slug = 'gemini-translate';
t('gemma is not told that "l" is a language', () => {
  const { calls } = run(slug, ja(['花']), { config: { model: 'gemma-4-31b-it' } });
  assert.ok(!calls[0].system.includes('"l": language'));
  assert.match(calls[0].system, /Answer with only JSON/);
});

console.log('ok ' + n + ' tests');
