'use strict';
// Decides whether a typed answer is right. It is deliberately forgiving about capitals, spaces, punctuation,
// a leading "the/a/an", written-out numbers ("ten" = 10), and one-letter typos in longer words.

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

function norm(s) {
  return String(s == null ? '' : s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.\- ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// "forty-two" / "forty two" / "ten" -> number, otherwise NaN.
function wordsToNumber(s) {
  const parts = s.split(/[\s-]+/).filter(Boolean);
  if (!parts.length || parts.length > 2) return NaN;
  const idx = ONES.indexOf(parts[0]);
  if (parts.length === 1) {
    if (idx !== -1) return idx;
    return TENS[parts[0]] || NaN;
  }
  if (TENS[parts[0]] && ONES.indexOf(parts[1]) > 0 && ONES.indexOf(parts[1]) < 10) return TENS[parts[0]] + ONES.indexOf(parts[1]);
  return NaN;
}

function toNumber(raw) {
  const s = norm(String(raw == null ? '' : raw).replace(/(\d),(?=\d{3}\b)/g, '$1'));
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  const w = wordsToNumber(s);
  if (!Number.isNaN(w)) return w;
  // "47 days", "day 47", "5c": accept when there is exactly one number in what they typed.
  const nums = s.match(/-?\d+(\.\d+)?/g);
  if (nums && nums.length === 1) return Number(nums[0]);
  return NaN;
}

function stripArticle(s) { return s.replace(/^(the|a|an) /, ''); }

function distanceAtMostOne(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (a.length === b.length) { i += 1; j += 1; } else if (a.length > b.length) i += 1; else j += 1;
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function levenshtein(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// question: { input: 'text' | 'number', answers: [...] }
function matches(question, typed) {
  if (typed == null || !String(typed).trim()) return false;
  const answers = question.answers || [];
  if (question.input === 'number') {
    const n = toNumber(typed);
    if (Number.isNaN(n)) return false;
    return answers.some((a) => toNumber(a) === n);
  }
  const t = stripArticle(norm(typed));
  return answers.some((a) => {
    const want = stripArticle(norm(a));
    if (t === want) return true;
    // Forgive a single typo, but only in longer answers so that short ones like "stop" and "spot" stay distinct.
    if (question.exact) return false;
    if (question.typos >= 2 && want.length >= 8) return levenshtein(t, want) <= question.typos;
    return want.length >= 6 && distanceAtMostOne(t, want);
  });
}

module.exports = { matches, norm, toNumber };
