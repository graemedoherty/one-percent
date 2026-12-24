// The words the host speaks. Shared by the browser and by scripts/make-voice.js so recordings match what the game asks for.
(function (root) {
  const tierWords = (t) => (t === 1 ? 'The one percent question' : `The ${t} percent question`);
  const clean = (t) => String(t || '').replace(/\?/g, ' question mark ').replace(/\s+/g, ' ').trim();
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  function questionText(tier, q) {
    const parts = [`${tierWords(tier)} is...`, q.text];
    if (q.puzzle && q.speakPuzzle) parts.push(clean(q.puzzleSpoken || q.puzzle) + '.'); // the clue is only read for questions that ask for it
    if (Array.isArray(q.options) && q.options.length && q.options.every((o) => typeof o === 'string') && !q.optionImages) {
      parts.push(q.options.map((o, i) => `${'ABCDEFGH'[i]}, ${o}.`).join(' '));
    }
    return parts.join('\n');
  }
  // `answerText` is the typed answer (or null); `options` the multiple-choice list; `correct` its index.
  function answerWords(answerText, options, correct, spoken) {
    if (spoken) return spoken;
    if (answerText) return answerText;
    if (Array.isArray(options) && typeof options[correct] === 'string') return options[correct];
    return '';
  }
  const answerLine = (a) => `The answer is... ${a}.`;
  const outLine = (name) => `${name} is out!`;
  // The winners' line is stitched from short clips: intro, each name, 'and', outro.
  const splitNames = (names) => names.flatMap((n) => String(n).split(/\s*(?:&|,| and )\s*/)).map((n) => n.trim()).filter(Boolean);
  function winParts(names) {
    const list = splitNames(names);
    const parts = [{ key: 'win-intro', text: 'Congratulations,' }];
    list.forEach((n, i) => {
      if (list.length > 1 && i === list.length - 1) parts.push({ key: 'win-and', text: 'and' });
      parts.push({ key: `name-${slug(n)}`, text: n });
    });
    parts.push(list.length > 1 ? { key: 'win-outro-many', text: 'you are the Doherty Family 1% Quiz show winners.' } : { key: 'win-outro-one', text: 'you are the Doherty Family 1% Quiz show winner.' });
    return parts;
  }
  const winLine = (names) => winParts(names).map((p) => p.text).join(' ');
  const loseLine = () => 'Nobody made it to the end. Better luck next time!';

  const api = { tierWords, clean, slug, questionText, answerWords, answerLine, outLine, winLine, winParts, splitNames, loseLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OPCVoiceText = api;
})(typeof window !== 'undefined' ? window : globalThis);
