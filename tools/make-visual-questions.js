'use strict';
// Draws the picture puzzles and writes questions/visual.json.  Run:  node tools/make-visual-questions.js
// Every puzzle is built from data and then CHECKED by code (counts, overlays, rotations...), so the answers are not guesses.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const IMG = path.join(ROOT, 'questions', 'img');
fs.rmSync(IMG, { recursive: true, force: true });
fs.mkdirSync(IMG, { recursive: true });

// ---------- helpers ----------
const must = (cond, msg) => { if (!cond) throw new Error(`Check failed: ${msg}`); };
const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(arr, r) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const PAPER = '#f6f4ff';
const INK = '#0e1330';
const PANEL = '#1b2357';
const AMBER = '#ffb627';
const CREAM = '#fbe3b0';
const SANS = 'font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="800"';
const SERIF = 'font-family="Georgia, Times New Roman, serif" font-weight="700"';
const svgWrap = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>\n`;
const save = (name, content) => { fs.writeFileSync(path.join(IMG, name), content); return `/qimg/${name}`; };
const pts = (p) => p.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

const Q = [];
function add(q) {
  must(q.options.length >= 2 && q.options.length <= 6, `${q.id}: option count`);
  must(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, `${q.id}: answer index`);
  must(new Set(q.options.map(String)).size === q.options.length || q.optionImages, `${q.id}: duplicate options`);
  Q.push(q);
}

// ---------- 1. grids: which entry has no twin? ----------
function gridQuestion({ id, tier, text, pairs, unique, cols, cellW = 120, cellH = 46, font = 22, explanation }) {
  const r = rng(hash(id));
  const cells = shuffled([...pairs, ...pairs, unique], r);
  must(cells.length % cols === 0, `${id}: cells fill the grid`);
  const count = {};
  cells.forEach((c) => { count[c] = (count[c] || 0) + 1; });
  const singles = Object.keys(count).filter((k) => count[k] === 1);
  must(singles.length === 1 && singles[0] === unique, `${id}: exactly one entry appears once`);
  must(Object.values(count).every((v) => v <= 2), `${id}: nothing appears more than twice`);
  const rows = cells.length / cols;
  const gap = 8; const pad = 16;
  const W = pad * 2 + cols * cellW + (cols - 1) * gap;
  const H = pad * 2 + rows * cellH + (rows - 1) * gap;
  let body = `<rect width="${W}" height="${H}" rx="16" fill="${PANEL}"/>`;
  cells.forEach((c, i) => {
    const x = pad + (i % cols) * (cellW + gap);
    const y = pad + Math.floor(i / cols) * (cellH + gap);
    body += `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="8" fill="${PAPER}"/>`;
    body += `<text x="${x + cellW / 2}" y="${y + cellH / 2 + font * 0.35}" text-anchor="middle" font-size="${font}" fill="${INK}" ${SANS}>${esc(c)}</text>`;
  });
  const options = shuffled([unique, ...shuffled(pairs, r).slice(0, 3)], r);
  add({ id, tier, text, image: save(`${id}.svg`, svgWrap(W, H, body)), options, answer: options.indexOf(unique), explanation });
}

gridQuestion({
  id: 'v-grid-mouse', tier: 65, cols: 3,
  text: 'Every word in this grid appears twice, except one. Which word appears only once?',
  pairs: ['MOOSE', 'GOOSE', 'HORSE', 'HOUSE'], unique: 'MOUSE',
  explanation: 'MOUSE is the only word with no twin. The others look very similar, so check them letter by letter.',
});
gridQuestion({
  id: 'v-grid-stop', tier: 30, cols: 3,
  text: 'Every word in this grid appears twice, except one. Which word appears only once?',
  pairs: ['POTS', 'TOPS', 'SPOT', 'POST'], unique: 'STOP',
  explanation: 'All five words use the same four letters, but only STOP appears once.',
});
gridQuestion({
  id: 'v-grid-numbers', tier: 15, cols: 3, cellW: 90, font: 26,
  text: 'Every number in this grid has a twin, except one. Which number is on its own?',
  pairs: ['12', '21', '13', '31', '14', '41', '23'], unique: '32',
  explanation: 'Each pair is a number and its digits swapped, which makes them easy to mix up. 32 appears once, and its swap, 23, appears twice.',
});

// ---------- 2. holes in paper: lay the sheet over the list ----------
function holesQuestion({ id, tier, text, rows, cols, secret, options, explanation }) {
  must(rows.length === secret.length, `${id}: one hole per row`);
  rows.forEach((w, i) => must(w[cols[i]] === secret[i], `${id}: row ${i} hole shows ${secret[i]}`));
  must(options.includes(secret) && new Set(options).size === options.length, `${id}: options`);
  const cell = 38; const rowH = 60; const pad = 24; const gap = 40;
  const maxLen = Math.max(...rows.map((w) => w.length));
  const pw = pad * 2 + maxLen * cell;
  const ph = pad * 2 + rows.length * rowH;
  let body = `<rect x="0" y="0" width="${pw}" height="${ph}" rx="12" fill="${CREAM}"/>`;
  body += `<rect x="${pw + gap}" y="0" width="${pw}" height="${ph}" rx="12" fill="${CREAM}"/>`;
  rows.forEach((w, i) => {
    const cy = pad + i * rowH + rowH / 2;
    [...w].forEach((ch, j) => {
      body += `<text x="${pad + j * cell + cell / 2}" y="${cy + 10}" text-anchor="middle" font-size="30" fill="#2b2118" ${SERIF}>${ch}</text>`;
    });
    body += `<circle cx="${pw + gap + pad + cols[i] * cell + cell / 2}" cy="${cy}" r="19" fill="#161616"/>`;
  });
  const r = rng(hash(id));
  const opts = shuffled(options, r);
  add({ id, tier, text, image: save(`${id}.svg`, svgWrap(pw * 2 + gap, ph, body)), options: opts, answer: opts.indexOf(secret), explanation });
}

holesQuestion({
  id: 'v-holes-fish', tier: 30,
  text: "Sam's shopping list has a secret fifth item. Lay the sheet with holes over the list and read the letters in the holes from top to bottom. What is the secret item?",
  rows: ['FLOUR', 'PICKLES', 'PEAS', 'CHEESE'], cols: [0, 1, 3, 1], secret: 'FISH',
  options: ['FISH', 'FIGS', 'FIST', 'DISH'],
  explanation: 'The holes land on F in FLOUR, I in PICKLES, S in PEAS and H in CHEESE: FISH.',
});
holesQuestion({
  id: 'v-holes-mango', tier: 15,
  text: "Here is another shopping list with a hidden item. Lay the sheet with holes over the list and read the letters in the holes from top to bottom. What is the secret item?",
  rows: ['TOMATOES', 'BANANAS', 'ONIONS', 'EGGS', 'BROCCOLI'], cols: [2, 1, 1, 2, 5], secret: 'MANGO',
  options: ['MANGO', 'MELON', 'LEMON', 'MINCE'],
  explanation: 'The holes land on M in TOMATOES, A in BANANAS, N in ONIONS, G in EGGS and O in BROCCOLI: MANGO.',
});

// ---------- 3. read it backwards ----------
function palQuestion({ id, tier, intro, template, word, options, explanation }) {
  const isPal = (s) => { const t = s.toLowerCase().replace(/[^a-z]/g, ''); return t === [...t].reverse().join(''); };
  must(isPal(template.replace('***', word)), `${id}: correct word makes a palindrome`);
  options.filter((o) => o !== word).forEach((o) => must(!isPal(template.replace('***', o)), `${id}: "${o}" must not also work`));
  must(options.includes(word), `${id}: options include answer`);
  const opts = shuffled(options, rng(hash(id)));
  add({ id, tier, text: `${intro} "${template}"`, options: opts, answer: opts.indexOf(word), explanation });
}
palQuestion({
  id: 'v-pal-pets', tier: 50, intro: 'This sentence reads the same forwards and backwards. What is the missing word?',
  template: 'Step on no ***!', word: 'pets', options: ['pets', 'ants', 'bugs', 'rats'],
  explanation: 'Backwards, "Step on no pets" spells the same letters in the same order.',
});
palQuestion({
  id: 'v-pal-eden', tier: 30, intro: 'Read this carefully. What is the missing word?',
  template: "Madam, in *** I'm Adam", word: 'Eden', options: ['Eden', 'Paradise', 'Heaven', 'Eve'],
  explanation: 'The whole sentence is a palindrome: MADAMINEDENIMADAM reads the same in both directions, so the middle word is EDEN.',
});
palQuestion({
  id: 'v-pal-cave', tier: 15, intro: 'Read this carefully. What is the missing word?',
  template: 'Eva, can I see bees in a ***?', word: 'cave', options: ['cave', 'cove', 'cage', 'tree'],
  explanation: 'The sentence is a palindrome: EVACANISEEBEESINACAVE reads the same backwards. Only "cave" keeps that true.',
});

// ---------- 4. letter sequences ----------
function letterSeqQuestion({ id, tier, text, words, shown, options, explanation }) {
  const initials = words.map((w) => w[0].toUpperCase());
  const next = initials[shown];
  must(options.includes(next) && new Set(options).size === options.length, `${id}: options contain the answer once`);
  const tw = 56; const th = 66; const gap = 8; const pad = 12;
  const W = pad * 2 + (shown + 1) * tw + shown * gap;
  const H = pad * 2 + th;
  let body = '';
  initials.slice(0, shown).forEach((ch, i) => {
    const x = pad + i * (tw + gap);
    body += `<rect x="${x}" y="${pad}" width="${tw}" height="${th}" rx="10" fill="${PAPER}"/><text x="${x + tw / 2}" y="${pad + 46}" text-anchor="middle" font-size="38" fill="${INK}" ${SANS}>${ch}</text>`;
  });
  const qx = pad + shown * (tw + gap);
  body += `<rect x="${qx}" y="${pad}" width="${tw}" height="${th}" rx="10" fill="${AMBER}"/><text x="${qx + tw / 2}" y="${pad + 48}" text-anchor="middle" font-size="40" fill="${INK}" ${SANS}>?</text>`;
  const opts = shuffled(options, rng(hash(id)));
  add({ id, tier, text, image: save(`${id}.svg`, svgWrap(W, H, body)), options: opts, answer: opts.indexOf(next), explanation });
}
letterSeqQuestion({
  id: 'v-seq-months', tier: 65, text: 'What is the next letter in this sequence?',
  words: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], shown: 11,
  options: ['D', 'J', 'M', 'N'],
  explanation: 'These are the first letters of the months in order. After November comes December: D.',
});
letterSeqQuestion({
  id: 'v-seq-numbers', tier: 30, text: 'What is the next letter in this sequence?',
  words: ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'], shown: 9,
  options: ['T', 'E', 'O', 'N'],
  explanation: 'These are the first letters of the numbers counting up: One, Two, Three... After Nine comes Ten: T.',
});

// ---------- 5. which one does NOT have what the other three have? (pictures, no tricks of knowledge) ----------
add({
  id: 'v-emoji-eye', tier: 30,
  text: "Three of these have something in common. Which one doesn't?",
  options: ['Needle', 'Potato', 'Hurricane', 'Onion'], optionEmoji: ['\u{1FAA1}', '\u{1F954}', '\u{1F300}', '\u{1F9C5}'], answer: 3,
  explanation: 'A needle, a potato and a hurricane all have an eye. An onion does not.',
});
add({
  id: 'v-emoji-neck', tier: 50,
  text: "Three of these have something in common. Which one doesn't?",
  options: ['Bottle', 'Guitar', 'Giraffe', 'Chair'], optionEmoji: ['\u{1F37E}', '\u{1F3B8}', '\u{1F992}', '\u{1FA91}'], answer: 3,
  explanation: 'A bottle, a guitar and a giraffe all have a neck. A chair has legs, arms and a back, but no neck.',
});

// ---------- 6. rotations ----------
const SHAPE = [[-36, -32], [-36, 24], [14, 24], [36, -6]];
const rot = (p, deg) => { const a = (deg * Math.PI) / 180; const c = Math.cos(a); const s = Math.sin(a); return p.map(([x, y]) => [x * c - y * s, x * s + y * c]); };
const mirror = (p) => p.map(([x, y]) => [-x, y]);
const same = (p, q) => p.every((pt, i) => Math.abs(pt[0] - q[i][0]) < 1e-6 && Math.abs(pt[1] - q[i][1]) < 1e-6);
function frame(p, x, y, fill = PAPER, size = 120) {
  const c = size / 2;
  const moved = p.map(([px, py]) => [px + x + c, py + y + c]);
  let out = `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="14" fill="${fill}"/>`;
  out += `<polyline points="${pts(moved)}" fill="none" stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;
  out += `<circle cx="${moved[0][0]}" cy="${moved[0][1]}" r="6.5" fill="${INK}"/><circle cx="${moved[moved.length - 1][0]}" cy="${moved[moved.length - 1][1]}" r="6.5" fill="${INK}"/>`;
  return out;
}
function rotQuestion({ id, tier, shown, answerAngle, distractors, explanation }) {
  const [a0, a1, a2] = shown;
  const d2 = (a2 - a1) - (a1 - a0);
  must(answerAngle === a2 + (a2 - a1) + d2, `${id}: answer follows the pattern`);
  const drawn = [
    { p: rot(SHAPE, answerAngle), correct: true },
    ...distractors.map((d) => ({ p: d.mirror ? mirror(rot(SHAPE, d.deg)) : rot(SHAPE, d.deg), correct: false })),
  ];
  drawn.forEach((a, i) => drawn.forEach((b, j) => { if (i < j) must(!same(a.p, b.p), `${id}: options ${i} and ${j} look different`); }));
  const order = shuffled(drawn, rng(hash(id)));
  const gap = 18; const pad = 14; const size = 120;
  const W = pad * 2 + size * 4 + gap * 3;
  let body = '';
  shown.forEach((a, i) => { body += frame(rot(SHAPE, a), pad + i * (size + gap), pad); });
  const qx = pad + 3 * (size + gap);
  body += `<rect x="${qx}" y="${pad}" width="${size}" height="${size}" rx="14" fill="${AMBER}"/><text x="${qx + size / 2}" y="${pad + 82}" text-anchor="middle" font-size="64" fill="${INK}" ${SANS}>?</text>`;
  const optionImages = order.map((o, i) => save(`${id}-opt${i}.svg`, svgWrap(size, size, frame(o.p, 0, 0))));
  add({
    id, tier, text: 'What comes next in this sequence?',
    image: save(`${id}.svg`, svgWrap(W, size + pad * 2, body)),
    options: order.map(() => ''), optionImages, answer: order.findIndex((o) => o.correct), explanation,
  });
}
rotQuestion({
  id: 'v-rot-quarter', tier: 50, shown: [0, 90, 180], answerAngle: 270,
  distractors: [{ deg: 0 }, { deg: 180 }, { deg: 270, mirror: true }],
  explanation: 'Each picture is the one before turned a quarter turn clockwise. The next is another quarter turn. Beware of the mirror image: it is flipped, not turned.',
});
rotQuestion({
  id: 'v-rot-growing', tier: 15, shown: [0, 30, 90], answerAngle: 180,
  distractors: [{ deg: 120 }, { deg: 150 }, { deg: 210 }],
  explanation: 'The turn gets bigger each time: 30 degrees, then 60, so the next turn is 90 degrees. That takes the shape from 90 to 180 degrees, which is upside down.',
});

