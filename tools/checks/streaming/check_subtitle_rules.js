'use strict';
// Self-test of the subtitle rules in validate_source_output.js.
const { subtitleProblem, detailCountProblem, artistProblem, artworkHostProblem, checkCard, checkFilters, checkGenres } = require('../../harness/validate_source_output');

const flagged = [
  ['Album (12 bài hát)', 'ZingMP3'],
  ['X · Album (n bài hát)'.replace('n', '7'), 'ZingMP3'],
  ['Pop · Album', 'ZingMP3'],
  ['Nghệ sĩ trên ZingMP3', 'ZingMP3'],
  ['Alice · ZingMP3', 'ZingMP3'],
  ['Đĩa đơn', 'YouTube'],
  ['Đĩa nhạc · 2025', 'YouTube'],
  ['Bài hát', 'YouTube'],
  ['15 bài hát', 'Audius'],
  ['120 đài phát', 'Audius'],
  ['Audius Official · 5 bài hát', 'Audius'],
  ['YouTube Music Charts · 3 bài hát', 'YouTube'],
];
const passing = [
  ['2,7 Tr người theo dõi', 'ZingMP3'],
  ['1,2 Tr lượt xem · 2 năm trước', 'YouTube'],
  ['128 kbps · Pop', 'Audius'],
  ['2025', 'YouTube'],
];
let bad = 0;
for (const [s, src] of flagged) if (!subtitleProblem(s, src)) { console.error(`not flagged: ${s}`); bad++; }
for (const [s, src] of passing) if (subtitleProblem(s, src)) { console.error(`wrongly flagged: ${s}`); bad++; }
for (const s of ['15 bài hát', '1 bài', '7 đài phát']) if (!detailCountProblem(s)) { console.error(`count not flagged: ${s}`); bad++; }
for (const s of ['Ed Sheeran', 'OSAD · 5 bài hát']) if (detailCountProblem(s)) { console.error(`count wrongly flagged: ${s}`); bad++; }
for (const u of ['https://i.ytimg.com/a.jpg', 'https://r1.googlevideo.com/x', 'https://i9.ytimg.com/a.jpg',
  'https://a.b.googlevideo.com/x', 'https://googlevideo.com/x', 'http://[::1]:8000/a.jpg', 'https://@site.com/x']) {
  if (artworkHostProblem(u)) { console.error('valid artwork rejected', u); bad++; }
}
for (const u of ['http://8.8.8.8/x', 'https://u@site.com/x', 'https://site.com/a b', 'ftp://site.com/x']) {
  if (!artworkHostProblem(u)) { console.error('invalid artwork accepted', u); bad++; }
}

// checkCard rules: track missing artist, subtitle == artist
const p1 = [];
checkCard({ id: 't1', kind: 'track', title: 'Song' }, 'c1', p1);
if (!p1.some((e) => e.includes('missing artist'))) { console.error('missing artist not flagged'); bad++; }
const p2 = [];
checkCard({ id: 't2', kind: 'track', title: 'Song', artist: 'Sơn Tùng', subtitle: ' sơn tùng ' }, 'c2', p2);
if (!p2.some((e) => e.includes('equals artist'))) { console.error('duplicate subtitle not flagged'); bad++; }
const p3 = [];
checkCard({ id: 'a1', kind: 'album', title: 'Album Name', artist: 'Artist', subtitle: '2025' }, 'c3', p3);
if (p3.length) { console.error('valid album flagged:', p3); bad++; }
const p4 = [];
checkCard({ id: 'ar1', kind: 'artist', title: 'Artist Name', subtitle: '882 N người đăng ký' }, 'c4', p4);
if (p4.length) { console.error('valid artist flagged:', p4); bad++; }

