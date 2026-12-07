const { writeFileSync } = require('node:fs');

const excluded = new Set(['HTML', 'CSS']);
const featured = new Set(['Java', 'Vue']);
const chartWidth = 364;
const escapeXml = text => text.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[char]);

async function collectLanguages(graphql, login) {
  const totals = new Map();
  let includesPrivateCode = false;
  let cursor = null;
  do {
    const { user } = await graphql(`query($login: String!, $cursor: String) {
      user(login: $login) {
        repositories(first: 25, after: $cursor, isFork: false, ownerAffiliations: [OWNER]) {
          pageInfo { hasNextPage endCursor }
          nodes {
            isPrivate
            languages(first: 100) {
              pageInfo { hasNextPage }
              edges { size node { name color } }
            }
          }
        }
      }
    }`, { login, cursor });
    const { nodes, pageInfo } = user.repositories;
    for (const { isPrivate, languages } of nodes) {
      if (languages.pageInfo.hasNextPage) throw new Error('Incomplete GitHub language data');
      for (const { size, node: { name, color } } of languages.edges) {
        if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid GitHub language size');
        if (excluded.has(name) || size === 0) continue;
        if (isPrivate) includesPrivateCode = true;
        const bytes = (totals.get(name)?.bytes ?? 0) + size;
        totals.set(name, { name, color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#94A3B8', bytes });
      }
    }
    if (!pageInfo.hasNextPage) break;
    if (!pageInfo.endCursor || pageInfo.endCursor === cursor) throw new Error('Missing repository page');
    cursor = pageInfo.endCursor;
  } while (cursor);
  if (!includesPrivateCode) {
    throw new Error('No eligible private language data was returned. Check SUMMARY_GITHUB_TOKEN repository access.');
  }
  return [...totals.values()].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

function renderLanguages(languages) {
  const total = languages.reduce((sum, language) => sum + language.bytes, 0);
  const named = languages.filter(language => featured.has(language.name));
  const remaining = languages.filter(language => !featured.has(language.name));
  const displayed = [...named, ...remaining.slice(0, 8 - named.length)]
    .sort((a, b) => b.bytes - a.bytes);
  const other = total - displayed.reduce((sum, language) => sum + language.bytes, 0);
  if (other > 0) displayed.push({ name: 'Other', color: '#64748B', bytes: other });

  const percentage = bytes => {
    const value = 100 * bytes / total;
    return value < 0.1 ? '<0.1%' : `${value.toFixed(1)}%`;
  };
  const height = 96 + displayed.length * 28;
  const description = displayed.map(({ name, bytes }) => `${name} ${percentage(bytes)}`).join(', ');
  let x = 18;
  const segments = displayed.map(({ color, bytes }) => {
    const width = chartWidth * bytes / total;
    const segment = `<rect x="${x.toFixed(3)}" y="46" width="${width.toFixed(3)}" height="8" fill="${color}"/>`;
    x += width;
    return segment;
  });
  const rows = displayed.map(({ name, color, bytes }, index) => {
    const y = 78 + index * 28;
    return `  <circle cx="24" cy="${y - 5}" r="5" fill="${color}"/>
  <text x="38" y="${y}" fill="#E6EDF3">${escapeXml(name)}</text>
  <text x="382" y="${y}" text-anchor="end" fill="#F0F6FC" font-weight="600">${escapeXml(percentage(bytes))}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${height}" viewBox="0 0 400 ${height}" role="img" aria-labelledby="title desc">
  <title id="title">Most Used Languages</title>
  <desc id="desc">Share of GitHub-detected code by bytes in accessible owned public and private non-fork repositories, excluding HTML and CSS. ${escapeXml(description)}</desc>
  <rect x="1" y="1" width="398" height="${height - 2}" rx="10" fill="#0D1117" stroke="#30363D"/>
  <defs><clipPath id="bar"><rect x="18" y="46" width="${chartWidth}" height="8" rx="4"/></clipPath></defs>
  <g clip-path="url(#bar)">${segments.join('')}</g>
  <g font-family="Segoe UI, Ubuntu, sans-serif" font-size="16">
    <text x="18" y="30" font-size="20" font-weight="600" fill="#A78BFA">Most Used Languages</text>
${rows.join('\n')}
    <text x="18" y="${height - 13}" font-size="13" fill="#94A3B8">Share of code across public and private repositories</text>
  </g>
</svg>\n`;
}

async function generateLanguageCard(github, login) {
  const languages = await collectLanguages(github.graphql.bind(github), login);
  writeFileSync('profile/most-used-languages.svg', renderLanguages(languages));
}

module.exports = { collectLanguages, renderLanguages, generateLanguageCard };