// ---------- 7. counting ----------
function countTriangles({ id, tier, k, options, explanation }) {
  let n = 0;
  for (let i = 0; i <= k; i += 1) for (let j = i + 1; j <= k; j += 1) n += 1; // two base points + the top point
  must(options.includes(n) && new Set(options).size === options.length, `${id}: options contain ${n}`);
  const W = 400; const H = 270;
  const left = 40; const right = 360; const top = [200, 30]; const base = 235;
  let body = `<rect width="${W}" height="${H}" rx="16" fill="${PAPER}"/>`;
  const xs = Array.from({ length: k + 1 }, (_, i) => left + ((right - left) * i) / k);
  xs.forEach((x) => { body += `<line x1="${top[0]}" y1="${top[1]}" x2="${x}" y2="${base}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`; });
  body += `<line x1="${left}" y1="${base}" x2="${right}" y2="${base}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`;
  const opts = shuffled(options, rng(hash(id))).map(String);
  add({ id, tier, text: 'How many triangles of any size can you find in this picture?', image: save(`${id}.svg`, svgWrap(W, H, body)), options: opts, answer: opts.indexOf(String(n)), explanation });
}
countTriangles({
  id: 'v-count-fan', tier: 30, k: 4, options: [6, 8, 10, 12],
  explanation: 'The base has 5 points. The top point plus any 2 of them makes a triangle, and there are 10 ways to pick 2 of 5 (4 + 3 + 2 + 1).',
});
countTriangles({
  id: 'v-count-fan-big', tier: 15, k: 5, options: [10, 12, 15, 20],
  explanation: 'The base has 6 points. The top point plus any 2 of them makes a triangle: 5 + 4 + 3 + 2 + 1 = 15.',
});

