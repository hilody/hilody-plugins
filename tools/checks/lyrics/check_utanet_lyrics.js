// Smoke and offline unit tests for Uta-Net lyrics plugin:
//   node tools/checks/lyrics/check_utanet_lyrics.js
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const cp = require('child_process');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'utanet');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const lyricsCode = fs.readFileSync(path.join(pluginDir, 'src', 'lyrics.js'), 'utf8');

// ---------------------------------------------------------------------------
// Zero-dependency Html.parse shim faithful to kanaru_plugin_runtime's Html API
// ---------------------------------------------------------------------------
const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);
const RAW_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template']);
const BLOCK_TAGS = new Set([
  'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'tr', 'table', 'section', 'article', 'blockquote', 'header', 'footer', 'pre'
]);

function decodeEntities(str) {
  if (!str || str.indexOf('&') === -1) return str || '';
  return str.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z]+));/g, (m, dec, hex, named) => {
    if (dec) {
      const cpVal = parseInt(dec, 10);
      return Number.isFinite(cpVal) ? String.fromCodePoint(cpVal) : m;
    }
    if (hex) {
      const cpVal = parseInt(hex, 16);
      return Number.isFinite(cpVal) ? String.fromCodePoint(cpVal) : m;
    }
    switch (named) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      case 'nbsp': return '\u00A0';
      default: return m;
    }
  });
}

function parseAttributes(attrStr) {
  const attrs = Object.create(null);
  const re = /([^\s=/>"'`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    if (!(key in attrs)) attrs[key] = decodeEntities(val);
  }
  return attrs;
}

function parseHtmlTree(html) {
  const root = { type: 'element', tag: 'html', attrs: Object.create(null), children: [], parent: null };
  const stack = [root];
  const len = html.length;
  let pos = 0;

  while (pos < len) {
    const lt = html.indexOf('<', pos);
    if (lt === -1) {
      if (pos < len) {
        stack[stack.length - 1].children.push({ type: 'text', data: decodeEntities(html.slice(pos)) });
      }
      break;
    }
    if (lt > pos) {
      stack[stack.length - 1].children.push({ type: 'text', data: decodeEntities(html.slice(pos, lt)) });
    }

    // Comment
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      pos = end === -1 ? len : end + 3;
      continue;
    }
    // Doctype / declaration
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt + 2);
      pos = end === -1 ? len : end + 1;
      continue;
    }

    // Closing tag
    if (html[lt + 1] === '/') {
      const end = html.indexOf('>', lt + 2);
      if (end === -1) break;
      const closeTag = html.slice(lt + 2, end).trim().toLowerCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === closeTag) {
          stack.length = i;
          break;
        }
      }
      pos = end + 1;
      continue;
    }

    // Opening tag
    const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(html.slice(lt, lt + 64));
    if (!tagMatch) {
      stack[stack.length - 1].children.push({ type: 'text', data: '<' });
      pos = lt + 1;
      continue;
    }

    const tagName = tagMatch[1].toLowerCase();
    let i = lt + 1 + tagName.length;
    let quote = '';
    while (i < len) {
      const ch = html[i];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      i++;
    }
    if (i >= len) break;

    const rawAttrs = html.slice(lt + 1 + tagName.length, i);
    const selfClosing = rawAttrs.trimEnd().endsWith('/') || VOID_TAGS.has(tagName);
    const attrs = parseAttributes(selfClosing && rawAttrs.trimEnd().endsWith('/') ? rawAttrs.trimEnd().slice(0, -1) : rawAttrs);

    // Implicit close for sibling table cells / rows
    const top = stack[stack.length - 1];
    if ((tagName === 'td' || tagName === 'th') && (top.tag === 'td' || top.tag === 'th')) {
      stack.pop();
    } else if (tagName === 'tr' && (top.tag === 'td' || top.tag === 'th' || top.tag === 'tr')) {
      while (stack.length > 1 && ['td', 'th', 'tr'].includes(stack[stack.length - 1].tag)) {
        stack.pop();
      }
    }

    const parent = stack[stack.length - 1];
    const el = { type: 'element', tag: tagName, attrs, children: [], parent };
    parent.children.push(el);
    pos = i + 1;

    if (RAW_TEXT_TAGS.has(tagName) && !selfClosing) {
      const closeRe = new RegExp(`</${tagName}\\s*>`, 'i');
      const m = closeRe.exec(html.slice(pos));
      if (m) {
        pos = pos + m.index + m[0].length;
      } else {
        pos = len;
      }
      continue;
    }

    if (!selfClosing) {
      stack.push(el);
    }
  }

  return root;
}

