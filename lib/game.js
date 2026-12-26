'use strict';
// Pure game logic: no networking in here, so it is easy to test and tweak.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { matches, toNumber } = require('./marking');

const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐯', '🐧', '🐨', '🦉', '🐢', '🦋', '🐳', '🦖', '🐝', '🦔', '🐰', '🐵', '🦈', '🐞'];
const COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#748ffc', '#da77f2', '#f783ac', '#a9e34b'];

// Which difficulty tier (target % of 100 people who get it right) each round uses.
const PLANS = {
  5: [90, 70, 50, 30, 5],
  7: [90, 80, 60, 50, 30, 10, 1],
  10: [90, 80, 70, 60, 50, 40, 30, 20, 10, 1],
  11: [90, 80, 70, 60, 50, 40, 30, 20, 10, 5, 1],
};
const MAX_PLAYERS = 10;
const MAX_NAME = 24;
const INTRO_MS = 4200; // the "Here is the 90% question" card

function loadQuestions(dir) {
  const out = [];
  const seen = new Set();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const list = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const q of list) {
      const bad = (msg) => { throw new Error(`Question ${q.id || '?'} in ${file}: ${msg}`); };
      if (!q.id || seen.has(q.id)) bad('missing or duplicate id');
      if (typeof q.tier !== 'number') bad('tier must be a number');
      if (!q.text) bad('missing text');
      if (q.input !== undefined) {
        if (q.input !== 'text' && q.input !== 'number') bad('input must be "text" or "number"');
        if (!Array.isArray(q.answers) || !q.answers.length || !q.answers.every((a) => typeof a === 'string' && a.trim())) bad('open questions need an answers list');
        if (q.options !== undefined) bad('open questions must not have options');
        if (q.optionImages !== undefined || q.optionEmoji !== undefined) bad('open questions cannot have optionImages/optionEmoji');
        if (q.input === 'number' && !q.answers.every((a) => !Number.isNaN(toNumber(a)))) bad('number answers must be numbers');
      } else {
        if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) bad('needs 2-6 options');
        if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) bad('answer index out of range');
      }
      const imgOk = (url) => typeof url === 'string' && url.startsWith('/qimg/') && fs.existsSync(path.join(dir, 'img', url.slice(6)));
      if (q.image !== undefined && !imgOk(q.image)) bad('image file not found');
      if (q.images !== undefined && (!Array.isArray(q.images) || !q.images.every(imgOk))) bad('images must list existing image files');
      for (const k of ['image2', 'answerImage2']) if (q[k] !== undefined && !imgOk(q[k])) bad(k + ' file not found');
      if (q.input === undefined && q.optionImages !== undefined && (!Array.isArray(q.optionImages) || q.optionImages.length !== q.options.length || !q.optionImages.every(imgOk))) bad('optionImages must list one existing image per option');
      if (q.input === undefined && q.optionEmoji !== undefined && (!Array.isArray(q.optionEmoji) || q.optionEmoji.length !== q.options.length)) bad('optionEmoji must list one emoji per option');
      seen.add(q.id);
      out.push(q);
    }
  }
  return out;
}

class Stats {
  constructor(file) {
    this.file = file;
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* first run */ }
  }
  get(id) { return this.data[id] || { asked: 0, correct: 0 }; }
  record(id, asked, correct) {
    const s = this.get(id);
    this.data[id] = { asked: s.asked + asked, correct: s.correct + correct };
    this.save();
  }
  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) {
      console.error('Could not save stats:', e.message);
    }
  }
}

class Game extends EventEmitter {
  constructor({ questions, statsFile }) {
    super();
    this.questions = questions;
    this.stats = new Stats(statsFile);
    this.settings = { timerSeconds: 60, rounds: 11 }; // fixed: eleven rounds, 90% down to 1%, with a one-minute guide timer
    this.players = new Map(); // secret token -> player
    this.resetGameFields();
    this.phase = 'lobby';
  }