// New rules: subtitle == album, subtitle starting with "và " / ", ", artist == source, invalid plays
const p5 = [];
checkCard({ id: 't5', kind: 'track', title: 'Song', artist: 'Ed Sheeran', album: 'Shape of You', subtitle: 'Shape of You' }, 'c5', p5);
if (!p5.some((e) => e.includes('duplicates album'))) { console.error('album duplicate not flagged'); bad++; }
const p6 = [];
checkCard({ id: 't6', kind: 'track', title: 'Song', artist: 'Ed Sheeran', albums: [{ id: 'a1', title: 'Divide' }], subtitle: '9,6 T lượt phát · Divide' }, 'c6', p6);
if (!p6.some((e) => e.includes('duplicates album'))) { console.error('albums[0] duplicate not flagged'); bad++; }
const p7 = [];
checkCard({ id: 't7', kind: 'track', title: 'Song', artist: 'Shakira', subtitle: 'và 2 người khác · 1,4 T' }, 'c7', p7);
if (!p7.some((e) => e.includes('artist fragment'))) { console.error('"và " prefix not flagged'); bad++; }
const p8 = [];
checkCard({ id: 't8', kind: 'track', title: 'Song', artist: 'Artist', subtitle: ', Other · 2025' }, 'c8', p8);
if (!p8.some((e) => e.includes('artist fragment'))) { console.error('", " prefix not flagged'); bad++; }
const p9 = [];
checkCard({ id: 't9', kind: 'track', title: 'Song', artist: 'Artist', plays: -5 }, 'c9', p9);
if (!p9.some((e) => e.includes('plays'))) { console.error('negative plays not flagged'); bad++; }
const p10 = [];
checkCard({ id: 't10', kind: 'track', title: 'Song', artist: 'Artist', plays: 12.5 }, 'c10', p10);
if (!p10.some((e) => e.includes('plays'))) { console.error('non-integer plays not flagged'); bad++; }
const p11 = [];
checkCard({ id: 't11', kind: 'track', title: 'Song', artist: 'Artist', plays: 1200000 }, 'c11', p11);
if (p11.length) { console.error('valid plays flagged:', p11); bad++; }

// artist == source name (use validateHome/readManifest via a real slug context or checkCard after setting activeSource)
const { validateHome } = require('../../harness/validate_source_output');
validateHome('youtube');
const p12 = [];
checkCard({ id: 't12', kind: 'track', title: 'Song', artist: 'YouTube' }, 'c12', p12);
if (!p12.some((e) => e.includes('equals source name'))) { console.error('artist == source not flagged'); bad++; }

// artist must not look like a count, duration, date, kind word, description, or malformed join
for (const badArtist of [
  '212K', '1.2M', '1,4 T', '3:45', '1:02:15', '1y ago', '2mo ago', '2 năm trước',
  'views', 'lượt xem', '212K views', '1,2 Tr lượt xem', 'Song', 'Video', 'Bài hát',
  'KAROL G,  & rusowsky', 'Ed Sheeran,', 'Ed Sheeran &',
  'The official music video for “The Fate of Ophelia” Visit https://TaylorSwift.com to watch.',
  'Music video by Ed Sheeran performing Shape of You. Stream/download the album here.',
  'EdSheeran for official. thank you for subscribing!',
  'Ed Sheeran Greatest Hits Full Album - Best Songs of Ed Sheeran.',
]) {
  if (!artistProblem(badArtist, 'YouTube')) { console.error(`bad artist not flagged: ${badArtist}`); bad++; }
  const pa = [];
  checkCard({ id: 'ta', kind: 'track', title: 'Divide', artist: badArtist }, 'ca', pa);
  if (!pa.length) { console.error(`checkCard did not flag bad artist: ${badArtist}`); bad++; }
}
for (const okArtist of [
  'Ed Sheeran', 'The Weeknd', '7clouds', '21 Savage', '50 Cent', 'Maroon 5', 'Sơn Tùng M-TP',
  'KAROL G, Judeline & rusowsky', '揽佬SKAI ISYOURGOD & AR劉夫陽',
  'Shreya Ghoshal, Madhura Datar, Ajay Gogavale & Amitabh Bhattacharya',
  'Panic! At The Disco', 'Portugal. The Man', 'Dr. Dre', 'Snoop Dogg ft. Pharrell',
  'HOT Music • Playlists & tops',
]) {
  if (artistProblem(okArtist, 'YouTube')) { console.error(`valid artist wrongly flagged: ${okArtist}`); bad++; }
}
const pDupArt = [];
checkCard({ id: 'td1', kind: 'track', title: 'Song', artist: 'Ed Sheeran & Justin Bieber', subtitle: 'Ed Sheeran · 1y ago' }, 'cd1', pDupArt);
if (!pDupArt.some((e) => e.includes('duplicates artist'))) { console.error('subtitle duplicating artist part not flagged'); bad++; }

