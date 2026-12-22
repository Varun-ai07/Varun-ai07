// Profile README section renderer.
//
//   node render.mjs                  writes out/*.svg + README.preview.md (relative paths)
//   node render.mjs --base <url>     writes README.md with that base for the images
//   node render.mjs --out-dir d --md-out f
//
// One SVG per section, fixed 860px content width, light and dark variants.
// Design language: the contribution square is the only visual primitive. White
// page, green accent, hairlines and type carry the structure instead of boxes.
// No external fonts, no scripts. Motion is SMIL + CSS inside the SVG and stops
// under prefers-reduced-motion.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const W = 860;

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i > -1 ? args[i + 1] : undefined;
};
const baseArg = args.indexOf('--base');
const BASE = baseArg > -1 ? args[baseArg + 1] : './out';

const data = JSON.parse(await fs.readFile(path.join(here, 'data/github.json'), 'utf8'));
const commits = await (async () => {
  try {
    return JSON.parse(await fs.readFile(path.join(here, 'data/commits.json'), 'utf8'));
  } catch {
    return {};
  }
})();

// The hero symbol: his own line art, embedded as a data URI so each SVG stays
// self-contained. GitHub's image proxy will not let an <img>-loaded SVG fetch
// anything external, so the bytes have to travel inside the file. It is
// contained and centred, never cropped or stretched, and it never touches a
// quantiser.
const SYMBOL = await loadSymbol();

async function loadSymbol() {
  for (const name of ['symbol.png', 'symbol.jpg', 'symbol.jpeg', 'symbol.webp']) {
    try {
      const buf = await fs.readFile(path.join(here, 'data', name));
      const ext = name.split('.').pop().toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      console.log(`symbol: ${name} (${(buf.length / 1024).toFixed(0)} KB, embedded)`);
      return { uri: `data:${mime};base64,${buf.toString('base64')}`, name, bytes: buf.length };
    } catch { /* next candidate */ }
  }
  console.log('symbol: no data/symbol.* found, drawing the marked placeholder');
  return null;
}

// ---------- palettes ----------
const P = {
  light: {
    bg: '#FFFFFF',
    ink: '#1F2328',
    muted: '#57606A',
    faint: '#8C959F',
    hair: '#D8DEE4',
    rule: '#EAEEF2',
    accent: '#1A7F37',
    panel: '#000000',
    sq: ['#EBEDF0', '#9BE9A8', '#40C463', '#30A14E', '#216E39'],
  },
  dark: {
    bg: '#0D1117',
    ink: '#E6EDF3',
    muted: '#8B949E',
    faint: '#6E7681',
    hair: '#30363D',
    rule: '#21262D',
    accent: '#3FB950',
    panel: '#000000',
    sq: ['#161B22', '#0E4429', '#006D32', '#26A641', '#39D353'],
  },
};

const MONO = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const t = (x, y, str, o = {}) => `<text x="${x}" y="${y}" font-family="${o.mono ? MONO : SANS}" font-size="${o.size || 13}" fill="${o.fill || p0.ink}" font-weight="${o.weight || 400}" letter-spacing="${o.ls || 0}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.cls ? ` class="${o.cls}"` : ''}${o.opacity ? ` opacity="${o.opacity}"` : ''}>${esc(str)}</text>`;

let p0 = P.light;

const sq = (x, y, s, fill, o = {}) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${o.rx ?? 2}" fill="${fill}"${o.opacity ? ` opacity="${o.opacity}"` : ''}/>`;

const rule = (x, y, w, p) => `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${p.hair}"/>`;

function svg(w, h, body, p) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" role="img">
<style>
  .in{animation:in .7s cubic-bezier(.2,.7,.2,1) both}
  @keyframes in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
  .blink{animation:blink 2.4s ease-in-out infinite}
  @keyframes blink{0%,100%{opacity:1}50%{opacity:.35}}
  @media (prefers-reduced-motion: reduce){*{animation:none!important}}
