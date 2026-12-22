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
    card: '#F6F8FA',
    cardLine: '#D8DEE4',
    dim: '#D0D7DE',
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
    card: '#161B22',
    cardLine: '#30363D',
    dim: '#484F58',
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

// ---------- about card ----------
// His own two paragraphs, set as prose in the same card language as the rest of
// the page: one header, two columns so the measure stays readable at 860 wide.
const ABOUT_COPY = [
  'I build systems where AI, quantum computing and on-chain verification meet. B.Tech in AI and Data Science at Anna University, Coimbatore, and CTO at Corven Labs, where we build agent authorization and settlement infrastructure.',
  'Most of my work sits between two of those fields. COVENANT pays an AI agent only when a verifier signs the result. QuantaBO uses graph neural networks to search for smaller quantum circuits. WARDEN writes subscription policy in plain English and executes it with your approval at every step. brain-tumor-ai explains its own MRI classifications with Grad-CAM.',
];

function aboutCard(p) {
  const w = W;
  const size = 12.5;
  const lh = 19;
  const gap = 24;
  const colW = (w - PAD * 2 - gap) / 2;
  const cols = ABOUT_COPY.map((para) => wrap(para, colW, size));
  const rows = Math.max(...cols.map((c) => c.length));
  const top = 76;
  const h = top + (rows - 1) * lh + 22;
  const body = [
    card(0, 0, w, h, p),
    cardHead(PAD, 40, 'About', 'b.tech ai & data science · corven labs', p),
    ...cols.map((lines, i) =>
      lines
        .map((line, li) => t(PAD + i * (colW + gap), top + li * lh, line, { size, fill: p.muted }))
        .join('\n'),
    ),
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- focus card ----------
// The three fields, in the same card language as everything below it.
function focusCard(p) {
  const w = W;
  const h = 186;
  const gap = 30;
  const colW = (w - PAD * 2 - gap * 2) / 3;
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
    card(0, 0, w, h, p),
    cardHead(PAD, 40, 'Focus', 'what I work in', p),
    ...cols.flatMap((c, i) => {
      const x = PAD + i * (colW + gap);
      return [
        sq(x, 68, 7, p.accent),
        t(x + 13, 75, c.title, { size: 9.5, mono: true, fill: p.ink, ls: 1.2 }),
        t(x, 96, c.tech, { size: 10.5, mono: true, fill: p.accent }),
        ...c.lines.map((line, j) => t(x, 122 + j * 17, line, { size: 11, fill: p.muted })),
      ];
    }),
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- cards ----------
// Everything below the About strip is one card: a panel with a hairline border
// and a generous radius, a header of a small tile glyph, a sans title and a
// lowercase mono subtitle, and mono for every number and url. The green is
// accent and data only.
const CARD_R = 14;
const PAD = 20;

function card(x, y, w, h, p) {
  return `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="${CARD_R}" fill="${p.card}" stroke="${p.cardLine}"/>`;
}

function glyph3(x, y, p) {
  const s = 7;
  const g = 2;
  const lv = [[4, 3, 4], [3, 3, 3], [4, 3, 4]];
  return lv
    .map((row, b) => row.map((lvl, a) => sq(x + a * (s + g), y + b * (s + g), s, p.sq[lvl], { rx: 1.5 })).join(''))
    .join('');
}

function glyph2(x, y, p, color) {
  const s = 5;
  const g = 3;
  return [[0, 0], [1, 0], [0, 1], [1, 1]]
    .map(([a, b]) => sq(x + a * (s + g), y + b * (s + g), s, color, { rx: 1 })).join('');
}

// Plain node has no text metrics; this is close enough to place a subtitle
// beside a title, and the render check confirms the gap.
const tw = (str, size, mono) => str.length * size * (mono ? 0.6 : 0.545);

// Break a paragraph to a column width with the same measure the labels use.
function wrap(text, maxW, size, mono) {
  const words = clean(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const cand = line ? `${line} ${word}` : word;
    if (!line || tw(cand, size, mono) <= maxW) {
      line = cand;
      continue;
    }
    lines.push(line);
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

function cardHead(x, y, title, sub, p) {
  return [
    glyph2(x, y - 10, p, p.accent),
    t(x + 19, y, title, { size: 16, weight: 600, fill: p.ink }),
    t(x + 19 + tw(title, 16) + 9, y, sub, { size: 10.5, mono: true, fill: p.faint }),
  ].join('\n');
}


// Card fills differ per mode, so a fixed square ramp reads backwards in one of
// them: the palette's darkest green is the strongest on white and the weakest
// on near-black. Interpolating between the palette's own two greens keeps one
// direction in both modes - strongest at the top, fading to the pale square -
// and keeps every step visible against the panel.
const rgbOf = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const hexOf = (v) => `#${v.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => hexOf(rgbOf(a).map((c, i) => c + (rgbOf(b)[i] - c) * t));
const ramp = (p, t) => mix(p.sq[4], p.sq[1], t);

const LANG_COLORS = {
  TypeScript: '#3178C6', JavaScript: '#F1E05A', Python: '#3572A5', HTML: '#E34C26',
  CSS: '#563D7C', 'Jupyter Notebook': '#DA5B0B', Solidity: '#AA6746', 'C++': '#F34B7D',
  Java: '#B07219', C: '#8C959F', Shell: '#89E051', Dart: '#00B4AB', Go: '#00ADD8',
  Rust: '#DEA584', Ruby: '#701516', PHP: '#4F5D95',
};
const langColor = (name, p) => LANG_COLORS[name] || p.faint;

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (iso) => new Date(`${iso}T00:00:00`);
const fmtDate = (iso) => {
  const d = dayOf(iso);
  return `${MONTH[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};
const fmtShort = (iso) => {
  const d = dayOf(iso);
  return `${MONTH[d.getMonth()]} ${d.getDate()}`;
};

// Streak runs straight off the contribution calendar, so the card and the grid
// can never disagree.
function streaks() {
  let best = { len: 0, start: null, end: null };
  let cur = { len: 0, start: null, end: null };
  for (const d of data.days) {
    if (d.count > 0) {
      if (!cur.start) cur.start = d.date;
      cur.len += 1;
      cur.end = d.date;
      if (cur.len > best.len) best = { ...cur };
    } else {
      cur = { len: 0, start: null, end: null };
    }
  }
  return { best, cur };
}

// ---------- stats card ----------
// Five columns on a log scale, each a three-wide stack of squares that darkens
// toward the top. Numbers and labels in mono.
function statsCard(p) {
  const w = 420;
  const h = 244;
  const items = [
    ['Contributions', data.totals.contributions],
    ['PRs', data.totals.prs || 0],
    ['Issues', data.totals.issues || 0],
    ['Stars', data.totals.stars],
    ['Repos', data.repos.length],
  ];
  const maxV = Math.max(1, ...items.map((i) => i[1]));
  const cell = 11;
  const gap = 3;
  const pitch = cell + gap;
  const rowsMax = 8;
  const barW = 3 * pitch - gap;
  const baseY = 186;
  const colW = (w - PAD * 2) / items.length;

  const body = [
    card(0, 0, w, h, p),
    cardHead(PAD, 40, 'Stats', 'last 12 months', p),
    rule(PAD, baseY, w - PAD * 2, p),
  ];

  items.forEach(([label, value], i) => {
    const cx = PAD + i * colW + colW / 2;
    const rows = value <= 0 ? 0 : Math.max(1, Math.round((rowsMax * Math.log(1 + value)) / Math.log(1 + maxV)));
    const x = cx - barW / 2;
    body.push(t(cx, baseY - rows * pitch - 9, String(value), { size: 12, mono: true, weight: 600, fill: p.ink, anchor: 'middle' }));
    for (let r = 0; r < rows; r += 1) {
      const fromTop = rows - 1 - r;
      const tint = ramp(p, (fromTop / Math.max(1, rows - 1)) * 0.8);
      for (let c = 0; c < 3; c += 1) {
        body.push(sq(x + c * pitch, baseY - (r + 1) * pitch + gap, cell, tint, { rx: 2 }));
      }
    }
    body.push(t(cx, baseY + 18, label, { size: 9, mono: true, fill: p.muted, anchor: 'middle' }));
  });

  body.push(t(w - PAD, baseY + 36, 'log scale', { size: 9, mono: true, fill: p.faint, anchor: 'end' }));
  return svg(w, h, body.join('\n'), p);
}

// ---------- languages card ----------
// One square is one percent, so the matrix is the share, not a chart of it.
// Whole percents by largest remainder, so a hundred squares fill exactly.
function langsCard(p) {
  const w = 420;
  const h = 244;
  const cols = 10;
  const rows = 10;
  const cell = 11;
  const gap = 2.5;
  const pitch = cell + gap;
  const top = data.languages.slice(0, 5);
  const rest = data.languages.slice(5);
  const restPct = rest.reduce((a, l) => a + l.pct, 0);
  const items = [...top, { name: `${rest.length} more`, pct: restPct }];
  const shades = [0, 0.2, 0.4, 0.6, 0.8].map((t) => ramp(p, t)).concat(mix(p.faint, p.card, 0.35));

  const counts = items.map((it) => Math.floor(it.pct));
  let left = 100 - counts.reduce((a, b) => a + b, 0);
  const order = items.map((it, i) => [it.pct - Math.floor(it.pct), i]).sort((a, b) => b[0] - a[0]);
  for (let i = 0; left > 0; i = (i + 1) % order.length, left -= 1) counts[order[i][1]] += 1;

  const flat = [];
  items.forEach((it, i) => { for (let n = 0; n < counts[i]; n += 1) flat.push(i); });

  const mx = PAD;
  const my = 60;
  const cells = [];
  for (let c = 0; c < cols; c += 1) {
    for (let r = 0; r < rows; r += 1) {
      cells.push(sq(mx + c * pitch, my + r * pitch, cell, shades[flat[r * cols + c]], { rx: 2 }));
    }
  }

  const lx = mx + cols * pitch + 22;
  const legend = items.flatMap((it, i) => {
    const y = 64 + i * 22;
    return [
      sq(lx, y, 8, shades[i], { rx: 2 }),
      t(lx + 14, y + 8, it.name, { size: 10.5, mono: true, fill: i === items.length - 1 ? p.faint : p.ink }),
      t(w - PAD, y + 8, `${it.pct.toFixed(0)}%`, { size: 10.5, mono: true, fill: p.faint, anchor: 'end' }),
    ];
  });

  const body = [
    card(0, 0, w, h, p),
    cardHead(PAD, 40, 'Languages', 'by repository', p),
    ...cells,
    ...legend,
    t(mx, 226, '1 square = 1%', { size: 9, mono: true, fill: p.faint }),
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- contributions card ----------
// The calendar on the left, the numbers it adds up to on the right, divided by
// one hairline.
function contribCard(p) {
  const w = W;
  const h = 244;
  const cell = 9;
  const gap = 2;
  const pitch = cell + gap;
  const days = data.days;
  const pad = dayOf(days[0].date).getDay();
  const cells = [];
  for (let i = 0; i < pad; i += 1) cells.push(null);
  cells.push(...days);
  const weeks = Math.ceil(cells.length / 7);
  const gx = 52;
  const gy = 76;

  const rects = [];
  for (let wI = 0; wI < weeks; wI += 1) {
    for (let d = 0; d < 7; d += 1) {
      const day = cells[wI * 7 + d];
      if (!day) continue;
      const lvl = Math.min(4, day.level);
      rects.push(sq(gx + wI * pitch, gy + d * pitch, cell, lvl === 0 ? p.rule : p.sq[lvl], { rx: 2 }));
    }
  }

  // One label per month, on the week that holds the 1st. The window starts mid
  // December, so labelling its first column would crowd "Jan" a week later and
  // leave a double-wide gap before "Feb".
  const months = [];
  cells.forEach((day, i) => {
    if (!day) return;
    const d = dayOf(day.date);
    if (d.getDate() === 1) months.push([Math.floor(i / 7), MONTH[d.getMonth()]]);
  });
  const monthLabels = months
    .reduce((acc, [wI, label]) => {
      const x = gx + wI * pitch;
      // labels sit left-aligned on their week column; keep them from touching
      if (acc.length && x - acc[acc.length - 1].x < 34) return acc;
      acc.push({ x, label });
      return acc;
    }, [])
    .map(({ x, label }) => t(x, gy - 12, label, { size: 9, mono: true, fill: p.faint }))
    .join('\n');

  const weekday = [1, 3, 5]
    .map((d) => t(gx - 10, gy + d * pitch + cell - 1, ['Mon', 'Wed', 'Fri'][[1, 3, 5].indexOf(d)], { size: 9, mono: true, fill: p.faint, anchor: 'end' }))
    .join('\n');

  const legendX = gx + weeks * pitch - 150;
  const legend = [0, 1, 2, 3, 4]
    .map((l, i) => sq(legendX + 34 + i * 13, gy + 7 * pitch + 6, 9, l === 0 ? p.rule : p.sq[l], { rx: 2 }))
    .join('\n');

  const s = streaks();
  const panelX = 700;
  const right = [
    t(panelX, 64, 'Total contributions', { size: 10, mono: true, fill: p.faint }),
    t(panelX, 88, String(data.totals.contributions), { size: 21, mono: true, weight: 600, fill: p.ink }),
    t(panelX, 104, `${fmtDate(days[0].date)} – Present`, { size: 9.5, mono: true, fill: p.faint }),
    t(panelX, 130, 'Current streak', { size: 10, mono: true, fill: p.faint }),
    t(panelX, 152, `${s.cur.len} day${s.cur.len === 1 ? '' : 's'}`, { size: 16, mono: true, weight: 600, fill: p.accent }),
    t(panelX, 167, s.cur.end ? fmtDate(s.cur.end) : '—', { size: 9.5, mono: true, fill: p.faint }),
    t(panelX, 192, 'Longest streak', { size: 10, mono: true, fill: p.faint }),
    t(panelX, 214, `${s.best.len} days`, { size: 16, mono: true, weight: 600, fill: p.accent }),
    t(panelX, 229, s.best.start ? `${fmtShort(s.best.start)} – ${fmtDate(s.best.end)}` : '—', { size: 9.5, mono: true, fill: p.faint }),
  ];

  const body = [
    card(0, 0, w, h, p),
    cardHead(PAD, 40, 'Contributions', 'last 12 months', p),
    monthLabels,
    weekday,
    ...rects,
    t(legendX, gy + 7 * pitch + 14, 'Less', { size: 9, mono: true, fill: p.faint }),
    legend,
    t(legendX + 34 + 5 * 13 + 4, gy + 7 * pitch + 14, 'More', { size: 9, mono: true, fill: p.faint }),
    t(gx, 196, `${data.totals.contributions} contributions in the last year`, { size: 10.5, mono: true, fill: p.muted }),
    `<rect x="${panelX - 24}.5" y="56" width="1" height="164" fill="${p.hair}"/>`,
    ...right,
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- projects ----------
function projectsHead(p) {
  const w = W;
  const h = 64;
  const n = 26;
  const tiles = Array.from({ length: n }, (_, i) => {
    const level = Math.min(4, Math.round((i / (n - 1)) * 4));
    return sq(w - PAD - (n - i) * 9 + 2, 26, 7, p.sq[level], { rx: 1.5 });
  }).join('\n');
  const body = [
    card(0, 0, w, h, p),
    cardHead(PAD, 38, 'Projects', 'click a card to open it', p),
    tiles,
  ].join('\n');
  return svg(w, h, body, p);
}

function projectCard(repo, index, p) {
  const w = 420;
  const h = 150;
  const langs = repo.langs && repo.langs.length ? repo.langs : [{ name: repo.language || 'Code' }];
  const extra = Math.max(0, langs.length - 1);
  const body = [
    card(0, 0, w, h, p),
    `<path d="M18 21.5a2.5 2.5 0 0 1 2.5-2.5h5.5l4 4v8a2.5 2.5 0 0 1-2.5 2.5h-7a2.5 2.5 0 0 1-2.5-2.5z" fill="none" stroke="${p.muted}" stroke-width="1.1"/>`,
    `<path d="M26 19v4h4" fill="none" stroke="${p.muted}" stroke-width="1.1"/>`,
    `<path d="M21 26.5h5M21 29.2h3.4" fill="none" stroke="${p.rule}" stroke-width="1"/>`,
    glyph3(w - PAD - 25, 21, p),
    t(38, 31, repo.name, { size: 15, weight: 600, fill: p.ink }),
    t(38, 47, repo.url.replace(/^https?:\/\//, ''), { size: 9.5, mono: true, fill: p.faint }),
    ...clamp(repo.description, 52, 2).map((line, i) => t(18, 76 + i * 16, line, { size: 11.5, fill: p.muted })),
    sq(18, 122, 8, langColor(repo.language, p), { rx: 2 }),
    t(32, 130, repo.language || 'Code', { size: 10, mono: true, fill: p.muted }),
    t(w - PAD, 130, `+ ${extra}`, { size: 10, mono: true, fill: p.faint, anchor: 'end' }),
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- link cards ----------
function linkCard(item, p) {
  const w = 203;
  const h = 76;
  const body = [
    card(0, 0, w, h, p),
    glyph2(16, 23, p, p.accent),
    t(36, 35, item.label, { size: 12, weight: 600, fill: p.ink }),
    `<path d="M${w - 36} 51 L${w - 22} 37" stroke="${p.accent}" stroke-width="1.4" fill="none"/>`,
    `<path d="M${w - 29} 37 L${w - 22} 37 L${w - 22} 44" stroke="${p.accent}" stroke-width="1.4" fill="none"/>`,
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- footer ----------
function footerCard(p) {
  const w = W;
  const h = 150;
  const n = 73;
  const tiles = Array.from({ length: n }, (_, i) => {
    const level = Math.min(4, Math.round((i / (n - 1)) * 4.4));
    return sq(PAD + i * 11, 58, 9, p.sq[level], { rx: 2 });
  }).join('\n');
  const body = [
    card(0, 0, w, h, p),
    t(PAD, 36, '$', { size: 11.5, mono: true, weight: 600, fill: p.accent }),
    t(PAD + 14, 36, 'git push origin main', { size: 11.5, mono: true, fill: p.ink }),
    tiles,
    t(PAD, 118, 'Everything up-to-date', { size: 12, mono: true, weight: 600, fill: p.accent }),
    t(w - PAD, 118, 'github.com/varun-ai07', { size: 10, mono: true, fill: p.faint, anchor: 'end' }),
  ].join('\n');
  return svg(w, h, body, p);
}

// ---------- write the sections ----------
const outDirArg = flag('out-dir');
const OUT = outDirArg && outDirArg !== true ? path.resolve(outDirArg) : path.join(here, 'out');
await fs.mkdir(OUT, { recursive: true });

const sections = [
  ['hero', (p) => hero(p), 'Profile hero'],
  ['about', (p) => aboutCard(p), 'About'],
  ['focus', (p) => focusCard(p), 'What I work in'],
  ['stats', (p) => statsCard(p), 'Stats'],
  ['langs', (p) => langsCard(p), 'Languages'],
  ['contrib', (p) => contribCard(p), 'Contributions'],
  ['projects-head', (p) => projectsHead(p), 'Projects'],
  ['footer', (p) => footerCard(p), 'Footer'],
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

const LINKS = [
  { label: 'GitHub', href: 'https://github.com/Varun-ai07' },
  { label: 'Website', href: 'https://varun-ai07.github.io' },
  { label: 'X', href: 'https://x.com/VarunNebula' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/jp-varun' },
];

for (let i = 0; i < LINKS.length; i += 1) {
  for (const mode of ['dark', 'light']) {
    p0 = P[mode];
    const file = `link-${i + 1}-${mode}.svg`;
    await fs.writeFile(path.join(OUT, file), linkCard(LINKS[i], P[mode]));
    written.push({ name: `link-${i + 1}`, mode, file, label: LINKS[i].label });
  }
}

// ---------- alt text ----------
// Below the hero every block is an image, so the alt attributes are the only
// text a screen reader gets. Each one describes its card and carries the real
// numbers, rather than naming the file.
const pctOf = (n) => `${Math.round(n)}%`;

const altStats = () =>
  `Stats for the last 12 months on a log scale: ${data.totals.contributions} contributions, ` +
  `${data.totals.prs || 0} pull requests, ${data.totals.issues || 0} issues, ` +
  `${data.totals.stars} stars across ${data.repos.length} repositories.`;

const altLangs = () => {
  const top = data.languages.slice(0, 5);
  const rest = data.languages.slice(5);
  const restPct = rest.reduce((a, l) => a + l.pct, 0);
  const parts = top.map((l) => `${l.name} ${pctOf(l.pct)}`);
  if (rest.length) parts.push(`${rest.length} more ${pctOf(restPct)}`);
  return `Languages by repository, one square per percent: ${parts.join(', ')}.`;
};

const altContrib = () => {
  const s = streaks();
  const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
  const cur = s.cur.len ? `, current streak ${days(s.cur.len)} to ${fmtDate(s.cur.end)}` : ', no current streak';
  const best = s.best.len
    ? `, longest streak ${days(s.best.len)} from ${fmtDate(s.best.start)} to ${fmtDate(s.best.end)}`
    : '';
  return `Contribution calendar for the last 12 months: ${data.totals.contributions} contributions${cur}${best}.`;
};

const altProject = (r) => {
  const langs = r.langs && r.langs.length ? r.langs : [{ name: r.language || 'Code' }];
  const extra = Math.max(0, langs.length - 1);
  // The card shows two lines, so the alt carries the first sentence rather than
  // the whole description.
  const full = clean(r.description || '');
  const first = (full.match(/^[\s\S]*?[.!?](?=\s|$)/) || [full])[0].trim();
  const desc = first.length > 200 ? `${first.slice(0, 197).trimEnd()}…` : first;
  const said = desc ? `${/[.!?…]$/.test(desc) ? desc : `${desc}.`} ` : '';
  return `${r.name} on GitHub. ${said}Written in ${r.language || 'Code'}` +
    (extra ? `, with ${extra} more language${extra === 1 ? '' : 's'}` : '') + '.';
};

// ---------- markdown scaffold ----------
function pic(name, alt, width = '100%') {
  return `<picture><source media="(prefers-color-scheme: light)" srcset="${BASE}/${name}-light.svg"><img src="${BASE}/${name}-dark.svg" width="${width}" alt="${esc(alt)}"></picture>`;
}

// Two cards on one line, four hard spaces holding the gutter open. Equal
// percentages on equal-aspect images is what keeps the row on a shared grid.
const pairRow = (a, b) => `<p>${a}&nbsp;&nbsp;&nbsp;${b}</p>`;

const projectRows = [];
for (let i = 0; i < featured.length; i += 2) {
  const pair = featured.slice(i, i + 2);
  const imgs = pair.map((r, j) => `<a href="${r.url}">${pic(`project-${i + j + 1}`, altProject(r), '48%')}</a>`);
  projectRows.push(pairRow(imgs[0], imgs[1] || ''));
}

const linkRow = `<p>${LINKS.map((l, i) => `<a href="${l.href}">${pic(`link-${i + 1}`, `${l.label}: ${l.href}`, '24%')}</a>`).join('&nbsp;&nbsp;')}</p>`;

const md = `<div align="center">

${pic('hero', 'VARUN P — AI Architect, Quantum Computing Researcher, Web3 Developer')}

</div>

<div align="center">

${pic('about', 'I build systems where AI, quantum computing and on-chain verification meet.')}

${pic('focus', 'What I work in: AI and machine learning, quantum computing and web3, with the stack and a line on the work in each.')}

${pairRow(pic('stats', altStats(), '48%'), pic('langs', altLangs(), '48%'))}

${pic('contrib', altContrib())}

${pic('projects-head', 'Projects: each card opens its repository.')}

${projectRows.join('\n')}

${linkRow}

${pic('footer', 'Shell prompt: git push origin main, everything up to date. github.com/varun-ai07')}

</div>
`;

const mdOutArg = flag('md-out');
const mdOut = mdOutArg && mdOutArg !== true
  ? path.resolve(mdOutArg)
  : path.join(here, baseArg > -1 ? 'README.md' : 'README.preview.md');
await fs.writeFile(mdOut, md);

console.log(`wrote ${written.length} svg + ${path.basename(mdOut)} (base ${BASE})`);
console.log(written.map((x) => x.file).join(' '));