function serializeInnerHtml(node) {
  let out = '';
  for (const child of node.children) {
    if (child.type === 'text') {
      out += child.data
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    } else {
      out += serializeOuterHtml(child);
    }
  }
  return out;
}

function serializeOuterHtml(node) {
  let attrStr = '';
  for (const k of Object.keys(node.attrs)) {
    const v = String(node.attrs[k]).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    attrStr += ` ${k}="${v}"`;
  }
  if (VOID_TAGS.has(node.tag)) {
    return `<${node.tag}${attrStr}>`;
  }
  return `<${node.tag}${attrStr}>${serializeInnerHtml(node)}</${node.tag}>`;
}

// Faithful port of kanaru_plugin_runtime/src/host/html/text.rs
function extractNodeText(root) {
  let text = '';
  let breaks = 0;
  let pendingSpace = false;
  let inPre = 0;

  function hardBreak() {
    if (breaks < 2) {
      text += '\n';
      breaks++;
    }
  }
  function softBreak() {
    if (text.length > 0 && !text.endsWith('\n')) {
      text += '\n';
      breaks = 1;
    }
  }
  function atLineStart() {
    return text.length === 0 || text.endsWith('\n');
  }
  function pushChar(ch) {
    text += ch;
    breaks = 0;
  }

  function walk(node) {
    if (node.type === 'text') {
      if (inPre > 0) {
        if (pendingSpace && !atLineStart()) pushChar(' ');
        pendingSpace = false;
        text += node.data;
        let b = 0;
        for (let k = text.length - 1; k >= 0 && text[k] === '\n' && b < 2; k--) b++;
        breaks = b;
        return;
      }
      for (let i = 0; i < node.data.length; i++) {
        const ch = node.data[i];
        if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
          pendingSpace = true;
          continue;
        }
        if (pendingSpace && !atLineStart()) pushChar(' ');
        pendingSpace = false;
        pushChar(ch);
      }
      return;
    }

    const name = node.tag;
    if (RAW_TEXT_TAGS.has(name)) return;
    if (name === 'br') {
      hardBreak();
      pendingSpace = false;
      return;
    }
    const isBlock = BLOCK_TAGS.has(name);
    if (name === 'pre') inPre++;
    if (isBlock) {
      softBreak();
      pendingSpace = false;
    }
    for (const child of node.children) {
      walk(child);
    }
    if (name === 'pre') inPre--;
    if (isBlock) {
      softBreak();
      pendingSpace = false;
    } else if (name === 'td' || name === 'th') {
      pendingSpace = true;
    }
  }

  walk(root);
  return text.replace(/^\n+|\n+$/g, '');
}

function parseSimpleSelector(part) {
  const cond = { tag: null, id: null, classes: [], attrs: [] };
  let rest = part.trim();
  const tagM = /^([a-zA-Z0-9_-]+)/.exec(rest);
  if (tagM) {
    cond.tag = tagM[1].toLowerCase();
    rest = rest.slice(tagM[0].length);
  }
  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m) throw new SyntaxError('Unsupported selector: ' + part);
      cond.id = m[1];
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m) throw new SyntaxError('Unsupported selector: ' + part);
      cond.classes.push(m[1]);
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = /^\[([a-zA-Z0-9_-]+)(?:(\^=|=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
      if (!m) throw new SyntaxError('Unsupported selector: ' + part);
      cond.attrs.push({
        name: m[1].toLowerCase(),
        op: m[2] || null,
        val: m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : (m[5] !== undefined ? m[5] : null))
      });
      rest = rest.slice(m[0].length);
    } else {
      throw new SyntaxError('Unsupported selector: ' + part);
    }
  }
  return cond;
}

