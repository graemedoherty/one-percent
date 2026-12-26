'use strict';
// Plays a whole game by itself with bot contestants, so the TV screen can be watched end to end.
// Each bot has: goesOutIn (round number they get wrong in, or 0 to answer every question correctly)
// passRound (round they play their pass in, or 0 for never), and disputes (when knocked out on a typed
// answer, press Dispute and wait for the host's Valid / Not valid; the demo pauses until it is settled).
// Demo games never touch the saved question statistics.

const rnd = (a, b) => a + Math.random() * (b - a);

class Autoplay {
  constructor(game) {
    this.game = game;
    this.running = false;
    this.bots = new Map(); // token -> config
    this.scheduled = new Set(); // tokens already given an answer time this round
    this.roundSeen = -1;
    this.timers = new Set();
    this.poll = null;
    this.realStats = null;
    this.message = '';
    this.fast = false;
    // demo contestants never linger: once the game is back at the start screen they are removed
    game.on('change', () => {
      if (game.phase !== 'lobby' || !this.bots.size || this.running || this.starting) return;
      const tokens = new Set(this.bots.keys());
      this.bots.clear();
      for (const p of game.playerList()) if (tokens.has(p.token)) game.kick(p.id);
    });
  }

  status() {
    const g = this.game;
    return { running: this.running, message: this.message, phase: g.phase, round: g.roundIndex + 1 };
  }

  start(config) {
    const g = this.game;
    if (this.running) return { ok: false, error: 'A demo is already running.' };
    const list = Array.isArray(config && config.players) ? config.players.slice(0, 10) : [];
    if (list.length < 2) return { ok: false, error: 'Pick at least two contestants.' };
    this.starting = true;
    g.reset();
    for (const p of g.playerList()) g.kick(p.id);
    this.bots.clear();
    let n = 0;
    for (const c of list) {
      const res = g.join(c.name || `Bot ${++n}`, undefined, c.url ? [c.url] : []);
      if (!res.ok) { this.starting = false; return { ok: false, error: res.error }; }
      g.setConnected(res.player.token, true);
      this.bots.set(res.player.token, {
        name: res.player.name,
        goesOutIn: Math.max(0, Math.min(10, parseInt(c.goesOutIn, 10) || 0)),
        passRound: Math.max(0, Math.min(9, parseInt(c.passRound, 10) || 0)),
        disputes: !!c.disputes,
      });
    }
    this.fast = config.speed === 'fast';
    // demo games must not change the saved difficulty stats
    this.realStats = g.stats;
    g.stats = { get: (id) => this.realStats.get(id), record() {} };
    const res = g.start();
    if (res && res.ok === false) { this.starting = false; this.restoreStats(); return res; }
    this.starting = false;
    this.running = true;
    this.scheduled.clear();
    this.roundSeen = -1;
    this.message = 'Demo running';
    this.poll = setInterval(() => this.tick(), 400);
    return { ok: true };
  }

  restoreStats() {
    if (this.realStats) { this.game.stats = this.realStats; this.realStats = null; }
  }

  stop(msg) {
    clearInterval(this.poll);
    this.poll = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.running = false;
    this.restoreStats();
    this.message = msg || 'Stopped';
  }

  later(ms, fn) {
    const t = setTimeout(() => { this.timers.delete(t); if (this.running) fn(); }, ms);
    this.timers.add(t);
  }

  tick() {
    const g = this.game;
    if (!this.running) return;
    if (g.phase === 'lobby') return this.stop('Stopped (back at the start screen)');
    if (g.phase === 'finished') return this.stop('Demo finished');
    if (g.phase === 'intro') {
      if (this.fast && !this.introSkip) { this.introSkip = true; this.later(500, () => { g.skipIntro(); this.introSkip = false; }); }
      return;
    }
    if (g.phase === 'question') return this.answerRound();
    if (g.phase === 'reveal') {
      if (this.revealWait) return;
      this.revealWait = true;
      // wait for the TV's reveal sequence to finish (it tells the game), then pause and move on
      const waitDone = () => {
        if (!this.running) return;
        if (g.phase !== 'reveal') { this.revealWait = false; return; }
        if (!g.revealShown) { this.later(300, waitDone); return; }
        // bots flagged as disputers challenge their typed answer as soon as the verdict is on screen
        for (const [token, cfg] of this.bots) if (cfg.disputes) g.dispute(token);
        // then move on; if a dispute is waiting for the host, keep trying until it is settled
        const advance = () => {
          if (g.phase !== 'reveal') { this.revealWait = false; return; }
          const r = g.next();
          if (r && r.ok === false) { this.later(500, advance); return; }
          this.revealWait = false;
        };
        this.later(this.fast ? 600 : 4500, advance);
      };
      // nobody watching the TV? don't wait the full 25s fallback
      this.later(this.fast ? 1500 : 30000, () => g.revealDone());
      waitDone();
    }
  }

  answerRound() {
    const g = this.game;
    if (this.roundSeen !== g.roundIndex) { this.roundSeen = g.roundIndex; this.scheduled.clear(); }
    const round = g.roundIndex + 1;
    for (const [token, cfg] of this.bots) {
      const p = g.players.get(token);
      if (!p || p.status !== 'alive' || p.locked || this.scheduled.has(token)) continue;
      this.scheduled.add(token);
      const delay = this.fast ? rnd(300, 1500) : rnd(3000, 24000);
      this.later(delay, () => {
        if (g.phase !== 'question' || p.locked) return;
        if (cfg.passRound === round && g.usePass(token)) return;
        const q = g.question;
        const wrong = cfg.goesOutIn === round;
        if (q.input) {
          g.lock(token, wrong ? (cfg.disputes ? 'close enough' : 'no idea') : String(q.answers[0]));
        } else {
          let pick = q.answer;
          if (wrong) { const others = q.options.map((_, i) => i).filter((i) => i !== q.answer); pick = others[Math.floor(Math.random() * others.length)]; }
          g.select(token, pick);
          g.lock(token);
        }
      });
    }
  }
}

module.exports = { Autoplay };