function countSquares({ id, tier, n, options, explanation }) {
  let total = 0;
  for (let s = 1; s <= n; s += 1) for (let x = 0; x + s <= n; x += 1) for (let y = 0; y + s <= n; y += 1) total += 1;
  must(options.includes(total) && new Set(options).size === options.length, `${id}: options contain ${total}`);
  const cell = n === 3 ? 74 : 60; const pad = 24; const W = pad * 2 + n * cell;
  let body = `<rect width="${W}" height="${W}" rx="16" fill="${PAPER}"/>`;
  for (let i = 0; i <= n; i += 1) {
    body += `<line x1="${pad}" y1="${pad + i * cell}" x2="${pad + n * cell}" y2="${pad + i * cell}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`;
    body += `<line x1="${pad + i * cell}" y1="${pad}" x2="${pad + i * cell}" y2="${pad + n * cell}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`;
  }
  const opts = shuffled(options, rng(hash(id))).map(String);
  add({ id, tier, text: 'How many squares of any size are in this grid?', image: save(`${id}.svg`, svgWrap(W, W, body)), options: opts, answer: opts.indexOf(String(total)), explanation });
}
countSquares({
  id: 'v-count-squares-3', tier: 15, n: 3, options: [9, 13, 14, 16],
  explanation: 'There are 9 small squares, 4 squares that are 2 by 2, and 1 big square: 9 + 4 + 1 = 14.',
});
countSquares({
  id: 'v-count-squares-4', tier: 5, n: 4, options: [16, 20, 29, 30],
  explanation: 'Count each size: 16 small, 9 that are 2 by 2, 4 that are 3 by 3 and 1 big square: 16 + 9 + 4 + 1 = 30.',
});