function matchesSimple(node, cond) {
  if (node.type !== 'element') return false;
  if (cond.tag && node.tag !== cond.tag) return false;
  if (cond.id && node.attrs.id !== cond.id) return false;
  if (cond.classes.length > 0) {
    const cls = (node.attrs.class || '').split(/\s+/);
    for (const c of cond.classes) {
      if (!cls.includes(c)) return false;
    }
  }
  for (const a of cond.attrs) {
    if (!(a.name in node.attrs)) return false;
    const actual = node.attrs[a.name];
    if (a.op === '=' && actual !== a.val) return false;
    if (a.op === '^=' && !actual.startsWith(a.val)) return false;
  }
  return true;
}

function matchesChain(node, chain, boundary) {
  let idx = chain.length - 1;
  if (!matchesSimple(node, chain[idx])) return false;
  idx--;
  let cur = node.parent;
  while (idx >= 0 && cur && cur !== boundary) {
    if (matchesSimple(cur, chain[idx])) {
      idx--;
    }
    cur = cur.parent;
  }
  return idx < 0;
}

function queryDescendants(root, css, onlyFirst) {
  const chains = css.split(',').map((s) => s.trim().split(/\s+/).map(parseSimpleSelector));
  const out = [];
  function walk(node) {
    for (const child of node.children) {
      if (child.type !== 'element') continue;
      for (const chain of chains) {
        if (matchesChain(child, chain, root)) {
          out.push(child);
          if (onlyFirst) return true;
          break;
        }
      }
      if (walk(child) && onlyFirst) return true;
    }
    return false;
  }
  walk(root);
  return out;
}

function wrapElement(node) {
  return {
    select(css) { return wrapElements(queryDescendants(node, css, false)); },
    selectFirst(css) {
      const m = queryDescendants(node, css, true);
      return m.length > 0 ? wrapElement(m[0]) : null;
    },
    text() { return extractNodeText(node); },
    html() { return serializeInnerHtml(node); },
    outerHtml() { return serializeOuterHtml(node); },
    attr(name) {
      const key = String(name).toLowerCase();
      return key in node.attrs ? node.attrs[key] : '';
    },
    tagName() { return node.tag; }
  };
}

function wrapElements(nodes) {
  return {
    size() { return nodes.length; },
    get(i) { return nodes[i] ? wrapElement(nodes[i]) : null; },
    first() { return nodes.length > 0 ? wrapElement(nodes[0]) : null; },
    last() { return nodes.length > 0 ? wrapElement(nodes[nodes.length - 1]) : null; },
    text() { return nodes.map(extractNodeText).join('\n'); },
    attr(name) { return nodes.length > 0 ? wrapElement(nodes[0]).attr(name) : ''; },
    map(fn) { return nodes.map((nd, i) => fn(wrapElement(nd), i)); },
    forEach(fn) { nodes.forEach((nd, i) => fn(wrapElement(nd), i)); },
    toArray() { return nodes.map(wrapElement); }
  };
}

const Html = {
  parse(text) {
    return wrapElement(parseHtmlTree(String(text)));
  }
};

const Response = {
  success: (v) => ({ ok: true, data: v }),
  error: (m, o) => ({ ok: false, message: m, ...(o || {}) })
};

function createRunner(code, fetchImpl) {
  const g = {
    load: () => {},
    Response,
    Html,
    fetch: fetchImpl
  };
  return new Function(...Object.keys(g), commonCode + '\n' + code + '\nreturn execute;')(...Object.values(g));
}

// ---------------------------------------------------------------------------
// Test harness
// ---------------------------------------------------------------------------
let n = 0;
function test(name, fn) {
  fn();
  n++;
  console.log(`✓ ${name}`);
}

// 1. Manifest & icon checks
test('plugin.json metadata and icon.png meet Hilody requirements', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.type, 'lyrics');
  assert.strictEqual(manifest.metadata.name, 'Uta-Net');
  assert.strictEqual(manifest.metadata.version, 1);
  assert.deepStrictEqual(manifest.metadata.hosts, ['www.uta-net.com']);
  assert.deepStrictEqual(manifest.metadata.languages, ['ja']);
  assert.strictEqual(manifest.metadata.author, 'Hilody Contributors');
  assert.ok(typeof manifest.metadata.description === 'string' && manifest.metadata.description.length > 20);
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.lyrics, 'lyrics.js');

  const iconPath = path.join(pluginDir, 'icon.png');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length <= 64 * 1024, `icon.png too large: ${iconBuf.length} bytes`);
  assert.deepStrictEqual(iconBuf.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]));
  const width = iconBuf.readUInt32BE(16);
  const height = iconBuf.readUInt32BE(20);
  assert.ok(width > 0 && width <= 256 && height > 0 && height <= 256, `Invalid PNG size: ${width}x${height}`);
});

