// Unit & live smoke tests for src/lyrics/lyricalnonsense:
//   node tools/checks/lyrics/check_lyricalnonsense_lyrics.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const cp = require('child_process');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'lyricalnonsense');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const lyricsCode = fs.readFileSync(path.join(pluginDir, 'src', 'lyrics.js'), 'utf8');
const iconPath = path.join(pluginDir, 'icon.png');

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const SKIP_TEXT_TAGS = new Set(['script', 'style', 'template', 'noscript']);
const BLOCK_TAGS = new Set([
  'p', 'div', 'pre', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'tr', 'table', 'section', 'article', 'blockquote', 'header', 'footer',
]);

function decodeEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#0*39;/g, "'")
    .replace(/&nbsp;/g, '\u00A0')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

// Faithful minimal Html.parse shim matching docs/plugin-host-api.md for Node tests.
function createHtmlHost(maxDocs = 8) {
  let docCount = 0;

  function parseHtmlToTree(html) {
    const root = { type: 'element', tag: 'html', attrs: {}, children: [] };
    const stack = [root];
    const len = html.length;
    let i = 0;

    while (i < len) {
      const parent = stack[stack.length - 1];
      if (parent.type === 'element' && (parent.tag === 'script' || parent.tag === 'style')) {
        const closeRe = new RegExp('</' + parent.tag + '\\s*>', 'i');
        const m = closeRe.exec(html.slice(i));
        if (!m) break;
        i += m.index + m[0].length;
        stack.pop();
        continue;
      }

      const lt = html.indexOf('<', i);
      if (lt === -1) {
        const text = html.slice(i);
        if (text) parent.children.push({ type: 'text', data: decodeEntities(text) });
        break;
      }
      if (lt > i) {
        parent.children.push({ type: 'text', data: decodeEntities(html.slice(i, lt)) });
      }

      if (html.startsWith('<!--', lt)) {
        const end = html.indexOf('-->', lt + 4);
        i = end === -1 ? len : end + 3;
        continue;
      }
      if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
        const gt = html.indexOf('>', lt + 2);
        i = gt === -1 ? len : gt + 1;
        continue;
      }

      // Closing tag
      if (html[lt + 1] === '/') {
        const gt = html.indexOf('>', lt + 2);
        if (gt === -1) break;
        const closeTag = html.slice(lt + 2, gt).trim().toLowerCase();
        if (!VOID_TAGS.has(closeTag)) {
          for (let s = stack.length - 1; s >= 1; s--) {
            if (stack[s].tag === closeTag) {
              stack.length = s;
              break;
            }
          }
        }
        i = gt + 1;
        continue;
      }

      // Opening tag
      let j = lt + 1;
      while (j < len && /[A-Za-z0-9:-]/.test(html[j])) j++;
      const tag = html.slice(lt + 1, j).toLowerCase();
      if (!tag) {
        parent.children.push({ type: 'text', data: '<' });
        i = lt + 1;
        continue;
      }

      const attrs = {};
      let selfClosing = false;
      while (j < len) {
        while (j < len && /\s/.test(html[j])) j++;
        if (j >= len) break;
        if (html[j] === '>') {
          j++;
          break;
        }
        if (html[j] === '/' && html[j + 1] === '>') {
          selfClosing = true;
          j += 2;
          break;
        }
        let nameStart = j;
        while (j < len && !/[\s=\/>]/.test(html[j])) j++;
        const attrName = html.slice(nameStart, j).toLowerCase();
        while (j < len && /\s/.test(html[j])) j++;
        let attrVal = '';
        if (html[j] === '=') {
          j++;
          while (j < len && /\s/.test(html[j])) j++;
          if (html[j] === '"' || html[j] === "'") {
            const q = html[j++];
            const valStart = j;
            while (j < len && html[j] !== q) j++;
            attrVal = decodeEntities(html.slice(valStart, j));
            if (j < len) j++;
          } else {
            const valStart = j;
            while (j < len && !/[\s>]/.test(html[j])) j++;
            attrVal = decodeEntities(html.slice(valStart, j));
          }
        }
        if (attrName) attrs[attrName] = attrVal;
      }

      const node = { type: 'element', tag, attrs, children: [] };
      parent.children.push(node);
      if (!selfClosing && !VOID_TAGS.has(tag)) {
        stack.push(node);
      }
      i = j;
    }

    return root;
  }

  function matchesSimple(node, sel) {
    if (node.type !== 'element') return false;
    let rest = sel.trim();
    if (!rest) return false;

    const tagMatch = /^[A-Za-z][A-Za-z0-9-]*/.exec(rest);
    if (tagMatch) {
      if (node.tag !== tagMatch[0].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }

    while (rest.length > 0) {
      if (rest[0] === '#') {
        const m = /^#([A-Za-z0-9_-]+)/.exec(rest);
        if (!m || node.attrs.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '.') {
        const m = /^\.([A-Za-z0-9_-]+)/.exec(rest);
        const clsList = (node.attrs.class || '').split(/\s+/);
        if (!m || !clsList.includes(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '[') {
        const m = /^\[([A-Za-z0-9_-]+)(?:(\^=|=)["']?([^"'\]]*)["']?)?\]/.exec(rest);
        if (!m) return false;
        const [, attr, op, val] = m;
        const actual = node.attrs[attr.toLowerCase()];
        if (actual === undefined) return false;
        if (op === '=' && actual !== val) return false;
        if (op === '^=' && !actual.startsWith(val)) return false;
        rest = rest.slice(m[0].length);
      } else {
        throw new SyntaxError('Unsupported test selector: ' + sel);
      }
    }
    return true;
  }

  function queryAll(rootNode, selector) {
    const groups = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const out = [];
    const seen = new Set();

    for (const group of groups) {
      const parts = group.split(/\s+/).filter(Boolean);
      function walk(node, chain) {
        for (const child of node.children) {
          if (child.type !== 'element') continue;
          const nextChain = chain.concat(child);
          if (matchesSimple(child, parts[parts.length - 1])) {
            let pIdx = parts.length - 2;
            for (let cIdx = nextChain.length - 2; cIdx >= 0 && pIdx >= 0; cIdx--) {
              if (matchesSimple(nextChain[cIdx], parts[pIdx])) pIdx--;
            }
            if (pIdx < 0 && !seen.has(child)) {
              seen.add(child);
              out.push(child);
            }
          }
          walk(child, nextChain);
        }
      }
      walk(rootNode, []);
    }
    return out;
  }

  function extractText(node) {
    const buf = [];
    function walk(n) {
      if (n.type === 'text') {
        buf.push(n.data.replace(/[ \t\r\n\f]+/g, ' '));
        return;
      }
      if (SKIP_TEXT_TAGS.has(n.tag)) return;
      if (n.tag === 'br') {
        buf.push('\n');
        return;
      }
      const isBlock = BLOCK_TAGS.has(n.tag);
      if (isBlock) buf.push('\n');
      for (const c of n.children) walk(c);
      if (isBlock) buf.push('\n');
    }
    walk(node);
    return buf
      .join('')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+|\n+$/g, '');
  }

  function wrapElement(node) {
    return {
      select: (css) => wrapElements(queryAll(node, css)),
      selectFirst: (css) => {
        const list = queryAll(node, css);
        return list.length > 0 ? wrapElement(list[0]) : null;
      },
      text: () => extractText(node),
      attr: (name) => {
        const key = String(name).toLowerCase();
        return Object.prototype.hasOwnProperty.call(node.attrs, key) ? node.attrs[key] : '';
      },
      tagName: () => node.tag,
    };
  }

  function wrapElements(nodes) {
    return {
      size: () => nodes.length,
      get: (i) => (i >= 0 && i < nodes.length ? wrapElement(nodes[i]) : null),
      first: () => (nodes.length > 0 ? wrapElement(nodes[0]) : null),
      last: () => (nodes.length > 0 ? wrapElement(nodes[nodes.length - 1]) : null),
      text: () => nodes.map((n) => extractText(n)).join('\n'),
      attr: (name) => (nodes.length > 0 ? wrapElement(nodes[0]).attr(name) : ''),
      forEach: (fn) => nodes.forEach((n, idx) => fn(wrapElement(n), idx)),
      map: (fn) => nodes.map((n, idx) => fn(wrapElement(n), idx)),
      toArray: () => nodes.map(wrapElement),
    };
  }

  return {
    parse(html) {
      if (docCount >= maxDocs) {
        throw new RangeError('Html.parse document cap exceeded');
      }
      docCount++;
      return wrapElement(parseHtmlToTree(String(html)));
    },
    getDocCount: () => docCount,
  };
}

const Response = {
  success: (data) => ({ ok: true, data: data === undefined ? null : data }),
  error: (message, options) => ({ ok: false, message: String(message), ...(options || {}) }),
};

function createRunner(entryCode, { fetch, config = {} }) {
  const htmlHost = createHtmlHost();
  const localConfig = {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(config, key) ? config[key] : null),
  };
  const inlined = entryCode.replace(/^\s*load\(['"]common\.js['"]\);?\s*$/gm, commonCode);
  const factory = new Function(
    'Response', 'fetch', 'localConfig', 'Html',
    inlined + '\nreturn { execute, hrefToId, idToUrl, lnFetch, extractSectionsFromHtml, formatLyrics, stripRubyAndLineNumbers };'
  );
  const mod = factory(Response, fetch, localConfig, htmlHost);
  mod._htmlHost = htmlHost;
  return mod;
}

function mockRes(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers,
    header(name) {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() === lower) return v;
      }
      return null;
    },
    text: () => body,
  };
}

function syncLiveFetch(url, options = {}) {
  const parsed = new URL(url);
  assert.strictEqual(parsed.protocol, 'https:', 'Host rule: https only');
  assert.ok(
    manifest.metadata.hosts.includes(parsed.hostname),
    `Host rule: ${parsed.hostname} must be declared in plugin.json hosts`
  );

  const args = ['-sS', '-i', '--max-time', '15'];
  const headers = options.headers || {};
  for (const [k, v] of Object.entries(headers)) {
    args.push('-H', `${k}: ${v}`);
  }
  args.push(url);

  const raw = cp.execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const sepIdx = raw.indexOf('\r\n\r\n') !== -1 ? raw.indexOf('\r\n\r\n') : raw.indexOf('\n\n');
  const sepLen = raw.indexOf('\r\n\r\n') !== -1 ? 4 : 2;
  const headerBlock = sepIdx !== -1 ? raw.slice(0, sepIdx) : raw;
  const body = sepIdx !== -1 ? raw.slice(sepIdx + sepLen) : '';
  const headerLines = headerBlock.split(/\r?\n/);
  const statusMatch = (headerLines[0] || '').match(/HTTP\/\S+\s+(\d+)/);
  const status = statusMatch ? parseInt(statusMatch[1], 10) : 0;

  const headerMap = {};
  for (let i = 1; i < headerLines.length; i++) {
    const colon = headerLines[i].indexOf(':');
    if (colon !== -1) {
      const k = headerLines[i].slice(0, colon).trim().toLowerCase();
      const v = headerLines[i].slice(colon + 1).trim();
      headerMap[k] = headerMap[k] ? `${headerMap[k]}, ${v}` : v;
    }
  }

  return {
    status,
    ok: status >= 200 && status < 300,
    headers: headerMap,
    header: (name) => headerMap[String(name).toLowerCase()] || null,
    text: () => body,
  };
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
}

// 1. Manifest & icon checks
test('plugin.json manifest, config schema, and icon.png checks', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.type, 'lyrics');
  assert.strictEqual(manifest.metadata.name, 'Lyrical Nonsense');
  assert.strictEqual(manifest.metadata.version, 1);
  assert.ok(Array.isArray(manifest.metadata.hosts));
  assert.ok(manifest.metadata.hosts.includes('www.lyrical-nonsense.com'));
  assert.ok(manifest.metadata.hosts.includes('www.utatime.com'));
  assert.deepStrictEqual(manifest.metadata.languages, ['ja', 'ko', 'en']);
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.lyrics, 'lyrics.js');

  const cfg = manifest.config && manifest.config.preferredSection;
  assert.ok(cfg, 'preferredSection config present');
  assert.strictEqual(cfg.mode, 'select');
  assert.strictEqual(cfg.default, 'all');
  const vals = cfg.options.map((o) => o.value);
  assert.deepStrictEqual(vals, ['all', 'original', 'romaji', 'english']);

  assert.ok(fs.existsSync(iconPath), 'icon.png exists');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length <= 64 * 1024, 'icon.png <= 64 KB');
  assert.deepStrictEqual(iconBuf.slice(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), 'valid PNG signature');
});

