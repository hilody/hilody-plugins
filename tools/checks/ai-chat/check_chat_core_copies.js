// Ensures every plugin copy of `openai_core.js` is byte-identical to the
// canonical copy in `src/ai-chat/openai-compatible-chat/src/openai_core.js`.
//   node tools/checks/ai-chat/check_chat_core_copies.js   -> prints `ok`
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const AI_CHAT_DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-chat');
const CANONICAL = path.join(AI_CHAT_DIR, 'openai-compatible-chat', 'src', 'openai_core.js');
const EXPECTED_COPIES = ['deepseek-chat', 'glm-chat', 'grok-chat', 'kimi-chat', 'mistral-chat', 'qwen-chat'];

const canonicalBytes = fs.readFileSync(CANONICAL);
const found = [];

for (const entry of fs.readdirSync(AI_CHAT_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === 'openai-compatible-chat') continue;
  const candidate = path.join(AI_CHAT_DIR, entry.name, 'src', 'openai_core.js');
  if (!fs.existsSync(candidate)) continue;
  found.push(entry.name);
  const bytes = fs.readFileSync(candidate);
  assert.ok(
    bytes.equals(canonicalBytes),
    entry.name + '/src/openai_core.js differs from openai-compatible-chat/src/openai_core.js'
  );
}

for (const slug of EXPECTED_COPIES) {
  assert.ok(found.includes(slug), 'expected openai_core.js copy in ' + slug);
}

console.log('ok (' + found.length + ' core copies match)');