// 2. QuickJS script hygiene check
test('scripts obey QuickJS global script rules (no modules/promises)', () => {
  for (const [label, src] of [['common.js', commonCode], ['search.js', searchCode], ['lyrics.js', lyricsCode]]) {
    assert.ok(!/^\s*(?:import|export)\b/m.test(src), `${label} must not use import/export`);
    assert.ok(!/\basync\s+function\b|\bawait\b|\bnew\s+Promise\b/.test(src), `${label} must not use async/await/Promise`);
    assert.ok(!/\brequire\s*\(/.test(src), `${label} must not use require()`);
  }
});

// 3. Offline unit tests for common helpers
test('common.js helpers normalize text, strip decorations, and clean lyrics', () => {
  const env = new Function('Html', commonCode + '\nreturn { normalizeMatchText, compactMatchText, stripTitleDecorations, cleanLyricsText, parseSongSearchHtml };')(Html);

  assert.strictEqual(env.normalizeMatchText('　Ｆｉｒｓｔ　Ｌｏｖｅ　'), 'first love');
  assert.strictEqual(env.compactMatchText('Mr. Children'), 'mrchildren');
  assert.strictEqual(env.stripTitleDecorations('アイドル (TV Size)'), 'アイドル');
  assert.strictEqual(env.stripTitleDecorations('Lemon - Instrumental'), 'Lemon');
  assert.strictEqual(env.stripTitleDecorations('アイドル'), 'アイドル');

  const raw = '\uFEFF  無敵の笑顔で荒らすメディア  \r\n日の悲しみさえ\u3000あの日の苦しみさえ\r\n\r\n\r\n天才的なアイドル様&nbsp;\r\n  ';
  const cleaned = env.cleanLyricsText(raw.replace('&nbsp;', '\u00A0'));
  assert.strictEqual(cleaned, '無敵の笑顔で荒らすメディア\n日の悲しみさえ\u3000あの日の苦しみさえ\n\n天才的なアイドル様');
});

// 4. Offline search.js tests (ranking across multi-tbody, >20 cap, artist fallback, manual splits, errors)
test('search.js parses multi-tbody HTML, ranks artist match first, and caps at 20', () => {
  const extraRows = [];
  for (let i = 1; i <= 25; i++) {
    extraRows.push(
      `<tr class="border-bottom"><td><a href="/song/${10000 + i}/"><span class="fw-bold songlist-title">アイドル Song ${i}</span></a></td><td><a href="/artist/${i}/">Artist ${i}</a></td></tr>`
    );
  }
  const sampleHtml = `
    <html><body>
      <table><tbody class="songlist-table-body">
        <tr class="border-bottom">
          <td><a href="/song/240940/"><span class="fw-bold songlist-title">アイドル</span></a></td>
          <td><a href="/artist/21392/">Ivy to Fraudulent Game</a></td>
        </tr>
        ${extraRows.slice(0, 15).join('\n')}
      </tbody></table>
      <table><tbody class="songlist-table-body">
        ${extraRows.slice(15).join('\n')}
        <tr class="border-bottom">
          <td><a href="/song/335761/"><span class="fw-bold songlist-title">アイドル</span></a></td>
          <td><a href="/artist/28370/">YOASOBI</a></td>
        </tr>
        <tr class="border-bottom">
          <td><a href="/song/335761/"><span class="fw-bold songlist-title">アイドル</span></a></td>
          <td><a href="/artist/28370/">YOASOBI</a></td>
        </tr>
      </tbody></table>
    </body></html>
  `;

  const fn = createRunner(searchCode, () => ({ status: 200, text: () => sampleHtml, header: () => null }));

  const res = fn({ title: 'アイドル', artist: 'YOASOBI', artists: ['YOASOBI'] });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.data.length, 20);
  assert.deepStrictEqual(res.data[0], { id: '335761', title: 'アイドル', artist: 'YOASOBI' });
  assert.deepStrictEqual(res.data[1], { id: '240940', title: 'アイドル', artist: 'Ivy to Fraudulent Game' });
  // Ensure deduplication
  assert.strictEqual(res.data.filter((x) => x.id === '335761').length, 1);
});