// ---------- 8. closed loops in digits ----------
{
  const id = 'v-loops'; const digits = '806935';
  const LOOPS = { 0: 1, 6: 1, 8: 2, 9: 1, 1: 0, 2: 0, 3: 0, 5: 0, 7: 0 };
  const total = [...digits].reduce((s, d) => s + LOOPS[d], 0);
  const options = [4, 5, 6, 7];
  must(options.includes(total), `${id}: options contain ${total}`);
  const tw = 70; const th = 96; const gap = 10; const pad = 14;
  const W = pad * 2 + digits.length * tw + (digits.length - 1) * gap;
  let body = '';
  [...digits].forEach((d, i) => {
    const x = pad + i * (tw + gap);
    body += `<rect x="${x}" y="${pad}" width="${tw}" height="${th}" rx="12" fill="${PAPER}"/><text x="${x + tw / 2}" y="${pad + 70}" text-anchor="middle" font-size="68" fill="${INK}" ${SANS}>${d}</text>`;
  });
  const opts = shuffled(options, rng(hash(id))).map(String);
  add({
    id, tier: 30, text: 'A closed loop is a completely enclosed space, like the inside of a zero. How many closed loops are there in these digits altogether?',
    image: save(`${id}.svg`, svgWrap(W, th + pad * 2, body)), options: opts, answer: opts.indexOf(String(total)),
    explanation: 'The 8 has two loops. The 0, 6 and 9 have one each. The 3 and 5 have none. 2 + 1 + 1 + 1 = 5.',
  });
}

