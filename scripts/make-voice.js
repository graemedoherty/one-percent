#!/usr/bin/env node
// Records the host's voice ahead of time with Microsoft's free neural voices (via the `edge-tts` tool), so the game
// can play natural-sounding clips even offline. Run once, and again after adding questions or family members:
//
//   pip3 install edge-tts
//   node scripts/make-voice.js                      # Irish voice (Connor)
//   node scripts/make-voice.js --voice en-GB-RyanNeural
//   node scripts/make-voice.js --all                # also the older built-in questions (hundreds of clips, slow)
//   node scripts/make-voice.js --force              # re-record everything
//   node scripts/make-voice.js --names "Nana,Dave"  # extra players who might be knocked out
//
// Clips are saved in voice/. Anything without a clip is spoken by the browser's own voice instead.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadQuestions } = require('../lib/game');
const VT = require('../public/voice-text');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt; };
const voice = opt('voice', 'en-IE-ConnorNeural');
const rate = opt('rate', '-5%');
const force = args.includes('--force');
const cmd = opt('cmd', process.env.EDGE_TTS || 'edge-tts');
const root = path.join(__dirname, '..');
const outDir = path.join(root, 'voice');
fs.mkdirSync(outDir, { recursive: true });

const clips = new Map(); // file name -> words
const all = args.includes('--all');
const questions = loadQuestions(path.join(root, 'questions')).filter((q) => all || q.family);
for (const q of questions) {
  clips.set(`q-${q.id}-${q.tier}`, VT.questionText(q.tier, q));
  const a = VT.answerWords(q.input ? q.answers[0] : null, q.options, q.answer, q.spoken);
  if (a) clips.set(`a-${q.id}`, VT.answerLine(a));
}
let names = [];
try { names = JSON.parse(fs.readFileSync(path.join(root, 'family.json'), 'utf8')).map((f) => f.name).filter(Boolean); } catch (e) { /* no family list */ }
names.push(...String(opt('names', '')).split(',').map((s) => s.trim()).filter(Boolean));
for (const n of new Set(names)) {
  clips.set(`out-${VT.slug(n)}`, VT.outLine(n));
}
for (const n of new Set(VT.splitNames(names))) clips.set(`name-${VT.slug(n)}`, n);
for (const p of [...VT.winParts(['A']), ...VT.winParts(['A', 'B'])]) if (!p.key.startsWith('name-')) clips.set(p.key, p.text);
clips.set('lose', VT.loseLine());

const manifestFile = path.join(outDir, 'manifest.json');
let manifest = {};
try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); } catch (e) { /* first run */ }
let made = 0, skipped = 0, failed = 0;
for (const [name, words] of clips) {
  const file = path.join(outDir, `${name}.mp3`);
  const same = manifest[name] === `${voice}|${rate}|${words}`; // a changed question, or a new voice, gets re-recorded
  if (!force && same && fs.existsSync(file) && fs.statSync(file).size > 0) { skipped += 1; continue; }
  const r = spawnSync(cmd, ['--voice', voice, `--rate=${rate}`, '--text', words.replace(/\n/g, ' '), '--write-media', file], { encoding: 'utf8' });
  if (r.error && r.error.code === 'ENOENT') { console.error(`Can't find "${cmd}". Install it with:  pip3 install edge-tts`); process.exit(1); }
  if (r.status !== 0 || !fs.existsSync(file) || fs.statSync(file).size === 0) {
    failed += 1;
    try { fs.unlinkSync(file); } catch (e) { /* nothing to remove */ }
    console.error(`FAILED ${name}: ${(r.stderr || '').trim().split('\n').pop()}`);
    continue;
  }
  manifest[name] = `${voice}|${rate}|${words}`;
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
  made += 1;
  console.log(`recorded ${name}`);
}
console.log(`\nDone with voice ${voice}: ${made} recorded, ${skipped} already there, ${failed} failed. Clips are in voice/.`);
process.exit(failed ? 1 : 0);
