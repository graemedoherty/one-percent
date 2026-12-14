// All music and sound effects are synthesised here with the Web Audio API, so there are no audio files to download.
window.OPCAudio = (() => {
  let ctx = null;
  let master; let musicBus; let sfxBus; let noiseBuf;
  let musicOn = true;
  let sfxOn = true;
  let want = null; // track we should be playing once the browser lets us make sound
  let cur = null;
  let intensity = 0;
  let pump = null;

  const mtof = (n) => 440 * 2 ** ((n - 69) / 12);

  function init() {
    if (ctx !== null) return ctx;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ctx = false; return ctx; }
    master = ctx.createGain();
    master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = musicOn ? 0.5 : 0;
    musicBus.connect(master);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = sfxOn ? 1 : 0;
    sfxBus.connect(master);
    const len = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i += 1) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  const isRunning = () => !!(ctx && ctx.state === 'running');
  const now = () => ctx.currentTime;

  function unlock() {
    if (!init()) return false;
    if (ctx.state !== 'running') ctx.resume().then(() => { if (want) startTrack(want); }).catch(() => {});
    if (isRunning() && want && !cur) startTrack(want);
    return isRunning();
  }

  // ---------- building blocks ----------
  function tone(dest, freq, t, dur, o = {}) {
    const { type = 'sine', gain = 0.15, attack = 0.01, slideTo = null, filter = null } = o;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type || 'lowpass';
      f.frequency.value = filter.freq;
      osc.connect(f); f.connect(g);
    } else osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function noise(dest, t, dur, o = {}) {
    const { gain = 0.1, type = 'highpass', freq = 6000, q = 0.7, sweepTo = null, rise = false } = o;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    if (rise) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.95);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } else {
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  // ---------- music ----------
  const LOBBY = [[60, 64, 67, 72], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]];
  const TENSE_ROOT = [45, 41, 38, 40];
  const TENSE_PAD = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]];
  const VICT = [[60, 64, 67, 72], [65, 69, 72, 77], [67, 71, 74, 79], [60, 64, 67, 72]];

  const tracks = {
    // Warm, easy arpeggios for the lobby and the gaps between questions.
    lobby: {
      bpm: 96,
      step(c, i, t) {
        const ch = LOBBY[Math.floor(i / 8) % 4];
        const s = i % 8;
        tone(c.gain, mtof(ch[[0, 1, 2, 3, 2, 1, 2, 1][s]]), t, 0.45, { type: 'triangle', gain: 0.14 });
        if (s === 0 || s === 4) tone(c.gain, mtof(ch[0] - 24), t, 0.8, { gain: 0.3 });
        if (s === 0) {
          tone(c.gain, mtof(ch[1] - 12), t, 3.0, { gain: 0.07, attack: 0.5 });
          tone(c.gain, mtof(ch[2] - 12), t, 3.0, { gain: 0.06, attack: 0.5 });
        }
        if (s % 2 === 1) noise(c.gain, t, 0.05, { gain: 0.025, freq: 7500 });
      },
    },
    // Thinking music: a pulsing minor bass line with a ticking clock. Gets busier in the last 10 seconds.
    tense: {
      bpm: 112,
      step(c, i, t) {
        const bar = Math.floor(i / 8) % 4;
        const s = i % 8;
        const root = TENSE_ROOT[bar];
        const half = 60 / 112 / 4;
        if ([1, 0, 1, 1, 0, 1, 0, 1][s]) {
          tone(c.gain, mtof(root + (s === 3 ? 12 : 0)), t, 0.22, { type: 'sawtooth', gain: 0.17 + intensity * 0.05, filter: { type: 'lowpass', freq: 500 + intensity * 300 } });
        }
        if (s === 0) TENSE_PAD[bar].forEach((n) => tone(c.gain, mtof(n), t, 3.4, { type: 'triangle', gain: 0.05, attack: 0.6 }));
        tone(c.gain, s % 2 === 0 ? 2200 : 1500, t, 0.03, { type: 'square', gain: s % 2 === 0 ? 0.025 : 0.015 });
        noise(c.gain, t + half, 0.03, { gain: 0.02 + intensity * 0.02, freq: 8000 });
        if (intensity) tone(c.gain, mtof(root + 36), t, 0.1, { type: 'square', gain: 0.03, filter: { type: 'lowpass', freq: 2500 } });
      },
    },
    // Bright and brassy for the winner.
    victory: {
      bpm: 124,
      step(c, i, t) {
        const ch = VICT[Math.floor(i / 8) % 4];
        const s = i % 8;
        tone(c.gain, mtof(ch[[0, 1, 2, 3, 3, 2, 1, 2][s]]), t, 0.3, { type: 'sawtooth', gain: 0.07, filter: { type: 'lowpass', freq: 2200 } });
        if (s % 2 === 0) tone(c.gain, mtof(ch[0] - 24), t, 0.35, { gain: 0.3 });
        if (s === 0) ch.slice(0, 3).forEach((n) => tone(c.gain, mtof(n - 12), t, 2.0, { type: 'triangle', gain: 0.06, attack: 0.2 }));
        if (s % 2 === 1) noise(c.gain, t, 0.05, { gain: 0.03, freq: 7000 });
      },
    },
  };

  function startTrack(name) {
    if (!isRunning() || !tracks[name]) return;
    if (cur && cur.name === name) return;
    stopMusic(0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now());
    g.gain.linearRampToValueAtTime(1, now() + 0.6);
    g.connect(musicBus);
    cur = { name, tr: tracks[name], gain: g, step: 0, next: now() + 0.1 };
    if (!pump) pump = setInterval(tickMusic, 30);
  }

  function tickMusic() {
    if (!cur || !isRunning()) return;
    while (cur.next < now() + 0.25) {
      cur.tr.step(cur, cur.step, cur.next);
      cur.next += 60 / cur.tr.bpm / 2;
      cur.step += 1;
    }
  }

  function stopMusic(fade = 0.4) {
    if (!cur) return;
    const old = cur;
    cur = null;
    if (ctx) {
      old.gain.gain.cancelScheduledValues(now());
      old.gain.gain.setValueAtTime(Math.max(old.gain.gain.value, 0.0001), now());
      old.gain.gain.linearRampToValueAtTime(0.0001, now() + fade);
      setTimeout(() => { try { old.gain.disconnect(); } catch (e) { /* already gone */ } }, fade * 1000 + 4000);
    }
  }

  const music = {
    play(name) { want = name; if (isRunning()) startTrack(name); },
    stop(fade) { want = null; stopMusic(fade); },
    setIntensity(v) { intensity = v ? 1 : 0; },
  };

  // ---------- sound effects ----------
  const fx = (fn) => (...a) => { if (isRunning()) fn(...a); };
  const sfx = {
    join: fx(() => { const t = now(); tone(sfxBus, 660, t, 0.14); tone(sfxBus, 880, t + 0.1, 0.2); }),
    start: fx(() => { const t = now(); [392, 523, 659, 784].forEach((f, i) => tone(sfxBus, f, t + i * 0.11, 0.3, { type: 'triangle' })); }),
    urgent: fx(() => tone(sfxBus, 1400, now(), 0.09, { type: 'square', gain: 0.08 })),
    // Build-up while the answers are revealed.
    riser: fx((dur = 2) => {
      const t = now();
      noise(sfxBus, t, dur, { gain: 0.2, type: 'highpass', freq: 400, sweepTo: 9000, rise: true });
      tone(sfxBus, 180, t, dur, { type: 'sawtooth', gain: 0.07, slideTo: 900, filter: { type: 'lowpass', freq: 1800 } });
    }),
    drumRoll: fx((dur = 2) => {
      let t = now();
      const end = t + dur;
      let gap = 0.17;
      let g = 0.05;
      while (t < end) {
        noise(sfxBus, t, 0.09, { gain: g, type: 'bandpass', freq: 320, q: 0.8 });
        t += gap;
        gap = Math.max(0.045, gap * 0.92);
        g = Math.min(0.22, g * 1.06);
      }
    }),
    correct: fx(() => { const t = now(); [784, 1047, 1319].forEach((f, i) => tone(sfxBus, f, t + i * 0.07, 0.6, { gain: 0.12 })); }),
    // A big stage lamp being switched off.
    lightOut: fx(() => {
      const t = now();
      noise(sfxBus, t, 0.07, { gain: 0.28, type: 'bandpass', freq: 1800, q: 1 });
      tone(sfxBus, 140, t, 0.38, { gain: 0.5, slideTo: 38 });
      tone(sfxBus, 700, t + 0.02, 0.8, { type: 'sawtooth', gain: 0.09, slideTo: 70, filter: { type: 'lowpass', freq: 1600 } });
      tone(sfxBus, 1900, t + 0.05, 0.07, { type: 'square', gain: 0.03 });
      tone(sfxBus, 1500, t + 0.2, 0.07, { type: 'square', gain: 0.03 });
    }),
    win: fx(() => {
      const t = now();
      [523, 659, 784, 1047].forEach((f, i) => tone(sfxBus, f, t + i * 0.13, 0.5, { type: 'triangle', gain: 0.16 }));
      [523, 659, 784].forEach((f) => tone(sfxBus, f, t + 0.6, 1.4, { type: 'triangle', gain: 0.1, attack: 0.05 }));
    }),
    lose: fx(() => {
      const t = now();
      [311, 294, 277].forEach((f, i) => tone(sfxBus, f, t + i * 0.32, 0.4, { type: 'sawtooth', gain: 0.09, filter: { type: 'lowpass', freq: 900 } }));
      tone(sfxBus, 262, t + 0.96, 1.2, { type: 'sawtooth', gain: 0.09, slideTo: 196, filter: { type: 'lowpass', freq: 900 } });
    }),
  };

  function setMusicOn(on) {
    musicOn = on;
    if (init() && ctx) musicBus.gain.setTargetAtTime(on ? 0.5 : 0, now(), 0.08);
  }
  function setSfxOn(on) {
    sfxOn = on;
    if (init() && ctx) sfxBus.gain.setTargetAtTime(on ? 1 : 0, now(), 0.05);
  }

  return { unlock, isRunning, music, sfx, setMusicOn, setSfxOn, isMusicOn: () => musicOn, isSfxOn: () => sfxOn };
})();