  resetGameFields() {
    clearTimeout(this.timer);
    clearTimeout(this.earlyTimer);
    clearTimeout(this.revealTimer);
    clearTimeout(this.introTimer);
    this.revealShown = true;
    this.disputes = new Map(); // player id -> { id, typed, status: 'pending' | 'rejected' } for the current reveal
    this.tiers = [];
    this.queue = [];
    this.roundIndex = -1;
    this.question = null;
    this.endsAt = 0;
    this.reveal = null;
    this.gameOver = false;
    this.startedWith = 0;
    this.standings = null;
  }

  change() { this.emit('change'); }
  playerList() { return [...this.players.values()]; }
  alivePlayers() { return this.playerList().filter((p) => p.status === 'alive'); }

  // ---------- players ----------
  // avatars: one portrait URL, or several when a team shares a phone (stored comma-separated).
  join(rawName, token, avatars) {
    const urls = [].concat(avatars || []).filter(Boolean);
    const avatarStr = urls.join(',');
    const takenBy = (self) => this.playerList().some((o) => o !== self && o.avatar.split(',').some((u) => urls.includes(u)));
    // a face picked on the phone always wins over whatever avatar the player had (unless someone else is already wearing it)
    const wear = (p) => { if (urls.length && p.avatar !== avatarStr && !takenBy(p)) p.avatar = avatarStr; };
    if (token && this.players.has(token)) {
      const p = this.players.get(token);
      wear(p);
      this.change();
      return { ok: true, player: p };
    }
    const name = String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
    if (!name) return { ok: false, error: urls.length ? 'Please enter a name.' : 'Tap your face first.' };
    const lower = name.toLowerCase();
    for (const p of this.players.values()) {
      if (p.name.toLowerCase() !== lower) continue;
      if (!p.connected) { wear(p); this.change(); return { ok: true, player: p }; } // phone lost its token: let them reclaim
      return { ok: false, error: 'That name is already taken.' };
    }
    if (this.players.size >= MAX_PLAYERS) return { ok: false, error: 'The game is full.' };
    if (urls.length && takenBy(null)) return { ok: false, error: 'Someone has already picked one of those faces.' };
    const used = new Set(this.playerList().map((p) => p.avatar));
    const free = AVATARS.filter((a) => !used.has(a));
    const pool = free.length ? free : AVATARS;
    const p = {
      id: crypto.randomBytes(4).toString('hex'),
      token: crypto.randomUUID(),
      name,
      avatar: urls.length ? avatarStr : pool[Math.floor(Math.random() * pool.length)],
      passes: 1,
      color: COLORS[this.players.size % COLORS.length],
      connected: false,
      status: this.phase === 'lobby' ? 'alive' : 'watching',
      selection: null, locked: false, lastCorrect: null, correct: 0, outRound: null,
    };
    this.players.set(p.token, p);
    this.change();
    return { ok: true, player: p };
  }

  setConnected(token, connected) {
    const p = this.players.get(token);
    if (!p) return;
    p.connected = connected;
    this.change();
  }

  kick(id) {
    for (const [token, p] of this.players) {
      if (p.id === id) {
        this.players.delete(token);
        this.disputes.delete(id);
        this.emit('kicked', token);
        this.change();
        return true;
      }
    }
    return false;
  }

  setSettings({ timerSeconds, rounds }) {
    if (this.phase !== 'lobby') return;
    const t = Number(timerSeconds);
    if (Number.isFinite(t) && t >= 10 && t <= 180) this.settings.timerSeconds = Math.round(t);
    if (PLANS[rounds]) this.settings.rounds = Number(rounds);
    this.change();
  }

  // ---------- answering ----------
  // Multiple choice: choice is an option index. Open question: choice is the typed text.
  select(token, choice) {
    const p = this.players.get(token);
    if (!p || this.phase !== 'question' || p.locked) return;
    if (this.question.input) {
      if (typeof choice !== 'string') return;
      const text = choice.replace(/\s+/g, ' ').trim().slice(0, 40);
      p.selection = text || null;
    } else {
      if (!Number.isInteger(choice) || choice < 0 || choice >= this.question.options.length) return;
      p.selection = choice;
    }
    this.change();
  }

