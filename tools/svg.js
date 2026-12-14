'use strict';
// Small drawing and randomness helpers for the question generator.
const fs = require('fs');
const path = require('path');

const IMG_DIR = path.join(__dirname, '..', 'questions', 'img');

const COLORS = {
  ink: '#0e1330', paper: '#f6f4ff', dark: '#171e49', darker: '#0b1030', cream: '#fbe3b0',
  amber: '#ffb627', mint: '#3ddc97', coral: '#ff5d73', line: '#c9cdf0',
};
const FONT = 'font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="800"';
const SERIF = 'font-family="Georgia, Times New Roman, serif" font-weight="700"';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);
function shuffled(arr, r) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const must = (cond, msg) => { if (!cond) throw new Error(`Check failed: ${msg}`); };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n2 = (n) => Number(n.toFixed(2));

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>\n`;
const rect = (x, y, w, h, fill, rx = 0, extra = '') => `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${rx}" fill="${fill}" ${extra}/>`;

function save(name, content) {
  fs.mkdirSync(IMG_DIR, { recursive: true });
  fs.writeFileSync(path.join(IMG_DIR, name), content);
  return `/qimg/${name}`;
}
function clearImages() {
  fs.rmSync(IMG_DIR, { recursive: true, force: true });
  fs.mkdirSync(IMG_DIR, { recursive: true });
}

// Seven-segment digits, as on a digital clock.
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
const SEG_RECT = {
  a: [6, 0, 32, 6], b: [38, 6, 6, 30], c: [38, 40, 6, 30], d: [6, 70, 32, 6],
  e: [0, 40, 6, 30], f: [0, 6, 6, 30], g: [6, 35, 32, 6],
};
const segCount = (digits) => [...digits].reduce((n, d) => n + SEG[d].length, 0);

// 5 x 7 pixel letters for the overlay puzzles.
const PIXEL_LETTERS = {
  H: ['X...X', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'],
  E: ['XXXXX', 'X....', 'X....', 'XXXX.', 'X....', 'X....', 'XXXXX'],
  F: ['XXXXX', 'X....', 'X....', 'XXXX.', 'X....', 'X....', 'X....'],
  L: ['X....', 'X....', 'X....', 'X....', 'X....', 'X....', 'XXXXX'],
  P: ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X....', 'X....', 'X....'],
  R: ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X.X..', 'X..X.', 'X...X'],
  T: ['XXXXX', '..X..', '..X..', '..X..', '..X..', '..X..', '..X..'],
  U: ['X...X', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
  N: ['X...X', 'XX..X', 'X.X.X', 'X..XX', 'X...X', 'X...X', 'X...X'],
  M: ['X...X', 'XX.XX', 'X.X.X', 'X...X', 'X...X', 'X...X', 'X...X'],
  B: ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X...X', 'X...X', 'XXXX.'],
};

module.exports = { COLORS, FONT, SERIF, rng, hash, shuffled, must, esc, n2, svg, rect, save, clearImages, SEG, SEG_RECT, segCount, PIXEL_LETTERS };