</style>
<rect width="${w}" height="${h}" fill="${p.bg}"/>
${body}
</svg>`;
}

function truncate(s, n) {
  if (!s) return '';
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > n * 0.6 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}

// Emoji and pictographs have no glyph in the system font stack inside an SVG,
// so they render as tofu boxes. Strip them from repo copy before it is drawn.
function clean(text) {
  return String(text || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function clamp(text, perLine, maxLines) {
  const words = clean(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i += 1) {
    const candidate = line ? `${line} ${words[i]}` : words[i];
    if (candidate.length <= perLine) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = words[i];
    if (lines.length === maxLines) {
      lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, perLine - 1).trimEnd()}…`;
      return lines;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, perLine - 1).trimEnd()}…`;
  }
  return lines.slice(0, maxLines);
}

// ---------- featured work ----------
const FEATURED = [
  'COVENANT', 'QuantaBO', 'WARDEN', 'RareLink',
  'SkillLock', 'brain-tumor-ai', 'Proof-Of-Consent', 'doc-crawl-ai-agent',
];
const byName = new Map(data.repos.map((r) => [r.name.toLowerCase(), r]));
const featured = FEATURED.map((n) => byName.get(n.toLowerCase())).filter(Boolean);
const missing = FEATURED.filter((n) => !byName.has(n.toLowerCase()));
if (missing.length) console.warn(`featured repos not in the API data: ${missing.join(', ')}`);

const langsOf = (repo) => (repo.langs && repo.langs.length ? repo.langs : [{ name: repo.language || 'Code' }])
  .slice(0, 2)
  .map((l) => l.name)
  .join('  ·  ');

// ---------- hero ----------
// Two bands. The name is set in the contribution grid itself: five-by-seven
// letterforms filled with his own real days. Below it the portrait slot is a
// square mosaic with the symbol untouched inside it, beside a commit graph
// drawn in lanes with the real short hashes and commit subjects.
const GLYPHS = {
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  A: ['00100', '01010', '10001', '10001', '11111', '10001', '10001'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
};

// The name is set in the same five-by-seven grid module as the contribution
// squares, at the same weight, so it obeys the one rule the page rests on.
// `advance` is the column step between letters and `wordGap` the step the
// space takes; both default to the old, roomier setting. Returns the drawn
// tiles plus the width they actually cover, so the caller can centre the name.
function wordmark(p, y0, pitch, gap, advance = 7, wordGap = 4) {
  const cell = pitch - gap;
  let col = 0;
  let width = 0;
  const out = [];
  for (const ch of 'VARUN P') {
    if (ch === ' ') {
      col += wordGap;
      continue;
    }
    GLYPHS[ch].forEach((row, r) => {
      for (let c = 0; c < row.length; c += 1) {
        if (row[c] !== '1') continue;
        const x = (col + c) * pitch;
        width = Math.max(width, x + cell);
        out.push(sq(x, y0 + r * pitch, cell, p.sq[4], { rx: 1.5 }));
      }
    });
    col += advance;
  }
  return { svg: out.join('\n'), width };
}

function hero(p) {
  const w = W;
  const gap = 3.4;
  const pitch = (w + gap) / 42;
  const markH = 7 * pitch - gap;
  // Headroom above the wordmark. The mark's first row of tiles used to sit at
  // y=0, so where the SVG is its own block with no padding around it (GitHub's
  // README, an <img> in any page) the top of every letter was the top edge of
  // the picture and read as sliced. The frame now starts lower by this much and
  // everything inside it keeps its exact spacing.
  const top = 40;
  const frameY = 210 + top;
  const h = 500 + top;

  // Horizontal air. The name used to run past the right edge: five letters at a
  // two-column step plus a four-column word space need more columns than the
  // frame has, so the P was clipped. The tiles keep the size the grid gives
  // them; the letters step by one column and the word by three, and the result
  // is centred, which puts the same air either side as there is above.
  const mark = wordmark(p, top, pitch, gap, 6, 3);
  const markX = (w - mark.width) / 2;

  // Portrait slot. The container has no edge: a black disc whose rim fades into
  // the same mosaic field the page is built from. Measured on the artwork itself,
  // the brightest pixels sit at 0.808 of the half-width, so the disc radius below
  // clears every orbit marker with margin and the fade starts beyond the outermost.
  // The field behind the symbol is not a rectangle and not a rounded box. It is
  // one organism: a body just large enough to hold the feathered disc, four arms
  // of different lengths pushing out diagonally into the corners, and a value
  // noise field that breaks the growth edge into single tiles so the boundary
  // thins out and drops away instead of stopping on a line. Deterministic.
  const cell = 18;
  const mgap = 2;
  const mpitch = cell + mgap;
  const nCols = 16;
  const nRows = 15;
  const fieldY = frameY;
  const cx = (nCols * mpitch - mgap) / 2;
  const cy = fieldY + (nRows * mpitch - mgap) / 2;
  const hash2 = (i, j) => { let h = (i * 374761393 + j * 668265263) >>> 0; h = ((h ^ (h >>> 13)) * 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const smooth2 = (t) => t * t * (3 - 2 * t);
  const noise2 = (x, y, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = smooth2(x - xi), yf = smooth2(y - yi);
    const v = (i, j) => hash2(i + seed * 97, j + seed * 31);
    const a = v(xi, yi), b = v(xi + 1, yi), c2 = v(xi, yi + 1), d2 = v(xi + 1, yi + 1);
    return (a * (1 - xf) + b * xf) * (1 - yf) + (c2 * (1 - xf) + d2 * xf) * yf;
  };
  const wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  // Body: an irregular glyph, not a box and not a circle. Eight vertices at odd
  // angles with radii between 118 and 166, joined by straight edges, so the
  // silhouette has real concavities and reads as drawn rather than grown. The
  // fringe is where it breaks down: tiles just outside the edge appear or not by
  // a fixed hash and lighten as they go, so it never stops on a line.
  const verts = [
    [0.00, 132], [0.62, 166], [1.31, 118], [2.10, 150],
    [2.79, 126], [3.49, 154], [4.28, 120], [5.24, 156],
  ].map(([a, r]) => [Math.cos(a) * r, Math.sin(a) * r]);
  const insidePoly = (x, y) => {
    let c = false;
    for (let i = 0, j = verts.length - 1; i < verts.length; j = i, i += 1) {
      const [xi, yi] = verts[i];
      const [xj, yj] = verts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const edgeDist = (x, y) => {
    let best = 1e9;
    for (let i = 0, j = verts.length - 1; i < verts.length; j = i, i += 1) {
      const [xi, yi] = verts[i];
      const [xj, yj] = verts[j];
      const vx = xj - xi;
      const vy = yj - yi;
      const t = Math.max(0, Math.min(1, ((x - xi) * vx + (y - yi) * vy) / (vx * vx + vy * vy)));
      const dd = Math.hypot(x - (xi + vx * t), y - (yi + vy * t));
      if (dd < best) best = dd;
    }
    return best;
  };
  const tiles = [];
  for (let r = 0; r < nRows; r += 1) {
    for (let c = 0; c < nCols; c += 1) {
      const x = c * mpitch + cell / 2;
      const y = fieldY + r * mpitch + cell / 2;
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      const th = Math.atan2(dy, dx);
      const h = hash2(r, c);
      const nz = noise2(x / 26, y / 26, 0) * 0.6 + noise2(x / 13, y / 13, 3) * 0.4;
      const inset = insidePoly(dx, dy);
      const ed = edgeDist(dx, dy);
      const x0 = c * mpitch;
      const y0 = fieldY + r * mpitch;
      if (!inset) {
        // fringe: a sparse ring of single tiles just outside the drawn edge
        if (ed < 16 && h < 0.42 - ed * 0.012) tiles.push(sq(x0, y0, cell, p.sq[1]));
        continue;
      }
      if (ed < 10 && h < 0.18 + nz * 0.2) continue; // the edge itself is broken up
      const e = Math.min(1, ed / 46);
      const level = Math.max(1, Math.min(4, 1 + Math.round(3 * e * (0.62 + 0.38 * h))));
      tiles.push(sq(x0, y0, cell, p.sq[level]));
    }
  }

  const art = 172;
  const discR = 96;
  const fadeFrom = 0.9 * discR;

  // Smoothstep falloff rather than a straight ramp: a linear alpha edge reads as
  // a ring, this one leaves no line at all.
  const stops = [];
  const steps = 10;
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const a = 1 - u * u * (3 - 2 * u);
    stops.push({ offset: ((fadeFrom + (discR - fadeFrom) * u) / discR).toFixed(4), a: a.toFixed(4) });
  }
  const grad = (id, color) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${discR}">${
    stops.map((s) => `<stop offset="${s.offset}" stop-color="${color}" stop-opacity="${s.a}"/>`).join('')
  }</radialGradient>`;

  // commit graph: six real commits across three lanes, newest first
  const graphRepos = featured.slice(0, 6).map((repo, i) => ({
    repo,
    lane: i % 3,
    at: String((commits[repo.name] || {}).at || ''),
  })).sort((a, b) => b.at.localeCompare(a.at));
  const rowH = 22;
  const gy0 = 348 + top;
  const COL = 324;
  const laneX = [COL + 8, COL + 32, COL + 56];
  const spans = new Map();
  graphRepos.forEach((g, i) => {
    const s = spans.get(g.lane) || { first: i, last: i };
    s.last = i;
    spans.set(g.lane, s);
  });
  const stroke = `stroke="${p.faint}" stroke-width="1.3" fill="none"`;
  const graph = [];
  const bottom = gy0 + graphRepos.length * rowH - rowH / 2;
  for (const [lane, s] of [...spans].sort((a, b) => a[0] - b[0])) {
    const x = laneX[lane];
    const yTop = gy0 - 6;
    const yBot = gy0 + s.last * rowH + rowH / 2;
    graph.push(`<path d="M${x},${yTop} L${x},${yBot}" ${stroke}/>`);
    if (lane > 0) {
      // the branch folds back into the trunk below its last commit
      graph.push(`<path d="M${x},${yBot} C${x},${yBot + 12} ${laneX[0] + 8},${yBot + 12} ${laneX[0]},${yBot + 12}" ${stroke}/>`);
    } else {
      graph.push(`<path d="M${x},${yBot} L${x},${bottom + 8}" ${stroke}/>`);
    }
  }
  const graphRows = graphRepos.map((g, i) => {
    const c = commits[g.repo.name] || {};
    const mid = gy0 + i * rowH + rowH / 2;
    return [
      sq(laneX[g.lane] - 4, mid - 4, 8, p.accent, { rx: 1.5 }),
      t(COL + 80, mid + 4, c.sha || '-------', { size: 10.5, mono: true, fill: p.accent }),
      t(COL + 136, mid + 4, g.repo.name, { size: 10.5, mono: true, fill: p.ink }),
      t(COL + 232, mid + 4, truncate(clean(c.title || g.repo.description), 56), { size: 10.5, fill: p.muted }),
    ].join('\n');
  });

  const body = [
    `<g transform="translate(${markX.toFixed(2)} 0)">${mark.svg}</g>`,
    rule(0, top + markH + 22, w, p),

    ...tiles,
    `<defs>${grad('rimFill', '#000000')}${grad('rimMask', '#FFFFFF')}<mask id="rimCut" maskUnits="userSpaceOnUse" x="${cx - discR}" y="${cy - discR}" width="${discR * 2}" height="${discR * 2}"><rect x="${cx - discR}" y="${cy - discR}" width="${discR * 2}" height="${discR * 2}" fill="url(#rimMask)"/></mask></defs>`,
    `<circle cx="${cx}" cy="${cy}" r="${discR}" fill="url(#rimFill)"/>`,
    SYMBOL
      ? `<image x="${cx - art / 2}" y="${cy - art / 2}" width="${art}" height="${art}" preserveAspectRatio="xMidYMid meet" href="${SYMBOL.uri}" mask="url(#rimCut)"/>`
      : [
        `<circle cx="${cx}" cy="${cy}" r="${discR - 10}" fill="none" stroke="#8C959F" stroke-dasharray="5 6"/>`,
        t(cx, cy - 2, 'SYMBOL SLOT', { size: 10, mono: true, fill: '#8C959F', ls: 2.2, anchor: 'middle' }),
        t(cx, cy + 14, '1:1 · AWAITING FILE', { size: 8, mono: true, fill: '#6E7681', ls: 1.2, anchor: 'middle' }),
      ].join('\n'),

    // right column
    sq(324, frameY + 8, 8, p.accent),
    t(340, frameY + 16, 'PROFILE', { size: 10, mono: true, fill: p.ink, ls: 2 }),
    t(340 + 58, frameY + 16, '·  LIVE SIGNAL', { size: 10, mono: true, fill: p.faint, ls: 1.6 }),
    t(324, frameY + 62, 'AI Architect · Quantum Computing Researcher · Web3 Developer', { size: 16, fill: p.ink, cls: 'in' }),
    t(324, frameY + 86, 'B.Tech AI & Data Science · Anna University Coimbatore · CTO, Corven Labs', { size: 10.5, mono: true, fill: p.faint }),
    t(324, frameY + 122, 'LATEST COMMITS', { size: 9, mono: true, fill: p.faint, ls: 1.8 }),
    ...graph,
    ...graphRows,
  ].join('\n');

  return svg(w, h, body, p);
}