  lock(token, text) {
    const p = this.players.get(token);
    if (!p || this.phase !== 'question' || p.locked) return;
    if (this.question.input && typeof text === 'string') this.select(token, text); // typed answer arrives with the lock-in
    if (p.selection === null) return;
    p.locked = true;
    this.checkAllIn();
    this.change();
  }

  // Everyone still playing has an answer (or a pass) in: the round ends. The clock is only a guide.
  checkAllIn() {
    const alive = this.alivePlayers().filter((a) => a.connected);
    if (alive.length && alive.every((a) => a.locked)) {
      clearTimeout(this.earlyTimer);
      this.earlyTimer = setTimeout(() => this.endQuestion(), 900);
    }
  }

  isFinalRound() { return this.roundIndex >= this.queue.length - 1; }

  // Every contestant starts with one pass. Playing it skips the question safely. Not allowed on the 1% question.
  usePass(token) {
    const p = this.players.get(token);
    if (!p || this.phase !== 'question' || p.locked || p.status !== 'alive' || p.passes < 1 || this.isFinalRound()) return false;
    p.passes -= 1;
    p.passed = true;
    p.selection = null;
    p.locked = true;
    this.checkAllIn();
    this.change();
    return true;
  }

  isCorrect(q, sel) {
    if (sel === null || sel === undefined) return false;
    return q.input ? matches(q, sel) : sel === q.answer;
  }

  // ---------- game flow ----------
  pickQuestions(plan) {
    // QUESTIONS=id1,id2,... npm start  plays exactly those questions, in that order (handy for trying new ones).
    if (process.env.QUESTIONS) {
      const wanted = process.env.QUESTIONS.split(',').map((x) => x.trim()).filter(Boolean);
      const chosen = wanted.map((id) => this.questions.find((q) => q.id === id)).filter(Boolean);
      if (chosen.length) return chosen;
    }
    const used = new Set();
    const usedKinds = new Set(); // never ask two puzzles of the same style in one game (no two "count the letters")
    const out = [];
    for (const tier of plan) {
      let pool = this.questions.filter((q) => Math.abs(q.tier - tier) <= 5 && !used.has(q.id)); // a tier also borrows questions within 5% of it
      if (!pool.length) {
        const rest = this.questions.filter((q) => !used.has(q.id));
        if (!rest.length) break;
        const nearest = Math.min(...rest.map((q) => Math.abs(q.tier - tier)));
        pool = rest.filter((q) => Math.abs(q.tier - tier) === nearest);
      }
      // Prefer questions the family has seen least; random among ties.
      const ranked = pool
        .map((q) => ({ q, repeat: q.kind && usedKinds.has(q.kind) ? 1 : 0, asked: this.stats.get(q.id).asked, r: Math.random() }))
          .sort((a, b) => (b.q.family ? 1 : 0) - (a.q.family ? 1 : 0) || (a.q.family && b.q.family ? Math.abs(a.q.tier - tier) - Math.abs(b.q.tier - tier) : 0) || a.repeat - b.repeat || a.asked - b.asked || a.r - b.r);
      out.push(ranked[0].q);
      used.add(ranked[0].q.id);
      if (ranked[0].q.kind) usedKinds.add(ranked[0].q.kind);
    }
    return out;
  }

  start() {
    if (this.phase !== 'lobby') return { ok: false, error: 'A game is already running.' };
    const contenders = this.playerList().filter((p) => p.connected);
    if (!contenders.length) return { ok: false, error: 'Wait for at least one player to join.' };
    this.resetGameFields();
    for (const p of this.players.values()) {
      p.status = p.connected ? 'alive' : 'watching';
      p.correct = 0; p.outRound = null; p.selection = null; p.locked = false; p.lastCorrect = null; p.passes = 1; p.passed = false; p.stake = false;
    }
    this.startedWith = contenders.length;
    this.tiers = PLANS[this.settings.rounds];
    this.queue = this.pickQuestions(this.tiers);
    this.beginQuestion();
    return { ok: true };
  }

