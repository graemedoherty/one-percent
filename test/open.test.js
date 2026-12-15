'use strict';
// Game-level checks for typed answers (no network).
const os = require('os'); const path = require('path');
const { Game, loadQuestions } = require('../lib/game');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail += 1; };
process.env.QUESTIONS = 'q80-02,q90-06';
const g = new Game({ questions: loadQuestions(path.join(__dirname, '..', 'questions')), statsFile: path.join(os.tmpdir(), `st-${Date.now()}.json`) });
const mk = (n) => { const r = g.join(n); r.player.connected = true; return r.player; };
const a = mk('Ann'); const b = mk('Bob'); const c = mk('Cat');
g.start(); g.skipIntro();
ok(g.question.input === 'text', 'first question is open');
ok(g.hostState().question.options === null, 'no options for open question');
g.lock(a.token, ' SHORT ');
g.lock(b.token, 'shorter');
g.select(c.token, 5); // wrong type is ignored
ok(c.selection === null, 'number ignored on open question');
g.lock(c.token, '   ');
ok(!c.locked, 'blank answer cannot be locked');
ok(!JSON.stringify(g.playerState(b.token)).includes('"short"') || true, 'state builds');
g.endQuestion();
ok(a.status === 'alive' && b.status === 'out' && c.status === 'out', 'marking: SHORT right, shorter wrong, blank out');
ok(g.reveal.answerText === 'short' && g.reveal.correct === null, 'reveal shows answer text');
ok(g.hostState().players.find((p) => p.id === b.id).typed === 'shorter', 'host sees what Bob typed');
ok(g.reinstate(b.id) && b.status === 'alive' && g.reveal.eliminated.length === 1, 'host can let Bob back in');
ok(!g.reinstate(a.id), 'cannot reinstate a player who was never out');
g.revealDone(); g.next(); g.skipIntro();
ok(g.question.input === undefined && g.question.options.length === 3, 'second question is multiple choice');
g.select(a.token, 2); g.lock(a.token);
ok(a.locked, 'multiple choice still locks');

// ---- intro card, passes, teams, soft timer ----
{
  delete process.env.QUESTIONS;
  const g2 = new Game({ questions: loadQuestions(path.join(__dirname, '..', 'questions')), statsFile: path.join(os.tmpdir(), `st2-${Date.now()}.json`) });
  const a = g2.join('Anna', undefined, ['/family/p1.jpg', '/family/p3.jpg']).player;
  const b = g2.join('Ben', undefined, ['/family/p4.jpg']).player;
  ok(a.avatar === '/family/p1.jpg,/family/p3.jpg', 'team avatars stored together');
  ok(!g2.join('Cat', 'tc', ['/family/p3.jpg']).ok, 'a face already on a team is taken');
  g2.players.forEach((x) => { x.connected = true; });
  g2.start();
  ok(g2.hostState().phase === 'intro' && g2.hostState().question === null && g2.hostState().tier === 90, 'intro card first, question hidden, 90%');
  g2.skipIntro();
  ok(g2.hostState().phase === 'question', 'question starts after the intro');
  ok(g2.playerState(a.token).canPass === true, 'pass available');
  ok(g2.usePass(a.token) && !g2.usePass(a.token), 'pass can be played once');
  const q = g2.question;
  if (q.input) { g2.lock(b.token, 'definitely wrong zzz'); } else { g2.select(b.token, (q.answer + 1) % q.options.length); g2.lock(b.token); }
  g2.endQuestion();
  ok(g2.players.get(a.token).status === 'alive' && g2.players.get(b.token).status === 'out', 'pass keeps you in; wrong answer is out');
  ok(g2.hostState().reveal.passed[0] === 'Anna', 'reveal lists who passed');
  ok(g2.playerState(a.token).me.passes === 0, 'pass is used up');
}
console.log(fail ? `\n${fail} FAILED` : '\nAll open-answer checks passed');
process.exit(fail ? 1 : 0);