// ---------- stats ----------
// Square-stack bars: one square per unit, on a shared track, number on the right.
function stats(p) {
  const w = W;
  const h = 168;
  const rows = [
    { label: 'REPOSITORIES', value: data.repos.length, unit: 1, note: 'public, non-fork' },
    { label: 'STARS EARNED', value: data.totals.stars, unit: 1, note: 'across all repos' },
    { label: 'CONTRIBUTIONS', value: data.totals.contributions, unit: 25, note: 'last 12 months, one square = 25' },
    { label: 'LONGEST STREAK', value: data.totals.streakLongest, unit: 1, note: 'days, current ' + data.totals.streakCurrent },
  ];
  const trackX = 260;
  const cell = 11;
  const gap = 3;
  const maxSquares = Math.floor((w - trackX - 72) / (cell + gap));

  const body = [
    rule(0, 0, w, p),
    t(0, 24, 'THE NUMBERS', { size: 10, mono: true, fill: p.faint, ls: 1.8 }),
    ...rows.flatMap((row, i) => {
      const y = 46 + i * 30;
      const count = Math.min(maxSquares, Math.max(row.value ? 1 : 0, Math.round(row.value / row.unit)));
      return [
        t(0, y + 8, row.label, { size: 10, mono: true, fill: p.muted, ls: 1.2 }),
        t(0, y + 22, row.note, { size: 9, mono: true, fill: p.faint }),
        ...Array.from({ length: count }, (_, k) => sq(trackX + k * (cell + gap), y, cell, p.sq[3])),
        t(w, y + 12, String(row.value), { size: 17, mono: true, fill: p.ink, anchor: 'end' }),
      ];
    }),
    rule(0, h - 1, w, p),
  ].join('\n');

  return svg(w, h, body, p);
}