  tierFor(i) { return this.tiers[i] !== undefined ? this.tiers[i] : (this.queue[i] ? this.queue[i].tier : null); }

  beginQuestion() {
    this.roundIndex += 1;
    this.question = this.queue[this.roundIndex];
    this.reveal = null;
    this.disputes = new Map();
    for (const p of this.players.values()) { p.selection = null; p.locked = false; p.lastCorrect = null; p.passed = false; }
    // First the "Here is the 90% question" card, then the question itself.
    this.phase = 'intro';
    this.endsAt = 0;
    clearTimeout(this.timer);
    clearTimeout(this.earlyTimer);
    clearTimeout(this.introTimer);
    this.introTimer = setTimeout(() => this.startRound(), INTRO_MS);
    this.change();
  }

  skipIntro() { if (this.phase === 'intro') this.startRound(); }

  startRound() {
    if (this.phase !== 'intro') return;
    clearTimeout(this.introTimer);
    this.phase = 'question';
    this.endsAt = Date.now() + this.settings.timerSeconds * 1000;
    this.change();
  }

  forceReveal() { if (this.phase === 'intro') this.startRound(); else if (this.phase === 'question') this.endQuestion(); }

  endQuestion() {
    if (this.phase !== 'question') return;
    clearTimeout(this.timer);
    clearTimeout(this.earlyTimer);
    const q = this.question;
    const round = this.roundIndex;
    const all = this.playerList();
    const counts = q.input ? null : q.options.map(() => 0);
    let correctCount = 0;
    let participants = 0;

    for (const p of all) {
      p.lastCorrect = p.passed ? null : this.isCorrect(q, p.selection);
      if (counts && !p.passed && p.selection !== null) counts[p.selection] += 1;
      if (!p.passed && (p.connected || p.selection !== null)) {
        participants += 1;
        if (p.lastCorrect) correctCount += 1;
      }
      if (p.lastCorrect) p.correct += 1;
    }

    const aliveBefore = this.alivePlayers();
    const wrong = aliveBefore.filter((p) => !p.passed && !p.lastCorrect);
    const passers = aliveBefore.filter((p) => p.passed);
    const allOut = aliveBefore.length > 0 && wrong.length === aliveBefore.length;
    const finalRound = round >= this.queue.length - 1;
    // Reaching the 1% question with the pass still unused: you keep your stake even if you get it wrong.
    for (const p of wrong) { p.status = 'out'; p.outRound = round; if (finalRound && p.passes > 0) p.stake = true; }
    const survivors = this.alivePlayers();

    const isLast = round >= this.queue.length - 1;
    let endReason = null;
    if (allOut) endReason = 'all-out';
    else if (isLast) endReason = 'finished';
    else if (survivors.length === 1 && this.startedWith > 1) endReason = 'last-standing';
    this.gameOver = endReason !== null;

    this.stats.record(q.id, participants, correctCount);
    const allTime = this.stats.get(q.id);

    this.reveal = {
      correct: q.input ? null : q.answer,
      answerText: q.input ? q.answers[0] : null,
      acceptedAnswers: q.input ? q.answers : null,
      explanation: q.explanation || '',
      answerSpoken: q.spoken || null,
      answerImage2: q.answerImage2 || null,
      target: this.tierFor(round),
      passed: passers.map((p) => p.name),
      counts,
      correctCount,
      participants,
      eliminated: wrong.map((p) => p.name),
      survivors: survivors.map((p) => p.name),
      allTime,
      gameOver: this.gameOver,
      endReason,
      winners: endReason && endReason !== 'all-out' ? survivors.map((p) => p.name) : [],
      jointOut: allOut ? aliveBefore.map((p) => p.name) : [],
    };
    this.phase = 'reveal';
    // Phones wait ("eyes on the TV") until the host screen has finished its lights-out sequence.
    // If the host screen never reports back, release them after 25 seconds.
    this.revealShown = false;
    clearTimeout(this.revealTimer);
    this.revealTimer = setTimeout(() => this.revealDone(), 25000);
    this.change();
  }

