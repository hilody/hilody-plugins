'use strict';
// Self-test of the subtitle rules in validate_source_output.js.
const { subtitleProblem, detailCountProblem, artworkHostProblem, checkCard } = require('./validate_source_output');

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
  ['120 đài phát', 'Radio Browser'],
  ['Audius Official · 5 bài hát', 'Audius'],
  ['YouTube Music Charts · 3 bài hát', 'YouTube'],
];
const passing = [
  ['2,7 Tr người theo dõi', 'ZingMP3'],
  ['1,2 Tr lượt xem · 2 năm trước', 'YouTube'],
  ['128 kbps · Pop', 'Radio Browser'],
  ['2025', 'YouTube'],
];
let bad = 0;
for (const [s, src] of flagged) if (!subtitleProblem(s, src)) { console.error(`not flagged: ${s}`); bad++; }
for (const [s, src] of passing) if (subtitleProblem(s, src)) { console.error(`wrongly flagged: ${s}`); bad++; }
for (const s of ['15 bài hát', '1 bài', '7 đài phát']) if (!detailCountProblem(s)) { console.error(`count not flagged: ${s}`); bad++; }
for (const s of ['Ed Sheeran', 'OSAD · 5 bài hát']) if (detailCountProblem(s)) { console.error(`count wrongly flagged: ${s}`); bad++; }
const H = ['i.ytimg.com', '*.googlevideo.com'];
for (const u of ['https://i.ytimg.com/a.jpg', 'https://r1.googlevideo.com/x']) if (artworkHostProblem(u, H)) { console.error(`host wrongly flagged: ${u}`); bad++; }
for (const u of ['https://i9.ytimg.com/a.jpg', 'https://a.b.googlevideo.com/x', 'https://googlevideo.com/x']) if (!artworkHostProblem(u, H)) { console.error(`host not flagged: ${u}`); bad++; }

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

if (bad) process.exit(1);
console.log('ok');
