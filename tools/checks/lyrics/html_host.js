'use strict';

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

module.exports = Html;
