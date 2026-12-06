const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collectLanguages, renderLanguages } = require('../scripts/language-card.cjs');

test('combines repository pages and excludes HTML and CSS from the percentages', async () => {
  const calls = [];
  const totals = await collectLanguages(async (query, { cursor }) => {
    assert.match(query, /privacy: PUBLIC, isFork: false/);
    calls.push(cursor);
    const entries = cursor
      ? [['TypeScript', 30], ['Java', 10], ['Vue', 10]]
      : [['TypeScript', 50], ['HTML', 40], ['CSS', 40]];
    const edges = entries.map(([name, size]) => ({ size, node: { name, color: null } }));
    return { user: { repositories: {
      nodes: [{ languages: { edges, pageInfo: { hasNextPage: false } } }],
      pageInfo: { hasNextPage: !cursor, endCursor: cursor ? null : 'next' },
    } } };
  }, 'example');
  assert.deepEqual(calls, [null, 'next']);
  assert.deepEqual(totals.map(({ name, bytes }) => [name, bytes]),
    [['TypeScript', 80], ['Java', 10], ['Vue', 10]]);
  const svg = renderLanguages(totals);
  assert.match(svg, /TypeScript 80\.0%, Java 10\.0%, Vue 10\.0%/);
  assert.equal(svg.match(/text-anchor="end"/g).length, 3);
});

test('keeps Java and Vue visible and accounts for the remaining languages', () => {
  const languages = Array.from({ length: 9 }, (_, index) => ({
    name: `Language ${index + 1}`, color: '#123456', bytes: 100,
  }));
  languages.push({ name: 'Vue', color: '#42B883', bytes: 99 }, { name: 'Java', color: '#B07219', bytes: 1 });
  const svg = renderLanguages(languages);
  assert.match(svg, /Vue 9\.9%, Java 0\.1%, Other 30\.0%/);
  assert.equal(svg.match(/text-anchor="end"/g).length, 9);
});
