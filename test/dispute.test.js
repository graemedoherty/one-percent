'use strict';
// Dispute flow: a knocked-out player asks the host to look again; the game waits for the verdict.
const os = require('os'); const path = require('path');
const { Game, loadQuestions } = require('../lib/game');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail += 1; };
process.env.QUESTIONS = 'q80-02,q90-06,q80-02';
const fresh = () => {
  const g = new Game({ questions: loadQuestions(path.join(__dirname, '..', 'questions')), statsFile: path.join(os.tmpdir(), `sd-${Date.now()}-${Math.random()}.json`) });
  const mk = (n) => { const r = g.join(n); r.player.connected = true; return r.player; };
  return { g, mk };
};

{
  const { g, mk } = fresh();
  const a = mk('Ann'); const b = mk('Bob'); const c = mk('Cat'); const d = mk('Dan');
  g.start(); g.skipIntro();
  g.lock(a.token, 'short'); g.lock(b.token, 'Shorter!'); g.lock(c.token, 'shorter'); g.lock(d.token, 'banana');
  g.endQuestion();
  ok(b.status === 'out' && c.status === 'out' && d.status === 'out', 'three players knocked out');
  ok(!g.dispute(b.token), 'cannot dispute while the TV is still in suspense');
  g.revealDone();
  ok(g.playerState(b.token).canDispute === true, 'Bob can dispute once the verdict is shown');
  ok(g.playerState(a.token).canDispute === false, 'a surviving player cannot dispute');
  ok(g.dispute(b.token) && g.hostState().disputes.length === 1 && g.hostState().disputes[0].typed === 'Shorter!', 'dispute reaches the host with the typed answer');
  ok(g.playerState(b.token).dispute === 'pending' && !g.playerState(b.token).canDispute, 'Bob sees pending and cannot dispute twice');
  ok(g.next().ok === false && g.phase === 'reveal', 'Next is blocked while a dispute is pending');
  ok(g.dispute(d.token), 'Dan disputes too');
  g.resolveDispute(d.id, false);
  ok(d.status === 'out' && g.playerState(d.token).dispute === 'rejected' && !g.playerState(d.token).canDispute, 'rejected: Dan stays out and cannot dispute again');
  ok(g.next().ok === false, 'Bob still pending, still blocked');
  g.resolveDispute(b.id, true);
  ok(b.status === 'alive' && g.reveal.survivors.includes('Bob'), 'accepted: Bob is back in');
  ok(c.status === 'alive', 'Cat typed the same thing, so she is let back in too');
  ok(g.hostState().disputes.length === 0 && g.reveal.eliminated.join() === 'Dan', 'dispute list clear; only Dan is out');
  ok(g.next().ok === true && g.phase === 'intro' && g.roundIndex === 1, 'game moves on once settled');
  ok(!g.resolveDispute(b.id, true), 'stale dispute cannot be resolved later');
}

{
  const { g, mk } = fresh();
  const a = mk('Ann'); const b = mk('Bob');
  g.start(); g.skipIntro();
  g.lock(a.token, 'short'); g.lock(b.token, '   x');
  g.endQuestion(); g.revealDone();
  g.dispute(b.token);
  g.reinstate(b.id); // host used the older "let them back in" button instead
  ok(g.pendingDisputes().length === 0 && g.next().ok, 'a direct reinstate also clears the dispute');
}

{
  const { g, mk } = fresh();
  const a = mk('Ann'); const b = mk('Bob');
  g.start(); g.skipIntro();
  g.lock(a.token, 'short'); g.lock(b.token, 'nope');
  g.endQuestion(); g.revealDone();
  g.dispute(b.token);
  g.kick(b.id);
  ok(g.pendingDisputes().length === 0 && g.next().ok, 'kicking a disputing player clears the dispute');
}

{
  process.env.QUESTIONS = 'q80-02';
  const { g, mk } = fresh();
  const a = mk('Ann'); const b = mk('Bob');
  g.start(); g.skipIntro();
  g.lock(a.token, 'wrong'); g.lock(b.token, 'short');
  g.endQuestion(); g.revealDone();
  ok(g.reveal.endReason === 'finished' || g.reveal.endReason === 'last-standing', 'game over after final question');
  g.dispute(a.token);
  g.resolveDispute(a.id, true);
  ok(g.reveal.winners.length === 2, 'accepting a dispute on the last question adds a winner');
}

{
  process.env.QUESTIONS = 'q90-06,q80-02';
  const { g, mk } = fresh();
  const a = mk('Ann'); const b = mk('Bob');
  g.start(); g.skipIntro();
  g.select(a.token, 0); g.lock(a.token); g.select(b.token, 0); g.lock(b.token);
  g.endQuestion(); g.revealDone();
  ok(!g.dispute(a.token) && g.playerState(a.token).canDispute === false, 'no disputes on multiple choice');
}
console.log(fail ? `\n${fail} FAILED` : '\nAll dispute checks passed');
process.exit(fail ? 1 : 0);
