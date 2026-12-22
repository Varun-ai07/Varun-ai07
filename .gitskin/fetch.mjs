// Fetches the public GitHub data a profile README needs, and caches it.
//
//   node fetch.mjs            use cache if it is younger than 6h
//   node fetch.mjs --refresh  always refetch
//
// No token, no dependencies. Everything here is public data for Varun-ai07.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USER = 'Varun-ai07';
const here = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(here, 'data/github.json');
const COMMITS = path.join(here, 'data/commits.json');
const TTL_MS = 6 * 60 * 60 * 1000;

const refresh = process.argv.includes('--refresh');

// In Actions the default token is in the environment; locally there is none and
// the anonymous 60-per-hour limit is enough for one run.
const TOKEN = process.env.GITHUB_TOKEN || '';
function headers(accept) {
  const h = { 'user-agent': 'profile-readme-generator', accept };
  if (TOKEN) h.authorization = `Bearer ${TOKEN}`;
  return h;
}

async function getJson(url) {
  const res = await fetch(url, { headers: headers('application/vnd.github+json') });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function getText(url, accept) {
  const res = await fetch(url, { headers: headers(accept) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

function xmlText(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// The hero prints the newest commit of each repo. The Atom feed carries it
// without spending an API request: real short sha, real subject, real date.
function firstEntry(xml) {
  const at = xml.indexOf('<entry>');
  if (at < 0) return null;
  const end = xml.indexOf('</entry>', at);
  const entry = xml.slice(at, end < 0 ? xml.length : end);
  const sha = (entry.match(/Grit::Commit\/([0-9a-f]{40})/) || [])[1];
  if (!sha) return null;
  return {
    sha: sha.slice(0, 7),
    title: xmlText((entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''),
    at: ((entry.match(/<updated>([^<]+)<\/updated>/) || [])[1] || '').trim(),
  };
}

async function latestCommits(repos, previous) {
  const out = {};
  for (const repo of repos) {
    const branch = repo.branch || 'main';
    try {
      const xml = await getText(`https://github.com/${USER}/${repo.name}/commits/${branch}.atom`, 'application/atom+xml');
      const entry = firstEntry(xml);
      if (entry) out[repo.name] = { branch, ...entry };
      else if (previous[repo.name]) out[repo.name] = previous[repo.name];
    } catch {
      if (previous[repo.name]) out[repo.name] = previous[repo.name];
    }
  }
  return out;
}

function streaks(days) {
  let best = 0;
  let run = 0;
  let current = 0;
  for (const d of days) {
    if (d.count > 0) {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
  }
  // current streak counts back from today
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if (days[i].count > 0) current += 1;
    else if (i === days.length - 1) continue; // today may still be zero
    else break;
  }
  return { best, current };
}

async function build() {
  let previous = null;
  try {
    previous = JSON.parse(await fs.readFile(CACHE, 'utf8'));
  } catch { /* first run */ }
  const profile = await getJson(`https://api.github.com/users/${USER}`);
  const rawRepos = await getJson(`https://api.github.com/users/${USER}/repos?per_page=100&sort=updated`);

  const repos = rawRepos
    .filter((r) => !r.fork)
    .map((r) => ({
      name: r.name,
      description: r.description || '',
      language: r.language || null,
      branch: r.default_branch || 'main',
      stars: r.stargazers_count,
      forks: r.forks_count,
      topics: r.topics || [],
      size: r.size,
      pushedAt: r.pushed_at,
      url: r.html_url,
      homepage: r.homepage || '',
    }))
    .sort((a, b) => b.stars - a.stars || b.size - a.size);

  // Byte counts per language, for the language bars.
  const bytes = {};
  let languagesComplete = true;
  for (const repo of repos) {
    try {
      const langs = await getJson(`https://api.github.com/repos/${USER}/${repo.name}/languages`);
      for (const [k, v] of Object.entries(langs)) bytes[k] = (bytes[k] || 0) + v;
      repo.langs = Object.entries(langs)
        .sort((a, b) => b[1] - a[1])
        .map(([name, b]) => ({ name, bytes: b }))
        .slice(0, 3);
    } catch {
      // Rate-limited or offline: reuse what the previous cache knew about this
      // repo rather than inventing a byte count from the repo size.
      languagesComplete = false;
      const prev = previous && previous.repos && previous.repos.find((p) => p.name === repo.name);
      if (prev && prev.langs && prev.langs.length) {
        repo.langs = prev.langs;
        for (const l of prev.langs) bytes[l.name] = (bytes[l.name] || 0) + l.bytes;
      } else if (repo.language) {
        bytes[repo.language] = (bytes[repo.language] || 0) + repo.size * 1024;
      }
    }
  }
  const totalBytes = Object.values(bytes).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.entries(bytes)
    .map(([name, b]) => ({ name, bytes: b, pct: (b / totalBytes) * 100 }))
    .sort((a, b) => b.bytes - a.bytes);

  // Contribution calendar from the public mirror (no token needed).
  const cal = await fetch(`https://github-contributions-api.jogruber.de/v4/${USER}?y=last`).then((r) => r.json());
  const days = cal.contributions
    .map((d) => ({ date: d.date, count: d.count, level: d.level }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const { best, current } = streaks(days);

  // Authored PR and issue counts, for the stats card. The search API is the only
  // endpoint that counts them; if it is unavailable the previous numbers stay
  // rather than dropping to zero.
  const prevTotals = (previous && previous.totals) || {};
  let prs = typeof prevTotals.prs === 'number' ? prevTotals.prs : 0;
  let issues = typeof prevTotals.issues === 'number' ? prevTotals.issues : 0;
  try {
    const authored = async (type) => {
      const q = encodeURIComponent(`author:${USER} type:${type}`);
      const res = await getJson(`https://api.github.com/search/issues?q=${q}&per_page=1`);
      return res.total_count;
    };
    [prs, issues] = await Promise.all([authored('pr'), authored('issue')]);
  } catch {
    // keep the previous counts
  }

  const data = {
    fetchedAt: new Date().toISOString(),
    user: USER,
    profile: {
      login: profile.login,
      name: profile.name,
      bio: profile.bio,
      location: profile.location,
      blog: profile.blog,
      followers: profile.followers,
      following: profile.following,
      publicRepos: profile.public_repos,
      createdAt: profile.created_at,
      avatarUrl: profile.avatar_url,
    },
    totals: {
      stars: repos.reduce((a, r) => a + r.stars, 0),
      forks: repos.reduce((a, r) => a + r.forks, 0),
      contributions: days.reduce((a, d) => a + d.count, 0),
      activeDays: days.filter((d) => d.count > 0).length,
      streakCurrent: current,
      streakLongest: best,
      prs,
      issues,
      languagesComplete,
    },
    repos,
    languages,
    days,
  };

  await fs.mkdir(path.dirname(CACHE), { recursive: true });
  await fs.writeFile(CACHE, JSON.stringify(data, null, 2));

  let previousCommits = {};
  try {
    previousCommits = JSON.parse(await fs.readFile(COMMITS, 'utf8'));
  } catch { /* first run */ }
  const latest = await latestCommits(repos, previousCommits);
  await fs.writeFile(COMMITS, JSON.stringify(latest, null, 2));
  console.log(`commits -> ${COMMITS} (${Object.keys(latest).length} repos)`);
  return data;
}

async function main() {
  if (!refresh) {
    try {
      const stat = await fs.stat(CACHE);
      const age = Date.now() - stat.mtimeMs;
      if (age < TTL_MS) {
        const data = JSON.parse(await fs.readFile(CACHE, 'utf8'));
        console.log(`cache hit (${Math.round(age / 60000)} min old) -> ${CACHE}`);
        console.log(`${data.repos.length} repos, ${data.totals.stars} stars, ${data.totals.contributions} contributions`);
        return;
      }
    } catch {
      // no cache yet
    }
  }
  const data = await build();
  console.log(`fetched -> ${CACHE}`);
  console.log(`${data.repos.length} repos, ${data.totals.stars} stars, ${data.totals.contributions} contributions, ` +
    `${data.languages.length} languages, streak ${data.totals.streakCurrent}/${data.totals.streakLongest}`);
  if (!data.totals.languagesComplete) console.log('warning: some language byte counts fell back to repo size');
}

main().catch((err) => {
  console.error('fetch failed:', err.message);
  process.exit(1);
});