  revealDone() {
    if (this.phase !== 'reveal' || this.revealShown) return;
    this.revealShown = true;
    clearTimeout(this.revealTimer);
    this.change();
  }

  // Host override for a typed answer that was right but not recognised (during the reveal only).
  reinstate(id) {
    if (this.phase !== 'reveal' || !this.reveal) return false;
    const p = this.playerList().find((x) => x.id === id);
    if (!p || p.status !== 'out' || p.outRound !== this.roundIndex) return false;
    p.status = 'alive'; p.outRound = null; p.lastCorrect = true; p.correct += 1;
    this.disputes.delete(p.id);
    const r = this.reveal;
    r.eliminated = r.eliminated.filter((n) => n !== p.name);
    r.correctCount += 1;
    const survivors = this.alivePlayers();
    r.survivors = survivors.map((x) => x.name);
    const isLast = this.roundIndex >= this.queue.length - 1;
    r.endReason = isLast ? 'finished' : (survivors.length === 1 && this.startedWith > 1 ? 'last-standing' : null);
    r.jointOut = [];
    r.gameOver = this.gameOver = r.endReason !== null;
    r.winners = r.endReason ? r.survivors : [];
    this.stats.record(this.question.id, 0, 1);
    r.allTime = this.stats.get(this.question.id);
    this.change();
    return true;
  }

  // ---------- disputes ----------
  // A player knocked out on a typed answer can ask the host to look again, once the verdict is on screen.
  canDispute(p) {
    return this.phase === 'reveal' && this.revealShown && !!(this.question && this.question.input)
      && p.status === 'out' && p.outRound === this.roundIndex && p.selection !== null && !this.disputes.has(p.id);
  }

  dispute(token) {
    const p = this.players.get(token);
    if (!p || !this.canDispute(p)) return false;
    this.disputes.set(p.id, { id: p.id, typed: p.selection, status: 'pending' });
    this.change();
    return true;
  }

  pendingDisputes() { return [...this.disputes.values()].filter((d) => d.status === 'pending'); }

