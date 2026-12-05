'use strict';
// Self-test of the subtitle rules in validate_source_output.js.
const { subtitleProblem, detailCountProblem } = require('./validate_source_output');

const flagged = [
  ['Album (12 bài hát)', 'ZingMP3'],
  ['X · Album (n bài hát)'.replace('n', '7'), 'ZingMP3'],
  ['Pop · Album', 'ZingMP3'],
  ['Nghệ sĩ trên ZingMP3', 'ZingMP3'],
  ['Alice · ZingMP3', 'ZingMP3'],
];
const passing = [
  ['Audius Official · 5 bài hát', 'Audius'],
  ['YouTube Music Charts · 3 bài hát', 'YouTube'],
  ['2,7 Tr người theo dõi', 'ZingMP3'],
];
let bad = 0;
for (const [s, src] of flagged) if (!subtitleProblem(s, src)) { console.error(`not flagged: ${s}`); bad++; }
for (const [s, src] of passing) if (subtitleProblem(s, src)) { console.error(`wrongly flagged: ${s}`); bad++; }
for (const s of ['15 bài hát', '1 bài', '7 đài phát']) if (!detailCountProblem(s)) { console.error(`count not flagged: ${s}`); bad++; }
for (const s of ['Ed Sheeran', 'OSAD · 5 bài hát']) if (detailCountProblem(s)) { console.error(`count wrongly flagged: ${s}`); bad++; }
if (bad) process.exit(1);
console.log('ok');