// 2. ID conversion & validation
test('hrefToId and idToUrl produce safe non-URL-shaped IDs and reject invalid inputs', () => {
  const mod = createRunner(lyricsCode, { fetch: () => mockRes(200, '') });

  assert.strictEqual(mod.hrefToId('https://www.utatime.com/global/lyrics/yoasobi/idol/'), 'global:yoasobi/idol');
  assert.strictEqual(mod.hrefToId('https://www.lyrical-nonsense.com/global/lyrics/yoasobi/idol/'), 'global:yoasobi/idol');
  assert.strictEqual(mod.hrefToId('https://www.utatime.com/lyrics/yoasobi/idol/'), 'jp:yoasobi/idol');
  assert.strictEqual(mod.hrefToId('/global/lyrics/newjeans/ditto/'), 'global:newjeans/ditto');
  assert.strictEqual(mod.hrefToId('https://www.utatime.com/global/lyrics/yoasobi/'), null);
  assert.strictEqual(mod.hrefToId('https://www.utatime.com/global/lyrics/yoasobi/idol/english/'), null);
  assert.strictEqual(mod.hrefToId('https://evil.example.com/global/lyrics/yoasobi/idol/'), null);

  assert.strictEqual(mod.idToUrl('global:yoasobi/idol'), 'https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(mod.idToUrl('jp:yoasobi/idol'), 'https://www.utatime.com/lyrics/yoasobi/idol/');
  assert.strictEqual(mod.idToUrl('yoasobi/idol'), 'https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(mod.idToUrl('https://www.utatime.com/global/lyrics/yoasobi/idol/'), null);
  assert.strictEqual(mod.idToUrl('//www.utatime.com/global/lyrics/yoasobi/idol/'), null);
  assert.strictEqual(mod.idToUrl('global:../etc/passwd'), null);
  assert.strictEqual(mod.idToUrl('other:yoasobi/idol'), null);
});

// 3. Redirect, 404, 429, and Cloudflare challenge handling
test('lnFetch follows allowed redirects and classifies 404, 429, and challenge errors', () => {
  const calls = [];
  const fetchRedirect = (url) => {
    calls.push(url);
    if (url.includes('lyrical-nonsense.com')) {
      return mockRes(301, '', { location: 'https://www.utatime.com/global/lyrics/yoasobi/idol/' });
    }
    return mockRes(200, 'OK');
  };
  const mod1 = createRunner(lyricsCode, { fetch: fetchRedirect });
  const r1 = mod1.lnFetch('https://www.lyrical-nonsense.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.text, 'OK');
  assert.strictEqual(calls.length, 2);

  const mod429 = createRunner(lyricsCode, {
    fetch: () => mockRes(429, 'slow down', { 'retry-after': '12' }),
  });
  const r429 = mod429.lnFetch('https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(r429.failure.kind, 'rateLimited');
  assert.strictEqual(r429.failure.retryAfterSec, 12);

  const modChl = createRunner(lyricsCode, {
    fetch: () => mockRes(403, '<title>Checking your browser...</title><script>window._cf_chl_opt={}</script>', { 'cf-mitigated': 'challenge' }),
  });
  const rChl = modChl.lnFetch('https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(rChl.failure.kind, 'server');
  assert.ok(rChl.failure.message.includes('challenge'));

  const modExtRedir = createRunner(lyricsCode, {
    fetch: () => mockRes(302, '', { location: 'https://evil.example.com/phish' }),
  });
  const rExt = modExtRedir.lnFetch('https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(rExt.failure.kind, 'server');
});

// 4. Offline search parsing, deduplication, filtering, and fallback
test('search.js parses lyric results, deduplicates, ignores artists, and decodes entities', () => {
  const sampleSearchHtml = `
    <div class="search-page-results">
      <section class="search-group">
        <h2 class="search-group-title">Songs</h2>
        <div class="search-group-results">
          <a class="search-result search-result-lyric" href="https://www.utatime.com/global/lyrics/yoasobi/idol/">
            <div class="search-result-text">
              <div class="search-title">Idol</div>
              <div class="search-secondary search-secondary-artist">YOASOBI</div>
              <div class="search-secondary search-secondary-tiein">&quot;Oshi no Ko&quot; Opening</div>
            </div>
          </a>
          <a class="search-result search-result-lyric" href="https://www.utatime.com/global/lyrics/yoasobi/idol/">
            <div class="search-result-text">
              <div class="search-title">Idol</div>
              <div class="search-secondary search-secondary-artist">YOASOBI</div>
            </div>
          </a>
          <a class="search-result search-result-lyric" href="https://www.utatime.com/global/lyrics/utada-hikaru/dont-think-twice/">
            <div class="search-result-text">
              <div class="search-title">Don&#039;t Think Twice</div>
              <div class="search-secondary search-secondary-artist">Hikaru Utada &amp; Friends</div>
            </div>
          </a>
        </div>
      </section>
      <section class="search-group">
        <h2 class="search-group-title">Artists</h2>
        <a class="search-result search-result-artist" href="https://www.utatime.com/global/lyrics/yoasobi/">
          <div class="search-title">YOASOBI</div>
        </a>
      </section>
    </div>
  `;

  const requestedUrls = [];
  const mod = createRunner(searchCode, {
    fetch: (url) => {
      requestedUrls.push(url);
      return mockRes(200, JSON.stringify({ html: sampleSearchHtml }));
    },
  });

  const res = mod.execute({ title: 'Idol (feat. Guest)', artist: 'YOASOBI' });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.data.length, 2);
  assert.deepStrictEqual(res.data[0], {
    id: 'global:yoasobi/idol',
    title: 'Idol',
    artist: 'YOASOBI',
  });
  assert.deepStrictEqual(res.data[1], {
    id: 'global:utada-hikaru/dont-think-twice',
    title: "Don't Think Twice",
    artist: 'Hikaru Utada & Friends',
  });
  assert.ok(requestedUrls[0].includes('q=Idol%20YOASOBI&site=global'));
  assert.strictEqual(mod._htmlHost.getDocCount(), 1);
});

// 5. Offline lyrics extraction: multi-version Japanese with furigana, ads, credits
test('lyrics.js extracts Original, Romaji, and English cleanly while stripping furigana, line numbers, ads, and credits', () => {
  const sampleHtml = `
    <div id="lyriccontentblock" class="lyriccontentblock">
      <div class="contents" id="Romaji">
        <div id="PriLyr" class="olyrictext">
          <span class="line-number">1.</span><span class="line-text">Yume naraba dore hodo yokatta deshou<br /></span>
          <span class="line-number">2.</span><span class="line-text"><br /></span>
          <div id="freestar-video-parent">Ad video text</div>
          <span class="line-number">3.</span><span class="line-text">Imada ni anata no koto wo yume ni miru</span>
        </div>
        <div class="creditlyricblock2">Transcribed by UtaTime</div>
      </div>
      <div class="contents" id="Original">
        <div id="PriLyr" class="olyrictext">
          <span class="line-number">1.</span><span class="line-text"><span class="ruby"><span class="rb">夢</span><span class="rt">ゆめ</span></span>ならばどれほどよかったでしょう<br /></span>
          <span class="line-number">2.</span><span class="line-text"><br /></span>
          <span class="line-number">3.</span><span class="line-text"><span class="ruby"><span class="rb">未</span><span class="rt">いま</span></span>だにあなたのことを<span class="ruby"><span class="rb">夢</span><span class="rt">ゆめ</span></span>にみる</span>
        </div>
      </div>
      <div class="contents" id="Translations">
        <div class="contents subcontents" id="EnglishOff">
          <div class="olyrictext">
            <span class="line-number">1.</span><span class="line-text">How good it would have been if this were all just a dream<br /></span>
            <span class="line-number">2.</span><span class="line-text"><br /></span>
            <span class="line-number">3.</span><span class="line-text">Even now, I still dream of you</span>
          </div>
          <div class="creditlyricblock2">Official English translation</div>
        </div>
      </div>
    </div>
  `;

  const runWithPref = (preferredSection) => {
    const mod = createRunner(lyricsCode, {
      fetch: () => mockRes(200, sampleHtml),
      config: { preferredSection },
    });
    const res = mod.execute('global:kenshi-yonezu/lemon');
    assert.strictEqual(mod._htmlHost.getDocCount(), 1);
    return res;
  };

  const rAll = runWithPref('all');
  assert.strictEqual(rAll.ok, true);
  assert.strictEqual(rAll.data.type, 'txt');
  assert.ok(rAll.data.data.includes('[Original]\n夢ならばどれほどよかったでしょう\n\n未だにあなたのことを夢にみる'));
  assert.ok(rAll.data.data.includes('[Romaji]\nYume naraba dore hodo yokatta deshou\n\nImada ni anata no koto wo yume ni miru'));
  assert.ok(rAll.data.data.includes('[English]\nHow good it would have been if this were all just a dream\n\nEven now, I still dream of you'));
  assert.ok(!rAll.data.data.includes('ゆめ'), 'furigana stripped');
  assert.ok(!rAll.data.data.includes('1.'), 'line numbers stripped');
  assert.ok(!rAll.data.data.includes('Ad video'), 'ads stripped');
  assert.ok(!rAll.data.data.includes('Transcribed by'), 'credits stripped');

  const rOrig = runWithPref('original');
  assert.strictEqual(rOrig.data.data, '夢ならばどれほどよかったでしょう\n\n未だにあなたのことを夢にみる');

  const rRom = runWithPref('romaji');
  assert.strictEqual(rRom.data.data, 'Yume naraba dore hodo yokatta deshou\n\nImada ni anata no koto wo yume ni miru');

  const rEng = runWithPref('english');
  assert.strictEqual(rEng.data.data, 'How good it would have been if this were all just a dream\n\nEven now, I still dream of you');
});

// 6. Offline single-section (English-only) and error/not-found cases
test('lyrics.js handles English-only songs, 404, empty id, and invalid id cleanly', () => {
  const enOnlyHtml = `
    <div id="lyriccontentblock">
      <div class="contents" id="Romaji">
        <div id="PriLyr" class="olyrictext">
          <span class="line-number">1.</span><span class="line-text">Cos ah ah I&#8217;m in the stars tonight<br /></span>
          <span class="line-number">2.</span><span class="line-text">So watch me bring the fire</span>
        </div>
      </div>
    </div>
  `;

  for (const pref of ['all', 'original', 'romaji', 'english']) {
    const mod = createRunner(lyricsCode, {
      fetch: () => mockRes(200, enOnlyHtml),
      config: { preferredSection: pref },
    });
    const r = mod.execute('global:bts/dynamite');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.data.data, 'Cos ah ah I’m in the stars tonight\nSo watch me bring the fire');
  }

  const mod404 = createRunner(lyricsCode, { fetch: () => mockRes(404, 'Not found') });
  assert.deepStrictEqual(mod404.execute('global:unknown/song'), { ok: true, data: null });
  assert.deepStrictEqual(mod404.execute(''), { ok: true, data: null });

  const badId = mod404.execute('https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(badId.ok, false);
  assert.strictEqual(badId.kind, 'invalidResponse');
});

// 7. Live end-to-end smoke tests
test('Live smoke: search & lyrics for YOASOBI - Idol (JP: Original, Romaji, English)', () => {
  const sMod = createRunner(searchCode, { fetch: syncLiveFetch });
  const sRes = sMod.execute({ title: 'Idol', artist: 'YOASOBI' });
  assert.strictEqual(sRes.ok, true, 'search succeeded');
  assert.ok(Array.isArray(sRes.data) && sRes.data.length > 0, 'found Idol results');

  for (const item of sRes.data) {
    assert.ok(!item.id.includes('://') && !item.id.startsWith('//'), `non-URL id: ${item.id}`);
    assert.ok(item.title.length > 0 && item.artist.length > 0);
  }

  const idol = sRes.data.find((it) => it.id === 'global:yoasobi/idol');
  assert.ok(idol, 'found global:yoasobi/idol');
  console.log(`   Found: ${idol.id} | ${idol.artist} - ${idol.title}`);

  const lAll = createRunner(lyricsCode, { fetch: syncLiveFetch, config: { preferredSection: 'all' } }).execute(idol.id);
  assert.strictEqual(lAll.ok, true);
  assert.strictEqual(lAll.data.type, 'txt');
  assert.ok(lAll.data.data.includes('[Original]'));
  assert.ok(lAll.data.data.includes('無敵の笑顔で荒らすメディア'));
  assert.ok(lAll.data.data.includes('[Romaji]'));
  assert.ok(lAll.data.data.includes('Muteki no egao de arasu media'));
  assert.ok(lAll.data.data.includes('[English]'));
  assert.ok(!lAll.data.data.includes('1.Muteki'));
  console.log(`   Idol (all): ${lAll.data.data.length} chars`);

  const lOrig = createRunner(lyricsCode, { fetch: syncLiveFetch, config: { preferredSection: 'original' } }).execute(idol.id);
  assert.ok(lOrig.data.data.startsWith('無敵の笑顔で荒らすメディア'));
  assert.ok(!lOrig.data.data.includes('[Original]'));

  const lRom = createRunner(lyricsCode, { fetch: syncLiveFetch, config: { preferredSection: 'romaji' } }).execute(idol.id);
  assert.ok(lRom.data.data.startsWith('Muteki no egao de arasu media'));

  const lEng = createRunner(lyricsCode, { fetch: syncLiveFetch, config: { preferredSection: 'english' } }).execute(idol.id);
  assert.ok(lEng.data.data.includes('invincible smile') || lEng.data.data.includes('media'));
});

test('Live smoke: furigana stripping on Kenshi Yonezu - Lemon', () => {
  const lMod = createRunner(lyricsCode, { fetch: syncLiveFetch, config: { preferredSection: 'original' } });
  const res = lMod.execute('global:kenshi-yonezu/lemon');
  assert.strictEqual(res.ok, true);
  assert.ok(res.data.data.includes('夢ならばどれほどよかったでしょう'));
  assert.ok(!res.data.data.includes('夢ゆめ'), 'furigana must not bleed into kanji');
  console.log(`   Lemon (original): ${res.data.data.length} chars, furigana cleanly stripped`);
});

test('Live smoke: Korean song NewJeans - Ditto (Hangul + Romaji + EnglishOff)', () => {
  const sMod = createRunner(searchCode, { fetch: syncLiveFetch });
  const sRes = sMod.execute({ title: 'Ditto', artist: 'NewJeans' });
  assert.strictEqual(sRes.ok, true);
  const ditto = sRes.data.find((it) => it.id === 'global:newjeans/ditto');
  assert.ok(ditto, 'found global:newjeans/ditto');

  const lAll = createRunner(lyricsCode, { fetch: syncLiveFetch, config: { preferredSection: 'all' } }).execute(ditto.id);
  assert.strictEqual(lAll.ok, true);
  assert.ok(lAll.data.data.includes('[Original]') && lAll.data.data.includes('말해줘'));
  assert.ok(lAll.data.data.includes('[Romaji]') && lAll.data.data.includes('Malhaejwo'));
  assert.ok(lAll.data.data.includes('[English]') && lAll.data.data.includes('Say it say it back'));
  console.log(`   Ditto (all): ${lAll.data.data.length} chars`);
});

test('Live smoke: English-only song YOASOBI - Idol (English Ver.) and Japanese text search', () => {
  const lEn = createRunner(lyricsCode, { fetch: syncLiveFetch, config: { preferredSection: 'all' } }).execute('global:yoasobi/idol-english-ver');
  assert.strictEqual(lEn.ok, true);
  assert.ok(lEn.data.data.includes('Couldn’t beat her smile'));
  assert.ok(!lEn.data.data.includes('[Romaji]'), 'single-section English song omits [Romaji] header');

  const sJp = createRunner(searchCode, { fetch: syncLiveFetch }).execute({ text: '夜に駆ける' });
  assert.strictEqual(sJp.ok, true);
  assert.ok(sJp.data.some((it) => it.id === 'global:yoasobi/yoru-ni-kakeru'), 'Japanese text search finds Yoru ni Kakeru');
  console.log(`   Idol EN (${lEn.data.data.length} chars) & Japanese text search OK`);
});

console.log(`\ncheck_lyricalnonsense_lyrics: ${passed} tests passed`);