  // Host verdict. Accepting also lets back in anyone else who typed the same thing this round.
  resolveDispute(id, accept) {
    const d = this.disputes.get(id);
    if (!d || d.status !== 'pending' || this.phase !== 'reveal') return false;
    if (!accept) { d.status = 'rejected'; this.change(); return true; }
    const key = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '');
    const typed = key(d.typed);
    this.reinstate(id);
    for (const o of this.playerList()) {
      if (o.status === 'out' && o.outRound === this.roundIndex && o.selection !== null && key(o.selection) === typed) this.reinstate(o.id);
    }
    return true;
  }

  next() {
    if (this.phase !== 'reveal') return { ok: true };
    if (this.pendingDisputes().length) return { ok: false, error: 'There is a dispute waiting. Accept or reject it first.' };
    clearTimeout(this.revealTimer);
    this.revealShown = true;
    if (this.gameOver) {
      this.phase = 'finished';
      this.standings = this.buildStandings();
      this.change();
    } else {
      this.beginQuestion();
    }
    return { ok: true };
  }

  buildStandings() {
    const score = (p) => (p.status === "alive" ? 1e6 : (p.outRound ?? -1) + 1) * 1000 + (p.status === "alive" ? 0 : p.correct);
    const players = this.playerList().filter((p) => p.status !== 'watching');
    players.sort((a, b) => score(b) - score(a));
    let rank = 0;
    let prev = null;
    return players.map((p, i) => {
      if (score(p) !== prev) rank = i + 1;
      prev = score(p);
      return { name: p.name, avatar: p.avatar, color: p.color, rank, correct: p.correct, survived: p.status === 'alive', stake: !!p.stake, outRound: p.outRound === null ? null : p.outRound + 1 };
    });
  }

  reset() {
    this.resetGameFields();
    for (const p of this.players.values()) {
      p.status = 'alive'; p.correct = 0; p.outRound = null; p.selection = null; p.locked = false; p.lastCorrect = null; p.passes = 1; p.passed = false; p.stake = false;
    }
    this.phase = 'lobby';
    this.change();
  }

  // ---------- state sent to screens ----------
  totalRounds() { return this.queue.length || PLANS[this.settings.rounds].length; }
  endsInMs() { return this.phase === 'question' ? Math.max(0, this.endsAt - Date.now()) : 0; }
  questionView() {
    const q = this.question;
    if (!q || this.phase === 'intro') return null; // the question stays hidden behind the intro card
    return { id: q.id, text: q.text, input: q.input || null, options: q.options || null, image: q.image || null, image2: q.image2 || null, images: q.images || null, puzzle: q.puzzle || null, puzzleSpoken: q.puzzleSpoken === undefined ? null : q.puzzleSpoken, speakPuzzle: !!q.speakPuzzle, tiles: !!q.tiles, big: !!q.big, optionImages: q.optionImages || null, optionEmoji: q.optionEmoji || null };
  }

  hostState() {
    const players = this.playerList().map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, color: p.color, status: p.status, connected: p.connected,
      answered: this.phase === 'question' && p.selection !== null,
      locked: this.phase === 'question' && p.locked,
      passed: (this.phase === 'question' || this.phase === 'reveal') && !!p.passed,
      hasPass: p.passes > 0 && p.status === 'alive',
      correct: p.correct,
      lastCorrect: this.phase === 'reveal' ? p.lastCorrect : null,
      choice: this.phase === 'reveal' && !(this.question && this.question.input) ? p.selection : null,
      typed: this.phase === 'reveal' && this.question && this.question.input ? p.selection : null,
      justOut: this.phase === 'reveal' && p.outRound === this.roundIndex,
    }));
    return {
      phase: this.phase,
      settings: this.settings,
      roundNo: this.roundIndex + 1,
      totalRounds: this.totalRounds(),
      tier: this.tierFor(this.roundIndex),
      tiers: this.tiers,
      players,
      question: this.questionView(),
      endsInMs: this.endsInMs(),
      reveal: this.reveal,
      disputes: this.phase === 'reveal' ? this.pendingDisputes().map((d) => { const p = this.playerList().find((x) => x.id === d.id); return p && { id: p.id, name: p.name, avatar: p.avatar, typed: d.typed }; }).filter(Boolean) : [],
      standings: this.standings,
    };
  }

  playerState(token) {
    const p = this.players.get(token);
    if (!p) return null;
    const suspense = this.phase === 'reveal' && !this.revealShown;
    const r = suspense ? null : this.reveal;
    return {
      phase: this.phase,
      suspense,
      roundNo: this.roundIndex + 1,
      totalRounds: this.totalRounds(),
      tier: this.tierFor(this.roundIndex),
      canPass: this.phase === 'question' && p.passes > 0 && p.status === 'alive' && !p.locked && !this.isFinalRound(),
      finalRound: this.phase !== 'lobby' && this.isFinalRound(),
      playerCount: this.players.size,
      timerSeconds: this.settings.timerSeconds,
      canDispute: this.canDispute(p),
      dispute: this.phase === 'reveal' && this.disputes.has(p.id) ? this.disputes.get(p.id).status : null,
      me: { name: p.name, avatar: p.avatar, color: p.color, status: p.status, selection: p.selection, locked: p.locked, passed: !!p.passed, passes: p.passes, stake: !!p.stake, lastCorrect: p.lastCorrect, correct: p.correct },
      question: this.questionView(),
      endsInMs: this.endsInMs(),
      reveal: r && { correct: r.correct, answerText: r.answerText, explanation: r.explanation, answerSpoken: r.answerSpoken, answerImage2: r.answerImage2, target: r.target, correctCount: r.correctCount, participants: r.participants, gameOver: r.gameOver, endReason: r.endReason, winners: r.winners, eliminated: r.eliminated },
      standings: this.standings,
    };
  }
}

module.exports = { Game, loadQuestions, PLANS };
