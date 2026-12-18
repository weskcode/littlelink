#!/usr/bin/env node
// Refreshes the inline GitHub contribution heatmap inside index.html from GitHub's GraphQL API.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const USER = 'weskcode';
const MAX_WEEKS = 20;
const MIN_ACTIVE_WEEK = 20;
const INDEX_PATH = resolve(process.cwd(), 'index.html');

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}`;

const LEVEL_MAP = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

async function fetchCalendar() {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'weskcode-littlelink-heatmap',
      },
      body: JSON.stringify({ query: QUERY, variables: { login: USER } }),
    });
    if (!res.ok) throw new Error(`GitHub GraphQL error: ${res.status} ${await res.text()}`);
    const json = await res.json();
    if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join('; '));
    return json.data.user.contributionsCollection.contributionCalendar;
  }
  const raw = execFileSync(
    'gh',
    ['api', 'graphql', '-f', `query=${QUERY}`, '-f', `login=${USER}`],
    { encoding: 'utf8' }
  );
  return JSON.parse(raw).data.user.contributionsCollection.contributionCalendar;
}

function buildHeatmapMarkup(cal) {
  let weeks = cal.weeks.slice(-MAX_WEEKS);
  // Trim leading quiet weeks so the heatmap begins right where heavy activity starts.
  const firstActive = weeks.findIndex(
    (w) => w.contributionDays.reduce((sum, d) => sum + d.contributionCount, 0) >= MIN_ACTIVE_WEEK
  );
  if (firstActive > 0) weeks = weeks.slice(firstActive);
  const cols = weeks.length;
  const total = cal.totalContributions.toLocaleString('en-US');
  const cell = 12;
  const gap = 3.5;
  const step = cell + gap;
  const w = (cols * cell + (cols - 1) * gap).toFixed(1).replace(/\.0$/, '');
  const h = (7 * cell + 6 * gap).toFixed(1).replace(/\.0$/, '');

  const rects = [];
  weeks.forEach((week, col) => {
    const x = (col * step).toFixed(1).replace(/\.0$/, '');
    week.contributionDays.forEach((day, row) => {
      const y = (row * step).toFixed(1).replace(/\.0$/, '');
      const lvl = LEVEL_MAP[day.contributionLevel] ?? 0;
      rects.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.8" class="hm-${lvl}"/>`);
    });
  });

  return [
    `<a class="glass widget heatmap" href="https://github.com/${USER}" target="_blank" rel="noopener" aria-label="GitHub activity for ${USER}: ${total} contributions in the last year">`,
    `      <div class="heatmap__inner">`,
    `        <div class="heatmap__head">`,
    `          <span class="heatmap__user"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>${USER}</span>`,
    `          <span class="heatmap__total">${total} contributions</span>`,
    `        </div>`,
    `        <svg class="heatmap__grid" viewBox="0 0 ${w} ${h}" role="img" aria-hidden="true">${rects.join('')}</svg>`,
    `      </div>`,
    `    </a>`,
  ].join('\n');
}

const cal = await fetchCalendar();
const html = readFileSync(INDEX_PATH, 'utf8');
const start = '<!-- heatmap:start -->';
const end = '<!-- heatmap:end -->';
const si = html.indexOf(start);
const ei = html.indexOf(end);
if (si === -1 || ei === -1 || ei < si) {
  throw new Error('Could not find <!-- heatmap:start --> ... <!-- heatmap:end --> markers in index.html');
}
const updated = `${html.slice(0, si + start.length)}\n    ${buildHeatmapMarkup(cal)}\n    ${html.slice(ei)}`;
if (updated !== html) {
  writeFileSync(INDEX_PATH, updated);
  console.log(`Updated heatmap: ${cal.totalContributions} total contributions across active window.`);
} else {
  console.log('Heatmap already up to date.');
}
