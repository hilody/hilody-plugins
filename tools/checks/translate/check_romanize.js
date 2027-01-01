// Offline tests of romanize.js, run against every AI translate plugin:
// `node tools/checks/translate/check_romanize.js`. The sample lines are
// "Sakura Sakura" (public domain) or written for this check.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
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
    assert.strictEqual(manifest.script['romanize.lines'], 'romanize.js');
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

  t('the model may change quotes, width, composition or compatibility forms', () => {
    const pairs = [
      ['Don’t 夜', "Don't 夜"], ['“夜”', '"夜"'], ['‘夜’', "'夜'"],
      ['花・里', '花･里'], ['「花」', '｢花｣'], ['花。', '花｡'], ['夜、', '夜､'],
      ['光がさす', '光がさす'.normalize('NFD')], ['花\t里', '花 里'], ['\ufa19の夜', '\u795eの夜'],
    ];
    for (const [a, b] of pairs) {
      for (const [line, l] of [[a, b], [b, a]]) {
        const marked = l.replace(/\p{Script=Han}/gu, '[$&|x]');
        const { result, calls } = run(slug, ja([line]), { replies: [model({ [line]: marked })] });
        assert.strictEqual(calls.length, 1, line);
        assert.strictEqual(result.ok[0].segments.map((s) => s.text).join(''), line);
      }
    }
    // Cuts count characters with their marks, on both sides.
    const nfd = run(slug, ja(['が花'.normalize('NFD')]), { replies: [model({ ['が花'.normalize('NFD')]: 'が[花|はな]' })] });
    assert.deepStrictEqual(nfd.result.ok[0].segments, [{ text: 'が'.normalize('NFD') }, { text: '花', ruby: 'はな' }]);
    // The model may keep the decomposed form too.
    const kept = run(slug, ja(['が花'.normalize('NFD')]), {
      replies: [model({ ['が花'.normalize('NFD')]: 'が'.normalize('NFD') + '[花|はな]' })] });
    assert.deepStrictEqual(kept.result.ok, nfd.result.ok);
    const other = run(slug, ja(['花']), { replies: [model({ '花': '[里|さと]' }), model({ '花': '里' })] });
    assert.deepStrictEqual(other.result.ok, [{ text: '' }]);
  });

  t('a mark torn from its character gives no segments', () => {
    const { result } = run(slug, ja(['花\ufe00']), { replies: [model({ '花\ufe00': '[花|はな]\ufe00' })] });
    assert.deepStrictEqual(result.ok, [{ text: 'r0' }]);
  });

  t('without segments, NFD Hangul and curly quotes are the same line', () => {
    const line = 'I’m 빛나는 별';
    for (const [a, b] of [[line, line.normalize('NFD').replace('’', "'")], [line.normalize('NFD'), line]]) {
      const { result, calls } = run(slug, { lines: [a], from: 'ko' }, { replies: [model({ [a]: b })] });
      assert.strictEqual(calls.length, 1);
      assert.deepStrictEqual(result.ok, [{ text: 'r0' }]);
    }
  });

  if (slug === 'grok-translate') {
    for (const [message, expected] of [
      ['invalid model', [8192]],
      ['max_tokens exceeds the maximum', [8192, 4096]],
    ]) {
      t('Grok 400 ' + message, () => {
        const { calls, result } = run(slug, ja(SAKURA), {
          config: { maxOutputTokens: 4096 },
          replies: [makeResponse(400, { error: { message } }), model()],
        });
        assert.deepStrictEqual(calls.map(c => c.maxTokens), expected);
        assert.strictEqual(expected.length === 1 ? result.kind : result.ok[0].text,
          expected.length === 1 ? 'invalidResponse' : 'r0');
      });
    }
  }

  const limitNames = slug === 'chatgpt-translate' ? ['max_completion_tokens'] :
    slug === 'gemini-translate' ? ['maxOutputTokens', 'max_output_tokens'] : ['max_tokens'];
  for (const name of limitNames) {
    t('400 rejects ' + name, () => {
      const refused = makeResponse(400, { error: { message: name + ' is too high' } });
      const { calls } = run(slug, ja(SAKURA), {
        config: { maxOutputTokens: 4096 }, replies: [refused, model()],
      });
      assert.deepStrictEqual(calls.map(c => c.maxTokens),
        slug === 'openai-compatible-translate' ? [4096] : [8192, 4096]);
    });
  }

  for (const message of ['context length exceeded with max_tokens', 'prompt too long: too many tokens',
    'unsupported parameter max_tokens', 'input token limit exceeded']) {
    t('400 does not lower output for ' + message, () => {
      const { calls, result } = run(slug, ja(SAKURA), {
        config: { maxOutputTokens: 4096 }, replies: [makeResponse(400, { error: { message } }), model()],
      });
      assert.strictEqual(calls.length, 1);
      assert.strictEqual(result.kind, 'invalidResponse');
    });
  }

  if (slug === 'qwen-translate') {
    t('400 without JSON is not retryable', () => {
      const { calls, result } = run(slug, ja(SAKURA), {
        config: { maxOutputTokens: 4096 }, replies: [makeResponse(400, 'bad request')],
      });
      assert.strictEqual(calls.length, 1);
      assert.strictEqual(result.kind, 'invalidResponse');
    });
  }

  t('a refused raised token limit is sent again once with the user limit', () => {
    const refused = makeResponse(400, { error: { message: 'max_tokens is too large' } });
    const config = { maxOutputTokens: 4096 };
    const custom = slug === 'openai-compatible-translate';
    const { result, calls } = run(slug, ja(SAKURA), { config, replies: [refused, model()] });
    assert.deepStrictEqual(calls.map((c) => c.maxTokens), custom ? [4096] : [8192, 4096]);
    assert.strictEqual(custom ? result.kind : result.ok[0].text, custom ? 'invalidResponse' : 'r0');
    for (const options of [
      { config: { maxOutputTokens: 8192 }, replies: [refused] },
      { config, replies: [refused], clock: [0, 30001] },
      { config, replies: [makeResponse(500, {})] },
    ]) {
      assert.strictEqual(run(slug, ja(SAKURA), options).calls.length, 1);
    }
    if (!custom) assert.strictEqual(run(slug, ja(SAKURA), { config, replies: [refused, refused] }).result.kind, 'invalidResponse');
  });

  t('never more than ten sends', () => {
    const keys = Array.from({ length: 11 }, (_, i) => 'k' + i).join(',');
    const { result, calls } = run(slug, ja(SAKURA), {
      config: { apiKeys: keys }, replies: Array(10).fill(makeResponse(401, {})) });
    assert.strictEqual(calls.length, 10);
    assert.strictEqual(result.kind, 'auth');
  });

  t('nothing to read: no call', () => {
    const { result, calls } = run(slug, ja(['', '♪']), { replies: [] });
    assert.strictEqual(calls.length, 0);
    assert.deepStrictEqual(result.ok, [{ text: '' }, { text: '' }]);
  });

  t('with the real load(), execute is the romanize one', () => {
    const api = APIS[slug] || openAi;
    const context = vm.createContext({
      Response: { success: (data) => ({ data }), error: (error) => ({ error }) },
      localConfig: { getItem: (key) => (key === 'apiKeys' ? 'k1' : null) },
      fetch: (url, options) => api.reply(JSON.stringify({ lines: model()(JSON.parse(api.read(JSON.parse(options.body)).user)) })),
      console,
    });
    const loaded = new Set();
    context.load = (name) => {
      if (loaded.has(name)) return;
      loaded.add(name);
      vm.runInContext(fs.readFileSync(path.join(ROOT, slug, 'src', name), 'utf8'), context);
    };
    context.load('romanize.js');
    const result = context.execute(ja(['花']));
    assert.strictEqual(JSON.stringify(result), '{"data":[{"text":"r0"}]}');
  });

  t('counter and iteration marks take ruby', () => {
    const lines = ['一ヶ月', '時々', '𠮟る', '一ヵ所', '〆切', '1人'];
    const { result } = run(slug, ja(lines), {
      replies: [model({ '一ヶ月': '[一ヶ月|いっかげつ]', '時々': '[時々|ときどき]', '𠮟る': '[𠮟|しか]る',
        '一ヵ所': '[一ヵ所|いっかしょ]', '〆切': '[〆切|しめきり]', '1人': '[1人|ひとり]' })],
    });
    assert.deepStrictEqual(result.ok.slice(3).map((x) => x.segments), [
      [{ text: '一ヵ所', ruby: 'いっかしょ' }], [{ text: '〆切', ruby: 'しめきり' }], [{ text: '1人', ruby: 'ひとり' }]]);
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
    // The chunk counts, not the lines sent.
    assert.strictEqual(run(slug, ja(['花', '夜', '里', '♪']), { replies: [none, none] }).result.kind, 'invalidResponse');
    const two = model({ '夜': null, '里': null });
    assert.strictEqual(run(slug, ja(['花', '夜', '里', '♪']), { replies: [two, two] }).result.ok.length, 4);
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
    assert.match(calls[0].system, /Hepburn/);
    assert.deepStrictEqual(calls[0].sent.song, { lyrics });
    assert.strictEqual(run(slug, ja(SAKURA, { song: { lyrics: SAKURA.join('\n') } })).calls[0].sent.song, undefined);
    assert.strictEqual(run(slug, ja(SAKURA, { song: { lyrics } }), { config: { useSongContext: 'false' } }).calls[0].sent.song, undefined);
  });
}

slug = 'gemini-translate';
t('a user limit above the floor is kept', () => {
  assert.strictEqual(run(slug, ja(['花']), { config: { maxOutputTokens: 16384 } }).calls[0].maxTokens, 16384);
});
t('gemma is not told that "l" is a language', () => {
  const { calls } = run(slug, ja(['花']), { config: { model: 'gemma-4-31b-it' } });
  assert.ok(!calls[0].system.includes('"l": language'));
  assert.match(calls[0].system, /Answer with only JSON/);
});

console.log('ok ' + n + ' tests');