// ---------- about strip ----------
function aboutStrip(p) {
  const w = W;
  const h = 150;
  const gap = 30;
  const colW = (w - gap * 2) / 3;
  const cols = [
    {
      title: 'AI / MACHINE LEARNING',
      tech: 'PyTorch · TensorFlow · LLMs · RAG',
      lines: [
        'Retrieval over crawled docs with citations, and a',
        'CNN + Vision Transformer that explains its own MRI',
        'classifications with Grad-CAM.',
      ],
    },
    {
      title: 'QUANTUM COMPUTING',
      tech: 'Qiskit · PennyLane · GNN optimisation',
      lines: [
        'Graph neural networks and Bayesian optimisation',
        'search for smaller equivalent circuits, with the',
        'fidelity checked in Qiskit.',
      ],
    },
    {
      title: 'WEB3 / ON-CHAIN',
      tech: 'Solidity · Hardhat · EVM · Circom ZK',
      lines: [
        'Escrow that pays an agent only on a signed verdict,',
        'with Circom capability proofs and verifier',
        'contracts on Base Sepolia.',
      ],
    },
  ];

  const body = [
    rule(0, 0, w, p),
    t(0, 24, 'WHAT I WORK IN', { size: 10, mono: true, fill: p.faint, ls: 1.8 }),
    ...cols.flatMap((c, i) => {
      const x = i * (colW + gap);
      return [
        sq(x, 44, 8, p.accent),
        t(x + 16, 52, c.title, { size: 10, mono: true, fill: p.ink, ls: 1.4 }),
        t(x, 76, c.tech, { size: 10.5, mono: true, fill: p.accent }),
        ...c.lines.map((line, j) => t(x, 102 + j * 17, line, { size: 11, fill: p.muted })),
      ];
    }),
    rule(0, h - 1, w, p),
  ].join('\n');

  return svg(w, h, body, p);
}