// ---------- 9. seven-segment clocks ----------
{
  const id = 'v-clocks';
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
  const times = ['14:11', '11:17', '17:41', '07:11']; // A B C D
  const lit = times.map((t) => [...t.replace(':', '')].reduce((s, d) => s + SEG[d].length, 0));
  const min = Math.min(...lit);
  must(lit.filter((n) => n === min).length === 1, `${id}: one clock has the fewest segments (${lit})`);
  const answer = lit.indexOf(min);
  const dw = 36; const dh = 64; const t = 6;
  const geo = { a: [6, 0, 24, t], g: [6, 29, 24, t], d: [6, 58, 24, t], f: [0, 6, t, 24], b: [30, 6, t, 24], e: [0, 34, t, 24], c: [30, 34, t, 24] };
  const digit = (d, x, y) => Object.entries(geo).map(([k, [gx, gy, gw, gh]]) => `<rect x="${x + gx}" y="${y + gy}" width="${gw}" height="${gh}" rx="3" fill="${SEG[d].includes(k) ? AMBER : '#2a3070'}"/>`).join('');
  const cw = 222; const ch = 98; const gx = 24; const gy = 14; const label = 34;
  const W = cw * 2 + gx; const H = (ch + label) * 2 + gy;
  let body = '';
  times.forEach((time, i) => {
    const ox = (i % 2) * (cw + gx); const oy = Math.floor(i / 2) * (ch + label + gy);
    const ds = time.replace(':', '');
    body += `<text x="${ox + 4}" y="${oy + 26}" font-size="28" fill="${PAPER}" ${SANS}>${'ABCD'[i]}</text>`;
    body += `<rect x="${ox}" y="${oy + label}" width="${cw}" height="${ch}" rx="12" fill="#10163f"/>`;
    const y0 = oy + label + 17;
    body += digit(ds[0], ox + 16, y0) + digit(ds[1], ox + 60, y0);
    body += `<circle cx="${ox + 111}" cy="${y0 + 22}" r="4.5" fill="${AMBER}"/><circle cx="${ox + 111}" cy="${y0 + 42}" r="4.5" fill="${AMBER}"/>`;
    body += digit(ds[2], ox + 126, y0) + digit(ds[3], ox + 170, y0);
  });
  add({
    id, tier: 15, text: 'Which of these digital clocks has the fewest lit segments?',
    image: save(`${id}.svg`, svgWrap(W, H, body)), options: ['Clock A', 'Clock B', 'Clock C', 'Clock D'], answer,
    explanation: `Count the lit bars: A has ${lit[0]}, B has ${lit[1]}, C has ${lit[2]} and D has ${lit[3]}. A 1 uses 2 bars, a 7 uses 3 and a 4 uses 4, so ${'ABCD'[answer]} wins with ${min}.`,
  });
}

