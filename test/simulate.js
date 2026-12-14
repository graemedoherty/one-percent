'use strict';
// Plays a whole game against a running server using fake phones. Run: npm start (in another terminal), then npm test.
const { io } = require('socket.io-client');

const BASE = process.env.BASE || 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures += 1; };

function connect(ns) {
  return new Promise((resolve, reject) => {
    const s = io(`${BASE}/${ns}`, { transports: ['websocket'] });
    s.state = null;
    s.on('state', (st) => { s.state = st; });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}
const call = (s, ev, data) => new Promise((r) => s.emit(ev, data, r));
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(50); } return false; };

(async () => {
  const host = await connect('host');
  await call(host, 'settings', { timerSeconds: 20, rounds: 5 });

  const names = ['Mam', 'Dad', 'Aoife', 'Cian'];
  const phones = [];
  for (const n of names) {
    const s = await connect('play');
    const res = await call(s, 'join', { name: n });
    check(res.ok && res.token, `${n} joined`);
    s.token = res.token;
    phones.push(s);
  }
  const dup = await connect('play');
  check(!(await call(dup, 'join', { name: 'mam' })).ok, 'duplicate name rejected');
  dup.close();
  await waitFor(() => host.state && host.state.players.length === 4);
  check(host.state.players.length === 4, 'host sees 4 players');

  check((await call(host, 'start')).ok, 'game starts');
  await waitFor(() => host.state.phase === 'question');
  check(host.state.phase === 'question' && host.state.settings.timerSeconds === 20, 'question phase with custom timer');
  check(host.state.endsInMs > 18000, `timer running (${host.state.endsInMs} ms left)`);
  const hostQ = host.state.question;
  check(hostQ && !('answer' in hostQ) && !JSON.stringify(phones[0].state).includes('"answer"'), 'correct answer is not leaked to clients');

  let reconnectDone = false;
  for (let round = 1; round <= 5; round += 1) {
    await waitFor(() => host.state.phase === 'question' && host.state.roundNo === round);
    const n = host.state.question.options.length;
    // Aoife: always picks A. Cian: always picks B. Mam and Dad: random.
    const picks = [Math.floor(Math.random() * n), Math.floor(Math.random() * n), 0, 1];
    phones.forEach((p, i) => p.emit('answer', picks[i]));
    await sleep(150);

    if (round === 1 && !reconnectDone) {
      // Dad's phone sleeps and comes back with the same token.
      phones[1].close();
      await sleep(200);
      const back = await connect('play');
      const res = await call(back, 'join', { token: phones[1].token });
      check(res.ok && res.token === phones[1].token, 'Dad rejoined with the saved token');
      back.token = res.token; phones[1] = back; reconnectDone = true;
      await sleep(150);
      check(back.state && back.state.me.selection === picks[1], 'his selection survived the reconnect');
      back.emit('answer', picks[1]);
    }
    phones.forEach((p) => p.emit('lock'));
    await waitFor(() => host.state.phase === 'reveal', 6000);
    check(host.state.phase === 'reveal', `round ${round}: revealed (early, after all locked in)`);
    await waitFor(() => phones[0].state && phones[0].state.phase === 'reveal');
    check(phones[0].state.suspense === true && phones[0].state.reveal === null, `round ${round}: phones are held on 'eyes on the TV'`);
    host.emit('revealDone');
    await waitFor(() => phones[0].state.suspense === false);
    check(phones[0].state.suspense === false && phones[0].state.reveal !== null, `round ${round}: phones get the verdict once the TV has finished`);
    const r = host.state.reveal;
    check(r.counts.reduce((a, b) => a + b, 0) === 4, `round ${round}: 4 answers counted`);
    console.log(`        out: [${r.eliminated.join(', ')}]  still in: [${r.survivors.join(', ')}]  gameOver=${r.gameOver} (${r.endReason})`);
    await call(host, 'next');
    if (r.gameOver) break;
  }

  await waitFor(() => host.state.phase === 'finished');
  check(host.state.phase === 'finished', 'game reaches the results screen');
  check(Array.isArray(host.state.standings) && host.state.standings.length === 4, 'standings list has everyone');

  // Timer expiry: a fresh game where nobody answers.
  await call(host, 'reset');
  await call(host, 'settings', { timerSeconds: 10, rounds: 5 });
  await waitFor(() => host.state.phase === 'lobby');
  await call(host, 'start');
  await waitFor(() => host.state.phase === 'question');
  const t0 = Date.now();
  const timedOut = await waitFor(() => host.state.phase === 'reveal', 13000);
  check(timedOut && Date.now() - t0 > 9000, `timer expiry reveals after ~10s (${Date.now() - t0} ms)`);
  check(host.state.reveal.endReason === 'all-out', 'everyone who did not answer is out');

  // Player cap.
  await call(host, 'reset');
  const extra = [];
  for (let i = 0; i < 10 - names.length; i += 1) { const s = await connect('play'); const r = await call(s, 'join', { name: `Extra${i}` }); extra.push(s); check(r.ok, `Extra${i} joined`); }
  const eleventh = await connect('play');
  const full = await call(eleventh, 'join', { name: 'TooMany' });
  check(!full.ok, `11th player is turned away (${full.error})`);

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  [host, ...phones, ...extra, eleventh].forEach((s) => s.close());
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