test('search.js handles manual split, artist fallback, 404, 429, and 500', () => {
  const songListHtml = `
    <table><tbody class="songlist-table-body">
      <tr><td><a href="/song/335761/"><span class="songlist-title">アイドル</span></a></td><td><a href="/artist/28370/">YOASOBI</a></td></tr>
      <tr><td><a href="/song/240940/"><span class="songlist-title">アイドル</span></a></td><td><a href="/artist/21392/">Ivy to Fraudulent Game</a></td></tr>
    </tbody></table>
  `;
  const artistSearchHtml = `
    <table><tbody class="songlist-table-body">
      <tr><td><a href="/artist/28370/"><span class="fw-bold">YOASOBI</span><br><span class="song-count">歌詞：70</span></a></td></tr>
    </tbody></table>
  `;
  const artistPageHtml = `
    <html><head><title>YOASOBIの歌詞一覧リスト - 歌ネット</title></head><body>
    <table><tbody class="songlist-table-body">
      <tr><td><a href="/song/335761/"><span class="songlist-title">アイドル</span></a></td></tr>
      <tr><td><a href="/song/284748/"><span class="songlist-title">夜に駆ける</span></a></td></tr>
    </tbody></table></body></html>
  `;

  // Manual search: "YOASOBI アイドル" -> full title search 404 -> split finds YOASOBI #1
  const fnSplit = createRunner(searchCode, (url) => {
    if (url.includes('Aselect=2') && url.includes(encodeURIComponent('YOASOBI アイドル'))) {
      return { status: 404, text: () => '', header: () => null };
    }
    if (url.includes('Aselect=2') && url.includes(encodeURIComponent('アイドル'))) {
      return { status: 200, text: () => songListHtml, header: () => null };
    }
    return { status: 404, text: () => '', header: () => null };
  });
  const splitRes = fnSplit({ text: 'YOASOBI アイドル' });
  assert.strictEqual(splitRes.ok, true);
  assert.strictEqual(splitRes.data[0].id, '335761');
  assert.strictEqual(splitRes.data[0].artist, 'YOASOBI');

  // Manual search: artist name only ("YOASOBI") -> title 404 -> artist search -> artist page
  const fnArtist = createRunner(searchCode, (url) => {
    if (url.includes('Aselect=2')) return { status: 404, text: () => '', header: () => null };
    if (url.includes('Aselect=1')) return { status: 200, text: () => artistSearchHtml, header: () => null };
    if (url.includes('/artist/28370/')) return { status: 200, text: () => artistPageHtml, header: () => null };
    return { status: 404, text: () => '', header: () => null };
  });
  const artistRes = fnArtist({ text: 'YOASOBI' });
  assert.strictEqual(artistRes.ok, true);
  assert.strictEqual(artistRes.data.length, 2);
  assert.deepStrictEqual(artistRes.data[1], { id: '284748', title: '夜に駆ける', artist: 'YOASOBI' });

  // 404 returns empty success list
  const fn404 = createRunner(searchCode, () => ({ status: 404, text: () => '', header: () => null }));
  const r404 = fn404({ title: 'DoesNotExist' });
  assert.strictEqual(r404.ok, true);
  assert.deepStrictEqual(r404.data, []);

  // 429 returns rateLimited with retryAfterSec
  const fn429 = createRunner(searchCode, () => ({
    status: 429,
    text: () => '',
    header: (h) => (h.toLowerCase() === 'retry-after' ? '30' : null)
  }));
  const r429 = fn429({ title: 'アイドル' });
  assert.strictEqual(r429.ok, false);
  assert.strictEqual(r429.kind, 'rateLimited');
  assert.strictEqual(r429.retryAfterSec, 30);

  // 500 returns server error
  const fn500 = createRunner(searchCode, () => ({ status: 500, text: () => '', header: () => null }));
  const r500 = fn500({ title: 'アイドル' });
  assert.strictEqual(r500.ok, false);
  assert.strictEqual(r500.kind, 'server');
});