// ---------- contribution grid ----------
function gridSection(p) {
  const w = W;
  const h = 212;
  const cell = 14;
  const gap = 2.1;
  const days = data.days;
  const start = new Date(days[0].date);
  const pad = start.getDay();
  const cells = [];
  for (let i = 0; i < pad; i += 1) cells.push(null);
  cells.push(...days);
  const weeks = Math.ceil(cells.length / 7);
  const gx = 0;
  const gy = 62;

  const rects = [];
  for (let wI = 0; wI < weeks; wI += 1) {
    for (let d = 0; d < 7; d += 1) {
      const day = cells[wI * 7 + d];
      if (!day) continue;
      const x = gx + wI * (cell + gap);
      const y = gy + d * (cell + gap);
      rects.push(sq(x, y, cell, p.sq[Math.min(4, day.level)], { rx: 2.5 }));
    }
  }

  const months = [];
  cells.forEach((day, i) => {
    if (!day) return;
    const wI = Math.floor(i / 7);
    months.push([wI, new Date(`${day.date}T00:00:00`).toLocaleString('en-US', { month: 'short' }).toUpperCase()]);
  });
  const monthLabels = months
    .filter(([wI], i) => i === 0 || wI - months[i - 1][0] >= 3)
    .map(([wI, label]) => t(gx + wI * (cell + gap), gy - 12, label, { size: 9, mono: true, fill: p.faint, ls: 1.2 }))
    .join('\n');

  const legend = [0, 1, 2, 3, 4]
    .map((l, i) => sq(w - 160 + i * 15, h - 30, 11, p.sq[l], { rx: 2.5 }))
    .join('');

  const body = [
    rule(0, 0, w, p),
    t(0, 24, 'CONTRIBUTION GRID · LAST 12 MONTHS', { size: 10, mono: true, fill: p.faint, ls: 1.8 }),
    t(w, 24, `${data.totals.contributions} contributions · ${data.totals.activeDays} active days`, { size: 10, mono: true, fill: p.faint, anchor: 'end' }),
    monthLabels,
    ...rects,
    t(w - 200, h - 21, 'LESS', { size: 8, mono: true, fill: p.faint, ls: 1.2, anchor: 'end' }),
    legend,
    t(w, h - 21, 'MORE', { size: 8, mono: true, fill: p.faint, ls: 1.2, anchor: 'end' }),
    t(0, h - 21, `LONGEST ${data.totals.streakLongest} DAYS · CURRENT ${data.totals.streakCurrent} DAY`, { size: 9.5, mono: true, fill: p.muted, ls: 1.2 }),
    rule(0, h - 1, w, p),
  ].join('\n');

  return svg(w, h, body, p);
}