// ---------- 10. stack the cards ----------
{
  const id = 'v-overlay';
  const BITS = {
    F: ['XXXXX', 'X....', 'XXXX.', 'X....', 'X....'],
    E: ['XXXXX', 'X....', 'XXXXX', 'X....', 'XXXXX'],
    P: ['XXXX.', 'X...X', 'XXXX.', 'X....', 'X....'],
    T: ['XXXXX', '..X..', '..X..', '..X..', '..X..'],
  };
  const grid = (letter) => BITS[letter].map((row) => [...row].map((c) => c === 'X'));
  const target = grid('F');
  const r = rng(hash(id));
  let cardA; let cardB;
  for (let tries = 0; tries < 200; tries += 1) {
    cardA = target.map((row) => row.map(() => false));
    cardB = target.map((row) => row.map(() => false));
    target.forEach((row, y) => row.forEach((on, x) => { if (on) { if (r() < 0.5) cardA[y][x] = true; else cardB[y][x] = true; } }));
    const countOn = (g) => g.flat().filter(Boolean).length;
    if (countOn(cardA) >= 6 && countOn(cardB) >= 6) break;
  }
  const union = cardA.map((row, y) => row.map((v, x) => v || cardB[y][x]));
  const eq = (a, b) => a.every((row, y) => row.every((v, x) => v === b[y][x]));
  must(eq(union, target), `${id}: stacked cards make the letter F`);
  ['E', 'P', 'T'].forEach((l) => must(!eq(union, grid(l)), `${id}: not ${l}`));
  must(!eq(cardA, target) && !eq(cardB, target), `${id}: neither card alone shows the letter`);
  const cell = 28; const pad = 10; const cw = cell * 5 + pad * 2; const gap = 70;
  const W = cw * 2 + gap; const H = cw;
  const card = (g, ox) => {
    let s = `<rect x="${ox}" y="0" width="${cw}" height="${cw}" rx="14" fill="${PAPER}"/>`;
    g.forEach((row, y) => row.forEach((v, x) => {
      s += `<rect x="${ox + pad + x * cell + 1.5}" y="${pad + y * cell + 1.5}" width="${cell - 3}" height="${cell - 3}" rx="3" fill="${v ? INK : '#dcd8f2'}"/>`;
    }));
    return s;
  };
  const body = card(cardA, 0) + card(cardB, cw + gap)
    + `<text x="${cw + gap / 2}" y="${cw / 2 + 18}" text-anchor="middle" font-size="56" fill="${PAPER}" ${SANS}>+</text>`;
  const options = shuffled(['F', 'E', 'P', 'T'], r);
  add({
    id, tier: 15, text: 'Stack these two see-through cards on top of each other. Dark squares show through. Which letter appears?',
    image: save(`${id}.svg`, svgWrap(W, H, body)), options, answer: options.indexOf('F'),
    explanation: 'Put the dark squares from both cards together and they spell F: a full top bar, a left edge, and a short middle bar.',
  });
}