// 5. Offline lyrics.js tests
test('lyrics.js parses #kashi_area with line breaks, stanza breaks, entities, ruby, and 404', () => {
  const sampleSongHtml = `
    <!DOCTYPE html><html><body>
      <div id="kashi_area" itemprop="text">\uFEFF無敵の笑顔で荒らすメディア<br />知りたいその秘密ミステリアス<br /><br />I won&#039;t &amp; &quot;you&quot;\u3000ずっと<br /><br /><br />完璧で嘘つきな君は<br /></div>
    </body></html>
  `;
  const fn200 = createRunner(lyricsCode, (url) => {
    assert.strictEqual(url, 'https://www.uta-net.com/song/335761/');
    return { status: 200, text: () => sampleSongHtml, header: () => null };
  });
  const res200 = fn200('335761');
  assert.strictEqual(res200.ok, true);
  assert.strictEqual(res200.data.type, 'txt');
  assert.strictEqual(
    res200.data.data,
    '無敵の笑顔で荒らすメディア\n知りたいその秘密ミステリアス\n\nI won\'t & "you"\u3000ずっと\n\n完璧で嘘つきな君は'
  );

  // Ruby tags removed if present
  const rubyHtml = `
    <html><body><div id="kashi_area"><ruby>漢<rt>かん</rt>字<rt>じ</rt></ruby><br />テスト<br /><br />二番</div></body></html>
  `;
  const fnRuby = createRunner(lyricsCode, () => ({ status: 200, text: () => rubyHtml, header: () => null }));
  const resRuby = fnRuby('12345');
  assert.strictEqual(resRuby.ok, true);
  assert.strictEqual(resRuby.data.data, '漢字\nテスト\n\n二番');

  // 404 -> null
  const fn404 = createRunner(lyricsCode, () => ({ status: 404, text: () => '<div id="kashi_area">err</div>', header: () => null }));
  const res404 = fn404('999999999');
  assert.strictEqual(res404.ok, true);
  assert.strictEqual(res404.data, null);

  // Missing #kashi_area -> null
  const fnMissing = createRunner(lyricsCode, () => ({ status: 200, text: () => '<html><body>no lyrics</body></html>', header: () => null }));
  const resMissing = fnMissing('12345');
  assert.strictEqual(resMissing.ok, true);
  assert.strictEqual(resMissing.data, null);

  // Invalid id -> null without fetch
  let fetched = false;
  const fnBadId = createRunner(lyricsCode, () => { fetched = true; return { status: 200, text: () => '', header: () => null }; });
  assert.deepStrictEqual(fnBadId('not-a-song-id'), { ok: true, data: null });
  assert.strictEqual(fetched, false);
});

// 6. Live network smoke tests against https://www.uta-net.com
function syncLiveFetch(url) {
  const args = [
    '-s', '-i',
    '-H', 'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
    '-H', 'Accept-Language: ja,en-US;q=0.8,en;q=0.6',
    url
  ];
  const raw = cp.execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const splitIdx = raw.search(/\r?\n\r?\n/);
  const headerBlock = splitIdx === -1 ? raw : raw.slice(0, splitIdx);
  const body = splitIdx === -1 ? '' : raw.slice(splitIdx).replace(/^\r?\n\r?\n/, '');
  const headerLines = headerBlock.split(/\r?\n/);
  const statusMatch = (headerLines[0] || '').match(/HTTP\/\S+\s+(\d+)/);
  const status = statusMatch ? parseInt(statusMatch[1], 10) : 0;
  const headers = Object.create(null);
  for (let i = 1; i < headerLines.length; i++) {
    const colon = headerLines[i].indexOf(':');
    if (colon > 0) {
      const k = headerLines[i].slice(0, colon).trim().toLowerCase();
      const v = headerLines[i].slice(colon + 1).trim();
      headers[k] = headers[k] ? `${headers[k]}, ${v}` : v;
    }
  }
  return {
    status,
    ok: status >= 200 && status <= 299,
    text: () => body,
    header: (name) => headers[String(name).toLowerCase()] || null
  };
}

