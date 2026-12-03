const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collectYears, calculateStreaks, audit } = require('../scripts/audit-contributions.cjs');
const now = new Date('2026-10-11T00:30:00Z');
const calendar = (date, contributionCount) => ({
  totalContributions: contributionCount,
  weeks: [{ contributionDays: [{ date, contributionCount }] }],
});
function api(counts, failure) {
  return async (query, variables) => {
    if (!variables.from) return { user: { createdAt: '2019-07-10T12:00:00Z', contributionsCollection: { contributionYears: [2026, 2025, 2019] } } };
    const year = Number(variables.from.slice(0, 4));
    if (year === failure) throw new Error('Year unavailable');
    assert.equal(variables.to, year === 2026 ? now.toISOString() : `${year}-12-31T23:59:59Z`);
    return { user: { contributionsCollection: {
      contributionCalendar: calendar(`${year}-08-01`, counts[year] ?? 0),
    } } };
  };
}
test('includes every year since creation, including zero years', async () => {
  const totals = await collectYears(api({ 2019: 100, 2025: 750, 2026: 702 }), 'example', now);
  assert.deepEqual(totals.map(x => x.year), [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  assert.equal(totals.reduce((sum, year) => sum + year.count, 0), 1552);
});
test('a failed historical year stops publication', async () => {
  let written = false;
  await assert.rejects(audit({ github: { graphql: api({}, 2020) }, login: 'example', now,
    fileSystem: { writeFileSync: () => { written = true; } },
  }), /Year unavailable/);
  assert.equal(written, false);
});
test('publishes the streak and all-time sum from the same snapshot', async () => {
  const contents = {};
  const currentCalendar = calendar('2026-10-10', 702);
  const result = await audit({ github: { graphql: api({ 2025: 850 }, 2026) }, login: 'example',
    now, currentCalendar, fileSystem: { writeFileSync: (path, value) => { contents[path] = value; } },
  });
  assert.equal(result.total, 1552);
  assert.match(contents['profile/streak.svg'], /1,552 all-time contributions\. Current streak: 1 days/);
  assert.match(contents['profile/contributions.md'], /\| \*\*All time\*\* \| \*\*1,552\*\* \|/);
  await assert.rejects(collectYears(api({}), 'example', now, { ...currentCalendar, totalContributions: 703 }),
    /daily counts do not match/);
});
test('streak crosses years, allows today to be in progress and ends after a missed day', () => {
  const days = ['2025-12-31', '2026-01-01', '2026-01-02'].map(date => ({ date, contributionCount: 1 }));
  const { current, longest } = calculateStreaks(days, '2026-01-03');
  assert.deepEqual(current, { length: 3, start: '2025-12-31', end: '2026-01-02' });
  assert.deepEqual(longest, current);
  assert.equal(calculateStreaks(days, '2026-01-04').current.length, 0);
});
test('rejects missing API counts', async () => {
  await assert.rejects(collectYears(api({ 2020: '0' }), 'example', now), /Invalid count/);
});