// ---------- 11. words and letters ----------
{
  const word = 'STRAWBERRY';
  const options = ['STRAW', 'RAW', 'BERRY', 'TRAY'];
  const missing = options.filter((o) => !word.includes(o));
  must(missing.length === 1 && missing[0] === 'TRAY', 'v-hidden: only TRAY is not hiding in the word');
  const opts = shuffled(options, rng(hash('v-hidden')));
  add({
    id: 'v-hidden', tier: 50, text: `Which of these words can NOT be found hiding, letters side by side in order, inside the word ${word}?`,
    options: opts, answer: opts.indexOf('TRAY'),
    explanation: 'STRAW, RAW and BERRY all sit together inside STRAWBERRY. TRAY would need the letters T, R, A, Y side by side, but they are spread out.',
  });
}
{
  const options = ['ALMOST', 'ALMOND', 'CLIMBS', 'BASKET'];
  const inOrder = (w) => [...w].every((c, i, a) => i === 0 || a[i - 1] <= c);
  const good = options.filter(inOrder);
  must(good.length === 1 && good[0] === 'ALMOST', 'v-alphabet: only ALMOST is in alphabetical order');
  const opts = shuffled(options, rng(hash('v-alphabet')));
  add({
    id: 'v-alphabet', tier: 30, text: 'Which of these words has its letters in alphabetical order, reading from left to right?',
    options: opts, answer: opts.indexOf('ALMOST'),
    explanation: 'A, L, M, O, S, T are in alphabet order. ALMOND breaks the pattern because N comes before O.',
  });
}
{
  const text = 'Sam has 7 red marbles and 5 blue marbles, and then loses 3 of them. How many words are in this whole question? (Count every word and number.)';
  const n = text.trim().split(/\s+/).length;
  const options = [n - 3, n - 1, n, n + 2];
  const opts = shuffled(options, rng(hash('v-words'))).map(String);
  add({
    id: 'v-words', tier: 15, text, options: opts, answer: opts.indexOf(String(n)),
    explanation: `The marbles are a red herring: no sums needed. Just count the words and numbers in the question itself, which is ${n}.`,
  });
}