// ---------- project cell ----------
function projectCard(repo, index, p) {
  const w = 420;
  const h = 152;
  const body = [
    rule(0, 0, w, p),
    sq(0, 22, 8, p.accent),
    t(16, 30, String(index + 1).padStart(2, '0'), { size: 10, mono: true, fill: p.faint, ls: 1.4 }),
    t(0, 62, repo.name, { size: 17, weight: 600, fill: p.ink }),
    ...clamp(repo.description, 52, 3).map((line, i) => t(0, 82 + i * 16, line, { size: 11.5, fill: p.muted })),
    t(0, h - 12, langsOf(repo), { size: 10, mono: true, fill: p.muted }),
    repo.stars ? t(w, h - 12, `★ ${repo.stars}`, { size: 10, mono: true, fill: p.faint, anchor: 'end' }) : '',
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- languages ----------
// A matrix, not a bar chart: the shares are laid out as blocks of squares that
// tile the full grid, so each language's area is its share of the bytes. The
// number beside it is the real percentage.
function langs(p) {
  const w = W;
  const rowsN = 10;
  const cell = 9;
  const gap = 2;
  const pitch = cell + gap;
  const matrixW = 600;
  const total = rowsN * 100;   // one hundred columns' worth of cells, in hundredths
  const top = data.languages.slice(0, 6);
  const rest = data.languages.slice(6);
  const restPct = rest.reduce((a, l) => a + l.pct, 0);
  const items = [...top, { name: `${rest.length} more`, pct: restPct }];
  const shades = [4, 2, 3, 4, 2, 3, 1];

  // column widths in whole cells by largest remainder, so the bands tile the matrix
  const cols = Math.floor(matrixW / pitch) + 0; // 60 columns of squares
  const exact = items.map((it) => (it.pct / 100) * cols);
  const widths = exact.map((e) => Math.max(1, Math.floor(e)));
  let left = cols - widths.reduce((a, b) => a + b, 0);
  const byRemainder = exact.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0]);
  for (let i = 0; left > 0; i = (i + 1) % byRemainder.length, left -= 1) widths[byRemainder[i][1]] += 1;

  const y0 = 44;
  const blocks = [];
  let col = 0;
  items.forEach((it, i) => {
    for (let c = 0; c < widths[i]; c += 1) {
      for (let r = 0; r < rowsN; r += 1) {
        blocks.push(sq((col + c) * pitch, y0 + r * pitch, cell, p.sq[shades[i]], { rx: 1.5 }));
      }
    }
    col += widths[i];
  });

  const legendX = cols * pitch + 30;
  const legend = items.flatMap((it, i) => {
    const y = y0 + 4 + i * 15;
    return [
      sq(legendX, y, 8, p.sq[shades[i]], { rx: 1.5 }),
      t(legendX + 14, y + 8, truncate(it.name, 16), { size: 10, mono: true, fill: i === 6 ? p.faint : p.ink }),
      t(w, y + 8, `${it.pct.toFixed(1)}%`, { size: 10, mono: true, fill: p.faint, anchor: 'end' }),
    ];
  });

  const h = y0 + rowsN * pitch + 18;
  const body = [
    rule(0, 0, w, p),
    t(0, 24, 'LANGUAGES BY BYTES · AREA IS SHARE', { size: 10, mono: true, fill: p.faint, ls: 1.8 }),
    t(w, 24, `${data.languages.length} languages across ${data.repos.length} repos`, { size: 10, mono: true, fill: p.faint, anchor: 'end' }),
    ...blocks,
    ...legend,
    rule(0, h - 1, w, p),
  ].join('\n');

  return svg(w, h, body, p);
}