// checkFilters rules: non-empty string input, title 1-50 chars, <= 20 filters, no id-only or object input
const f1 = [];
checkFilters([{ id: 'rock', title: 'Rock' }], 'f1', f1);
if (!f1.some((e) => e.includes('non-empty string'))) { console.error('id-only filter not flagged'); bad++; }
const f2 = [];
checkFilters([{ title: 'Stations', input: { filter: 'station' } }], 'f2', f2);
if (!f2.some((e) => e.includes('non-empty string'))) { console.error('object input filter not flagged'); bad++; }
const f3 = [];
checkFilters([{ title: '', input: 'songs' }], 'f3', f3);
if (!f3.some((e) => e.includes('title must be 1 to 50'))) { console.error('empty filter title not flagged'); bad++; }
const f4 = [];
checkFilters([{ title: 'A'.repeat(51), input: 'songs' }], 'f4', f4);
if (!f4.some((e) => e.includes('title must be 1 to 50'))) { console.error('overlong filter title not flagged'); bad++; }
const f5 = [];
const many = Array.from({ length: 21 }, (_, i) => ({ title: 'F' + i, input: 'f' + i }));
checkFilters(many, 'f5', f5);
if (!f5.some((e) => e.includes('limit 20'))) { console.error('>20 filters not flagged'); bad++; }
const f6 = [];
const goodFilters = checkFilters([{ title: 'Songs', input: 'songs' }, { title: 'Albums', input: 'albums' }], 'f6', f6);
if (f6.length || goodFilters.length !== 2) { console.error('valid filters flagged:', f6); bad++; }

// checkGenres rules: genre entry with color is an error; clean shape A passes
const g1 = [];
checkGenres([{ title: 'Pop', group: 'Genres', color: '#ec4899', input: 'pop', script: 'genre.js' }], g1);
if (!g1.some((e) => e.includes('color'))) { console.error('genre with color not flagged'); bad++; }
const g2 = [];
checkGenres([{ title: 'Pop', group: 'Genres', color: null, input: 'pop', script: 'genre.js' }], g2);
if (!g2.some((e) => e.includes('color'))) { console.error('genre with null color not flagged'); bad++; }
const g3 = [];
const goodGenres = checkGenres([{ title: 'Pop', group: 'Genres', input: 'pop', script: 'genre.js' }], g3);
if (g3.length || goodGenres.genres.length !== 1) { console.error('valid genre flagged:', g3); bad++; }

if (bad) process.exit(1);
console.log('ok');

// A filter may declare the card its run returns; another value is a problem.
{
  const assert = require('assert');
  const { checkFilters } = require('../../harness/validate_source_output');
  const problems = [];
  const filters = checkFilters([{ title: 'A', input: 'a', kind: 'song' }, { title: 'B', input: 'b', kind: 'album' }, { title: 'C', input: 'c' }], 'x', problems);
  assert.deepStrictEqual(problems, ['x filter #1 (A): unknown kind "song"']);
  assert.deepStrictEqual(filters.map((f) => f.input), ['b', 'c']);
  console.log('✓ filter kinds are checked');
}