// ---------- muddled ages: the digits on the candles are jumbled; whose age is whose? ----------
// Finds a younger age `a` and an older age `k*a` whose four digits, jumbled, can be split into two 2-digit numbers
// in exactly one way that has that ratio. Then draws the jumbled digits as gold numerals.
function muddledAges({ id, tier, young, old, k, seedNote, explanation }) {
  const find = [];
  for (let a = 10; a < 100; a += 1) {
    const b = a * k;
    if (b < 10 || b > 99) continue;
    const digits = `${a}${b}`.split('');
    if (new Set(digits).size !== 4 || digits.includes('0')) continue;
    // every way to split the 4 digits into two 2-digit numbers (x, y) where y = k * x
    const sols = new Set();
    const perm = (arr, cur = []) => {
      if (!arr.length) {
        const x = Number(cur[0] + cur[1]); const y = Number(cur[2] + cur[3]);
        if (y === k * x) sols.add(`${x}-${y}`);
        return;
      }
      arr.forEach((d, i) => perm([...arr.slice(0, i), ...arr.slice(i + 1)], [...cur, d]));
    };
    perm(digits);
    if (sols.size === 1) find.push({ a, b, digits });
  }
    must(find.length > 0, `${id}: some ages work`);
  const chosen = find[(hash(id) % find.length + find.length) % find.length];
  const r = rng(hash(id));
  let order = shuffled(chosen.digits, r);
  let tries = 0;
  while ((order.join('') === `${chosen.a}${chosen.b}` || order.join('') === [...chosen.digits].sort().join('')) && tries < 20) { order = shuffled(chosen.digits, r); tries += 1; }
  must(chosen.b === chosen.a * k, `${id}: ratio holds`);
  const W = 640; const H = 170;
  let body = `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset="0.45" stop-color="#f7c548"/><stop offset="0.55" stop-color="#c27a16"/><stop offset="1" stop-color="#ffe08a"/></linearGradient></defs>`;
  body += `<rect width="${W}" height="${H}" rx="18" fill="#05060c"/>`;
  order.forEach((d, i) => {
    const x = 100 + i * 150; const rot = [-7, 5, -4, 8][i];
    body += `<text x="${x}" y="${H / 2 + 52}" text-anchor="middle" font-size="150" fill="url(#g)" stroke="#8a5510" stroke-width="3" font-family="Georgia, Times New Roman, serif" font-weight="700" transform="rotate(${rot} ${x} ${H / 2})">${d}</text>`;
  });
  const image = save(`${id}.svg`, svgWrap(W, H, body));
  Q.push({
    id, tier, kind: 'muddled-ages', input: 'number', answers: [String(chosen.a)], image,
    text: `${young} and ${old} share the same birthday. The numbers on their birthday cake arrive muddled up. ${old.charAt(0).toUpperCase() + old.slice(1)} is ${k === 2 ? 'twice' : `${k} times`} as old as ${young}. How old is ${young}?`,
    explanation: explanation || `${chosen.a} and ${chosen.b} are the only way to split these digits into two ages where one is ${k === 2 ? 'double' : `${k} times`} the other.`,
  });
  return chosen;
}
muddledAges({ id: 'v-ages-priya', tier: 30, young: 'Priya', old: 'her grandmother', k: 3 });
muddledAges({ id: 'v-ages-sean', tier: 15, young: 'Seán', old: 'his dad', k: 2 });

// ---------- write ----------
const ids = new Set();
// Most puzzles are asked as open (typed) questions, like on the show. The answer was already verified above
// as a multiple-choice question, so we just turn the verified option into the accepted typed answer.
const OPEN = {
  'v-grid-mouse': 'text', 'v-grid-stop': 'text', 'v-grid-numbers': 'number', 'v-holes-fish': 'text', 'v-holes-mango': 'text',
  'v-pal-pets': 'text', 'v-pal-eden': 'text', 'v-pal-cave': 'text', 'v-seq-months': 'text', 'v-seq-numbers': 'text',
  'v-count-fan': 'number', 'v-count-fan-big': 'number', 'v-count-squares-3': 'number', 'v-count-squares-4': 'number',
  'v-loops': 'number', 'v-overlay': 'text', 'v-words': 'number',
};
const KIND = [['v-grid', 'grid'], ['v-holes', 'holes'], ['v-pal', 'palindrome'], ['v-seq', 'letter-seq'], ['v-emoji', 'common-thread'], ['v-rot', 'rotation'],
  ['v-count', 'count-shapes'], ['v-loops', 'loops'], ['v-clocks', 'clocks'], ['v-overlay', 'overlay'], ['v-hidden', 'hidden-words'], ['v-alphabet', 'alphabetical'], ['v-words', 'word-puzzle']];
Q.forEach((q) => { if (!q.kind) q.kind = (KIND.find(([pre]) => q.id.startsWith(pre)) || [0, 'visual'])[1]; });
Q.forEach((q) => {
  const kind = OPEN[q.id];
  if (!kind) return;
  q.input = kind;
  q.answers = [String(q.options[q.answer])];
  delete q.options; delete q.answer; delete q.optionImages; delete q.optionEmoji;
});
Q.forEach((q) => { must(!ids.has(q.id), `duplicate id ${q.id}`); ids.add(q.id); });
fs.writeFileSync(path.join(ROOT, 'questions', 'visual.json'), `${JSON.stringify(Q, null, 2)}\n`);
const byTier = {};
Q.forEach((q) => { byTier[q.tier] = (byTier[q.tier] || 0) + 1; });
console.log(`Wrote ${Q.length} picture questions and ${fs.readdirSync(IMG).length} images.`, byTier);
