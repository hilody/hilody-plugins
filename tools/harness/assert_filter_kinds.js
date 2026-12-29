// Every filter declares `kind`, the card its run returns: `expected` is {input: kind},
// `search(input)` the page of one filtered run.
'use strict';
const assert = require('assert');

function assertFilterKinds(expected, search) {
  for (const [filter, kind] of Object.entries(expected)) {
    if (!kind) continue; // a filter of the source's own
    const data = search(filter);
    assert.deepStrictEqual(Object.fromEntries(data.filters.map((f) => [f.input, f.kind])), expected, `${filter}: declared kinds`);
    const cards = data.items && data.items.length ? data.items : data.sections.flatMap((s) => s.items);
    assert.deepStrictEqual([...new Set(cards.map((c) => c.kind))], [kind], `${filter}: cards returned`);
  }
}

module.exports = { assertFilterKinds };
