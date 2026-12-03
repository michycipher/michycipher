const fs = require('node:fs');

const isoDay = date => date.toISOString().slice(0, 10);
const dayNumber = date => Date.parse(date + 'T00:00:00Z') / 86_400_000;
const formatCount = value => value.toLocaleString('en-US');
const formatDay = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric',
});

// Query every year explicitly: an unavailable year must never become a zero.
async function collectYears(graphql, login, now = new Date(), currentCalendar) {
  const metadata = await graphql(`query($login: String!) {
    user(login: $login) { createdAt contributionsCollection { contributionYears } }
  }`, { login });
  const firstYear = new Date(metadata.user.createdAt).getUTCFullYear();
  const currentYear = now.getUTCFullYear();
  if (!Number.isInteger(firstYear) || firstYear > currentYear) {
    throw new Error('Invalid GitHub account creation date');
  }
  const years = new Set(metadata.user.contributionsCollection.contributionYears);
  for (let year = firstYear; year <= currentYear; year++) years.add(year);
  const totals = [];
  for (const year of [...years].sort((a, b) => a - b)) {
    if (!Number.isInteger(year) || year < 1 || year > currentYear) {
      throw new Error('Invalid contribution year');
    }
    const from = `${year}-01-01T00:00:00Z`;
    const to = year === currentYear ? now.toISOString() : `${year}-12-31T23:59:59Z`;
    let calendar = year === currentYear ? currentCalendar : undefined;
    if (!calendar) {
      const data = await graphql(`query($login: String!, $from: DateTime!, $to: DateTime!) {
        user(login: $login) {
          contributionsCollection(from: $from, to: $to) {
            contributionCalendar {
              totalContributions
              weeks { contributionDays { date contributionCount } }
            }
          }
        }
      }`, { login, from, to });
      calendar = data.user.contributionsCollection.contributionCalendar;
    }
    const count = calendar.totalContributions;
    if (!Number.isSafeInteger(count) || count < 0) throw new Error(`Invalid count for ${year}`);
    const days = calendar.weeks.flatMap(week => week.contributionDays)
      .filter(({ date }) => date >= from.slice(0, 10) && date <= to.slice(0, 10));
    if (days.some(({ date, contributionCount }) =>
      !Number.isInteger(dayNumber(date)) || !Number.isSafeInteger(contributionCount) || contributionCount < 0
    ) || new Set(days.map(({ date }) => date)).size !== days.length ||
      days.reduce((sum, day) => sum + day.contributionCount, 0) !== count) {
      throw new Error(`GitHub's daily counts do not match the contribution total for ${year}`);
    }
    totals.push({ year, count, days });
  }
  return totals;
}

function calculateStreaks(days, today) {
  const empty = { length: 0, start: null, end: null };
  let current = empty;
  let longest = empty;
  const activeDates = days.filter(day => day.contributionCount > 0).map(day => day.date).sort();
  for (const date of activeDates) {
    const consecutive = current.end && dayNumber(date) - dayNumber(current.end) === 1;
    current = consecutive
      ? { length: current.length + 1, start: current.start, end: date }
      : { length: 1, start: date, end: date };
    if (current.length > longest.length) longest = current;
  }
  if (!current.end || dayNumber(today) - dayNumber(current.end) > 1) current = empty;
  return { current, longest };
}

function streakRange({ start, end }) {
  if (!start) return '—';
  const label = date => formatDay.format(new Date(date));
  return start === end ? label(start) : `${label(start)} – ${label(end)}`;
}

function renderStreak({ total, current, longest, updated }) {
  const metric = (x, value, label, detail, accent = '#CBD5E1') => `
  <text x="${x}" y="85" fill="#F0F6FC" font-size="27" font-weight="700">${formatCount(value)}</text>
  <text x="${x}" y="135" fill="${accent}" font-size="14" font-weight="600">${label}</text>
  <text x="${x}" y="155" fill="#94A3B8" font-size="12">${detail}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="495" height="195" viewBox="0 0 495 195" role="img" aria-labelledby="title desc">
  <title id="title">GitHub contribution streak</title>
  <desc id="desc">${formatCount(total)} all-time contributions. Current streak: ${current.length} days. Longest streak: ${longest.length} days.</desc>
  <rect x="1" y="1" width="493" height="193" rx="10" fill="#0D1117" stroke="#30363D"/>
  <path d="M165 45v110M330 45v110" stroke="#30363D"/>
  <circle cx="247.5" cy="76" r="37" fill="none" stroke="#8B5CF6" stroke-width="4"/>
  <g font-family="Segoe UI, Ubuntu, sans-serif" text-anchor="middle">
    ${metric(82.5, total, 'Contributions', 'All time')}
    ${metric(247.5, current.length, 'Current streak', streakRange(current), '#22D3EE')}
    ${metric(412.5, longest.length, 'Longest streak', streakRange(longest))}
    <text x="247.5" y="179" fill="#94A3B8" font-size="11">Updated ${updated} UTC</text>
  </g>
</svg>\n`;
}

async function audit({ github, login, now = new Date(), currentCalendar, fileSystem = fs }) {
  const totals = await collectYears(github.graphql.bind(github), login, now, currentCalendar);
  const total = totals.reduce((sum, item) => sum + item.count, 0);
  const { current, longest } = calculateStreaks(totals.flatMap(item => item.days), isoDay(now));
  const updated = now.toISOString().slice(0, 16).replace('T', ' ');
  const report = [
    '# Contributions by year', '',
    `Last verified: ${now.toISOString()}`, '',
    'The health card, streak card and totals use the same GitHub contribution-calendar data. Daily counts are checked against each yearly total before publishing.', '',
    '| Year (UTC) | Contributions |', '| --- | ---: |',
    ...totals.map(({ year, count }) => `| ${year} | ${formatCount(count)} |`),
    `| **All time** | **${formatCount(total)}** |`, '',
    'The current year is year-to-date. These are GitHub contribution-calendar counts, not every commit ever made. Private activity depends on GitHub visibility settings and token access. A missing year or failed API request stops publication instead of silently reducing the total.', '',
  ].join('\n');
  fileSystem.writeFileSync('profile/streak.svg', renderStreak({ total, current, longest, updated }));
  fileSystem.writeFileSync('profile/contributions.md', report);
  return { total, current };
}
module.exports = { collectYears, calculateStreaks, audit };
