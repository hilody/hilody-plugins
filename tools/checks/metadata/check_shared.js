// The block shared by the metadata plugins: every copy is the same, and its
// rules are tested once here. `node tools/checks/metadata/check_shared.js`.
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'metadata');
const MARK = '// ==== Shared by the metadata plugins';
const blocks = fs.readdirSync(DIR).map((slug) => {
  const code = fs.readFileSync(path.join(DIR, slug, 'src', 'song.js'), 'utf8');
  return code.includes(MARK) ? [slug, code.slice(code.indexOf(MARK))] : null;
}).filter(Boolean);

assert.deepStrictEqual(['bugs', 'deezer-info', 'genie-info', 'itunes', 'jiosaavn-info', 'kugou-info', 'lrclib-info', 'melon-info', 'netease-info', 'theaudiodb', 'touhoudb', 'utaitedb', 'vocadb', 'zingmp3-info'].filter((s) => !blocks.some(([slug]) => slug === s)), []);
for (const [slug, block] of blocks) assert.strictEqual(block, blocks[0][1], `${slug}: the shared block differs`);

const { versionOf, ranked } = new Function(`${blocks[0][1]}\nreturn { versionOf, ranked };`)();

// [title, album, other names, note]
const VERSIONS = [
  ['Song (Karaoke)', 'A', '', 'karaoke'], ['Song', 'カラオケ集', '', 'karaoke'], ['Song 伴奏', 'A', '', 'karaoke'],
  ['Song (Off Vocal)', 'A', '', 'karaoke'], ['Song', 'off-vocal', '', 'karaoke'],
  ['Song (Instrumental)', 'A', '', 'instrumental'], ['Song', 'インストゥルメンタル', '', 'instrumental'],
  ['Song (Inst.)', 'A', '', 'instrumental'], ['Song', 'Hòa Tấu Guitar', '', 'instrumental'],
  ['Song', 'Hoà Tấu', '', 'instrumental'], ['Song', 'Nhạc Không Lời', '', 'instrumental'],
  ['Song', 'Nhạc Không Lời'.normalize('NFD'), '', 'instrumental'],
  ['Song (Live)', 'A', '', 'live'], ['Song [Live]', 'A', '', 'live'], ['Song （Live）', 'A', '', 'live'],
  ['Song 【Live】', 'A', '', 'live'], ['Song - Live', 'A', '', 'live'], ['Song ～Live～', 'A', '', 'live'],
  ['Song -Live-', 'A', '', 'live'], ['Song-Live-', 'A', '', 'live'], ['Song', 'A', 'Live', 'live'], ['Song', 'Liveshow Tri Âm', '', 'live'],
  ['Song', '现场．高唱', '', 'live'], ['Song', '現場', '', 'live'], ['Song ライブ', 'A', '', 'live'],
  ['Song', 'ライヴ盤', '', 'live'], ['Song', 'A', '2019演唱会现场版', 'live'], ['Song', 'A', '演唱會', 'live'],
  ['Song', 'A', '演唱会', 'live'], ['Song', 'Live at Wembley', '', 'live'], ['Song', 'Live in Paris', '', 'live'],
  ['Song', 'Live From Here', '', 'live'], ['Song', "THE SHOW' LIVE", '', 'live'], ['Song', 'Band’ Live', '', 'live'],
  ['Song', 'World Tour 2019 Live', '', 'live'], ['Song', 'Live: The Tour', '', 'live'],
  ['Song (Cover)', 'A', '', 'cover'], ['Song', 'A', '翻自 Band', 'cover'], ['Song', 'A', '原唱：Band', 'cover'],
  ['Song', '翻唱集', '', 'cover'],
  ['Song (Remix)', 'A', '', 'remix'], ['Song', 'The Remixes', '', 'remix'], ['Song', 'The Acoustic Album', '', 'acoustic'],
  ['Song - Acoustic', 'A', '', 'acoustic'], ['Song', 'Demos', '', 'demo'], ['Song (Demo)', 'A', '', 'demo'],
  ['Live and Let Die', 'A', '', ''], ['Alive (Alive Mix)', 'Alive', '', ''], ['Cover Me', 'A', '', ''],
  ['ドライブ', 'アライブ', 'ライブラリ', ''], ['Demons', 'Remixed Emotions', '', ''], ['Song', 'A', '电影主题曲', ''],
];
for (const [title, album, more, note] of VERSIONS) {
  assert.strictEqual(versionOf(title, album, more), note, [title, album, more].join(' | '));
}

const song = (id, extra) => ({ id, title: 'Song', artists: ['Band'], version: '', releases: [{ album: 'A' }], ...extra });
const order = (query, ...found) => ranked(found, { title: 'Song', artist: 'Band', ...query }).map((c) => c.id);
const first = (query, match) => order(query, song('other', { title: 'Another' }), song('it', match))[0];

// Each of these is the searched song although written differently.
for (const [query, match] of [
  [{}, {}],
  [{ title: 'Song (feat. X)' }, {}],
  [{}, { title: 'Song [ft Y]' }],
  [{}, { title: 'Song （with Y）' }],
  [{ title: 'Hòa' }, { title: 'Hòa'.normalize('NFD') }],
  [{ title: '!!!' }, { title: '!!!' }],
  [{}, { title: 'SONG!' }],
  [{}, { artists: ['Band & Guest'] }],
  [{}, { artists: ['Guest, Band'] }],
  [{ artist: 'Simon & Garfunkel' }, { artists: ['Simon & Garfunkel'] }],
  [{ artist: '' }, { artists: ['Anyone'] }],
]) {
  assert.strictEqual(first(query, match), 'it', JSON.stringify([query, match]));
}
// "???" is not "!!!".
assert.strictEqual(first({ title: '!!!' }, { title: '???' }), 'other');

// Matching first, then plain takes, then albums that are not compilations, then the source's order.
assert.deepStrictEqual(order({}, song('other', { title: 'X' }), song('live', { version: 'live' }),
  song('various', { releases: [{ album: 'Hits', compilation: true }] }), song('bare', { releases: [] }),
  song('plain'), song('second')), ['plain', 'second', 'various', 'bare', 'live', 'other']);

// A take the searched title names is no note; any other one stays.
for (const [title, album, note] of [['Song (Inst.)', 'A', 'instrumental'], ['Song (ライブ)', 'A', 'live'],
  ['Song - Remix', 'A', 'remix'], ['Song (Acoustic)', 'A', 'acoustic'], ['Song (Demo)', 'A', 'demo']]) {
  const [found] = ranked([song('it', { title, version: versionOf(title, album) })], { title, artist: 'Band' });
  assert.strictEqual(found.version, '', title);
  assert.strictEqual(ranked([song('it', { version: note })], { title: 'Song', artist: 'Band' })[0].version, note);
}
assert.strictEqual(ranked([song('it', { version: 'karaoke' })], { title: 'Song (Live)', artist: '' })[0].version, 'karaoke');

console.log(`check_shared: ${blocks.length} copies, ${VERSIONS.length} note cases passed`);