// ---------- links ----------
function links(p) {
  const w = W;
  const h = 76;
  const items = [
    ['PORTFOLIO', 'varun-ai07.github.io'],
    ['REPOSITORIES', `${data.repos.length} public`],
    ['LINKEDIN', 'jp-varun'],
    ['EMAIL', 'jp.vxrun@gmail.com'],
  ];
  const colW = w / items.length;
  const body = [
    rule(0, 0, w, p),
    ...items.flatMap(([label, value], i) => {
      const x = i * colW;
      return [
        sq(x, 22, 7, p.accent),
        t(x + 14, 29, label, { size: 9, mono: true, fill: p.faint, ls: 1.4 }),
        t(x, 52, value, { size: 11.5, fill: p.ink }),
      ];
    }),
    rule(0, h - 1, w, p),
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- footer ----------
function footer(p) {
  const w = W;
  const h = 74;
  const run = Array.from({ length: 26 }, (_, i) => sq(300 + i * 13, 22, 10, p.sq[i % 5 === 4 ? 3 : 1 + (i % 3)], { rx: 2 })).join('\n');
  const body = [
    rule(0, 0, w, p),
    t(0, 30, 'git push origin main', { size: 11, mono: true, fill: p.muted }),
    run,
    t(w, 30, 'everything up-to-date', { size: 11, mono: true, fill: p.faint, anchor: 'end' }),
    t(0, 54, 'VARUN P · generated from the public GitHub API', { size: 9, mono: true, fill: p.faint, ls: 1.2 }),
    rule(0, h - 1, w, p),
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- write the sections ----------
const outDirArg = flag('out-dir');
const OUT = outDirArg && outDirArg !== true ? path.resolve(outDirArg) : path.join(here, 'out');
await fs.mkdir(OUT, { recursive: true });

const sections = [
  ['hero', (p) => hero(p), 'Profile hero'],
  ['stats', (p) => stats(p), 'The numbers'],
  ['about', (p) => aboutStrip(p), 'What I work in'],
  ['grid', (p) => gridSection(p), 'Contribution grid'],
  ['langs', (p) => langs(p), 'Languages'],
  ['links', (p) => links(p), 'Links'],
  ['footer', (p) => footer(p), 'Footer'],
];

const written = [];
for (const [name, fn, label] of sections) {
  for (const mode of ['dark', 'light']) {
    p0 = P[mode];
    const file = `${name}-${mode}.svg`;
    await fs.writeFile(path.join(OUT, file), fn(P[mode]));
    written.push({ name, mode, file, label });
  }
}

for (let i = 0; i < featured.length; i += 1) {
  for (const mode of ['dark', 'light']) {
    p0 = P[mode];
    const file = `project-${i + 1}-${mode}.svg`;
    await fs.writeFile(path.join(OUT, file), projectCard(featured[i], i, P[mode]));
    written.push({ name: `project-${i + 1}`, mode, file, label: featured[i].name });
  }
}

// ---------- markdown scaffold ----------
function pic(name, alt, width = '100%') {
  return `<picture><source media="(prefers-color-scheme: light)" srcset="${BASE}/${name}-light.svg"><img src="${BASE}/${name}-dark.svg" width="${width}" alt="${esc(alt)}"></picture>`;
}

const projectRows = [];
for (let i = 0; i < featured.length; i += 2) {
  const pair = featured.slice(i, i + 2);
  const imgs = pair.map((r, j) => `<a href="${r.url}">${pic(`project-${i + j + 1}`, r.name, '46%')}</a>`);
  // eight hard spaces hold the gutter open; a plain space collapses to nothing
  projectRows.push(`<p>${imgs.join('&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;')}</p>`);
}

const ABOUT = `## ABOUT

I build systems where AI, quantum computing and on-chain verification meet. B.Tech in AI and Data Science at Anna University, Coimbatore, and CTO at Corven Labs, where we build agent authorization and settlement infrastructure.

Most of my work sits between two of those fields. COVENANT pays an AI agent only when a verifier signs the result. QuantaBO uses graph neural networks to search for smaller quantum circuits. WARDEN writes subscription policy in plain English and executes it with your approval at every step. brain-tumor-ai explains its own MRI classifications with Grad-CAM.`;

const md = `<div align="center">

${pic('hero', 'VARUN P — AI Architect, Quantum Computing Researcher, Web3 Developer')}

${pic('stats', 'Repositories, stars, contributions and longest streak as square stacks')}

</div>

${ABOUT}

<div align="center">

${pic('about', 'What I work in: AI and machine learning, quantum computing, web3')}

${pic('grid', 'Contribution grid for the last twelve months')}

</div>

## SELECTED WORK

<div align="center">

${projectRows.join('\n')}

${pic('langs', 'Languages by bytes')}

${pic('links', 'Portfolio, repositories, LinkedIn, email')}

${pic('footer', 'Generated from the public GitHub API')}

</div>
`;

const mdOutArg = flag('md-out');
const mdOut = mdOutArg && mdOutArg !== true
  ? path.resolve(mdOutArg)
  : path.join(here, baseArg > -1 ? 'README.md' : 'README.preview.md');
await fs.writeFile(mdOut, md);

console.log(`wrote ${written.length} svg + ${path.basename(mdOut)} (base ${BASE})`);
console.log(written.map((x) => x.file).join(' '));