test('live Uta-Net search and lyrics fetch (YOASOBI - アイドル, 米津玄師 - Lemon)', () => {
  const searchFn = createRunner(searchCode, syncLiveFetch);
  const lyricsFn = createRunner(lyricsCode, syncLiveFetch);

  // Automatic lookup: YOASOBI - アイドル
  const idolSearch = searchFn({ title: 'アイドル', artist: 'YOASOBI' });
  assert.ok(idolSearch.ok && idolSearch.data.length > 0, 'Should find results for アイドル');
  assert.ok(idolSearch.data.length <= 20, 'Should return at most 20 results');
  const idolFirst = idolSearch.data[0];
  assert.strictEqual(idolFirst.id, '335761');
  assert.strictEqual(idolFirst.title, 'アイドル');
  assert.strictEqual(idolFirst.artist, 'YOASOBI');

  const idolLyr = lyricsFn(idolFirst.id);
  assert.ok(idolLyr.ok && idolLyr.data && idolLyr.data.data, 'Should return lyrics for アイドル');
  assert.strictEqual(idolLyr.data.type, 'txt');
  assert.ok(idolLyr.data.data.includes('無敵の笑顔で荒らすメディア'));
  assert.ok(idolLyr.data.data.includes('\n\n'), 'Should preserve stanza breaks');
  assert.ok(idolLyr.data.data.includes('愛してる'));

  // Automatic lookup: 米津玄師 - Lemon
  const lemonSearch = searchFn({ title: 'Lemon', artist: '米津玄師' });
  assert.ok(lemonSearch.ok && lemonSearch.data.length > 0, 'Should find results for Lemon');
  const lemonFirst = lemonSearch.data[0];
  assert.strictEqual(lemonFirst.title, 'Lemon');
  assert.strictEqual(lemonFirst.artist, '米津玄師');

  const lemonLyr = lyricsFn(lemonFirst.id);
  assert.ok(lemonLyr.ok && lemonLyr.data && lemonLyr.data.data, 'Should return lyrics for Lemon');
  assert.strictEqual(lemonLyr.data.type, 'txt');
  assert.ok(lemonLyr.data.data.includes('夢ならばどれほどよかったでしょう'));
  assert.ok(lemonLyr.data.data.includes('\n\n'), 'Should preserve stanza breaks in Lemon');
});

test('live Uta-Net artist ranking, manual search, and 404 handling', () => {
  const searchFn = createRunner(searchCode, syncLiveFetch);
  const lyricsFn = createRunner(lyricsCode, syncLiveFetch);

  // Artist ranking: 花火 by aiko should beat higher-popularity 花火 by 三代目 J SOUL BROTHERS
  const hanabi = searchFn({ title: '花火', artist: 'aiko' });
  assert.ok(hanabi.ok && hanabi.data.length > 0);
  assert.strictEqual(hanabi.data[0].title, '花火');
  assert.strictEqual(hanabi.data[0].artist, 'aiko');

  // Manual search: "YOASOBI アイドル"
  const manualPair = searchFn({ text: 'YOASOBI アイドル' });
  assert.ok(manualPair.ok && manualPair.data.length > 0);
  assert.strictEqual(manualPair.data[0].id, '335761');
  assert.strictEqual(manualPair.data[0].artist, 'YOASOBI');

  // Manual search: artist-only "YOASOBI"
  const manualArtist = searchFn({ text: 'YOASOBI' });
  assert.ok(manualArtist.ok && manualArtist.data.length > 0);
  assert.strictEqual(manualArtist.data[0].artist, 'YOASOBI');

  // Non-existent search -> empty array, not error
  const emptySearch = searchFn({ text: 'zzzznonexistenttrackxyz12345' });
  assert.strictEqual(emptySearch.ok, true);
  assert.deepStrictEqual(emptySearch.data, []);

  // Non-existent song ID -> null, not error
  const missingLyr = lyricsFn('999999999');
  assert.strictEqual(missingLyr.ok, true);
  assert.strictEqual(missingLyr.data, null);
});

console.log(`\nAll ${n} Uta-Net tests passed successfully!`);
