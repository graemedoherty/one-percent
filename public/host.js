(() => {
  const { esc, letters, avatar } = window.OPC;
  const A = window.OPCAudio;
  const V = window.OPCVoice;
  const $app = document.getElementById('app');
  const $stage = document.getElementById('stage');
  const $unlock = document.getElementById('unlock');
  const socket = io('/host');

  let state = null;
  let info = { joinUrl: '', qr: '' };
  let endAt = 0;
  let lastKey = '';
  let lastBeepSec = null;
  let seq = null; // the staged reveal: answer, percentage, then lights going out one by one

  const shuffle = (a) => { const x = [...a]; for (let i = x.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

  // ---------- reveal sequence ----------
  const T_CORRECT = 3800; // "Time's up" and a long drum roll of tension, then the right answer and the percentage
  const T_FIRST_OUT = 6400; // then the first light goes out
  const T_BETWEEN = 1400; // and one more every 1.4 seconds

  function makeSeq(done) {
    const justOut = state.players.filter((p) => p.justOut).map((p) => p.id);
    return { round: state.roundNo, outIds: shuffle(justOut), off: new Set(done ? justOut : []), correct: done, panel: done, done, timers: [], animateUntil: 0 };
  }
  const at = (ms, fn) => { seq.timers.push(setTimeout(fn, ms)); };
  function cancelSeq() { if (seq) seq.timers.forEach(clearTimeout); seq = null; }

  function startSeq() {
    seq = makeSeq(false);
    A.music.stop(0.3);
    A.sfx.riser(3.6);
    A.sfx.drumRoll(3.6);
    at(T_CORRECT, () => { seq.correct = true; seq.panel = true; seq.animateUntil = Date.now() + 2000; A.sfx.correct(); speakAnswer(state); render(); renderStage(); });
    seq.outIds.forEach((id, i) => at(T_FIRST_OUT + i * T_BETWEEN, () => extinguish(id)));
    const end = seq.outIds.length ? T_FIRST_OUT + (seq.outIds.length - 1) * T_BETWEEN + 1500 : T_CORRECT + 1800;
    at(end, finishSeq);
  }

  function extinguish(id) {
    if (!seq) return;
    seq.off.add(id);
    A.sfx.lightOut();
    const gone = state.players.find((p) => p.id === id);
    if (gone) speakOut(gone.name);
    const el = $stage.querySelector(`[data-pid="${id}"]`);
    if (el) el.classList.add('dying');
    renderStage();
  }

  function finishSeq() {
    if (!seq || seq.done) return;
    seq.timers.forEach(clearTimeout);
    seq.done = true;
    seq.off = new Set(seq.outIds);
    if (!seq.panel) seq.animateUntil = Date.now() + 2000;
    seq.correct = true;
    seq.panel = true;
    const r = state.reveal;
    if (r.endReason === 'all-out') A.sfx.lose();
    else if (r.gameOver && r.winners.length) A.sfx.win();
    socket.emit('revealDone');
    syncMusic();
    render();
    renderStage();
  }

  // ---------- spoken host ----------
  const VT = window.OPCVoiceText;
  const clip = (name) => `/voice/${name}.mp3`;
  function speakQuestion(s) {
    const q = s.question;
    if (!q) return;
    V.stop();
    V.say(VT.questionText(s.tier, q), q.id ? clip(`q-${q.id}-${s.tier}`) : null);
  }
  function speakAnswer(s) {
    const r = s.reveal, q = s.question;
    if (!r) return;
    const a = VT.answerWords(r.answerText, q && q.options, r.correct, r.answerSpoken);
    if (!a) return;
    V.stop();
    V.say(VT.answerLine(a), q && q.id ? clip(`a-${q.id}`) : null);
  }
  const speakOut = (name) => V.say(VT.outLine(name), clip(`out-${VT.slug(name)}`));

  // ---------- music ----------
  function syncMusic() {
    if (!state) return;
    const p = state.phase;
    if (p === 'lobby') A.music.play('lobby');
    else if (p === 'intro') A.music.play('lobby');
    else if (p === 'question') A.music.play('tense');
    else if (p === 'reveal') { if (seq && seq.done) A.music.play('lobby'); else A.music.stop(0.3); }
    else if (p === 'finished') A.music.play(state.standings && state.standings.some((x) => x.survived) ? 'victory' : 'lobby');
  }

  // ---------- socket ----------
  socket.on('info', (i) => { info = i; lastKey = ''; render(); });
  socket.on('connect_error', (e) => {
    $app.innerHTML = `<section class="fin"><h1>Can't open the host screen</h1><p class="sub">${esc(e.message)}</p></section>`;
  });
  socket.on('state', (s) => {
    const prev = state;
    state = s;
    endAt = Date.now() + s.endsInMs;
    if (prev && s.phase === 'lobby' && prev.phase === 'lobby' && prev.players.length < s.players.length) A.sfx.join();
    if (prev && prev.phase !== s.phase && s.phase === 'intro') A.sfx.start();
    if (prev && s.phase === 'question' && (prev.phase !== 'question' || prev.roundNo !== s.roundNo)) speakQuestion(s);
    else if (prev && prev.phase === 'question' && s.phase !== 'question') V.stop();
    if (prev && prev.phase !== 'finished' && s.phase === 'finished') {
      const w = (s.standings || []).filter((x) => x.survived).map((x) => x.name);
      V.stop();
      if (w.length) VT.winParts(w).forEach((p) => V.say(p.text, clip(p.key)));
      else V.say(VT.loseLine(), clip('lose'));
    }
    if (s.phase === 'reveal') {
      if (!seq || seq.round !== s.roundNo) {
        cancelSeq();
        if (prev && prev.phase === 'question') startSeq();
        else seq = makeSeq(true); // the host page was reloaded mid-reveal: show the final picture straight away
      }
    } else if (seq) cancelSeq();
    render();
    renderStage();
    syncMusic();
  });

  // ---------- main views ----------
  function lobbyView() {
    const s = state;
    const here = s.players.filter((p) => p.connected).length;
    const family = info.family || [];
    // The strip along the bottom: every family portrait (dim until that person joins), then anyone else who joined.
    const byAvatar = new Map();
    s.players.forEach((p) => String(p.avatar).split(',').forEach((u) => byAvatar.set(u, p)));
    const pods = family.map((f) => ({ f, p: byAvatar.get(f.url) }));
    const known = new Set(family.map((f) => f.url));
    s.players.filter((p) => !String(p.avatar).split(',').some((u) => known.has(u))).forEach((p) => pods.push({ f: null, p }));
    const podHtml = pods.map(({ f, p }) => `
      <li class="fp${p ? ' on' : ''}${p && !p.connected ? ' away' : ''}">
        <div class="ph">${f ? `<img src="${esc(f.url)}" alt="">` : avatar(p.avatar)}</div>
        <div class="fn">${esc(p ? ((f && f.name) || p.name) : (f && f.name) || '')}</div>${p && String(p.avatar).includes(',') ? `<div class="tm">with ${esc(p.name.split(/ & |, /).filter((n) => n !== (f && f.name)).join(' & '))}</div>` : ''}
        ${p ? `<button class="x" data-act="kick" data-id="${esc(p.id)}" title="Remove ${esc(p.name)}" aria-label="Remove ${esc(p.name)}">&times;</button>` : ''}
      </li>`).join('');
    return `
      <section class="cover">
        <div class="ttl">
          <div class="bigrow"><div class="lw"><div class="the gold">The Doherty</div><div class="fam gold">Family</div></div><div class="one gold">1</div><div class="words"><div class="pc gold">Percent</div><div class="club gold">Club</div></div></div>
          <div class="special">Christmas Special</div>
        </div>
        <div class="joinbox">
          ${info.qr ? `<img class="qr qr-subtle" src="${info.qr}" alt="QR code to join the game">` : ''}
          ${info.qrClassic ? `<img class="qr qr-classic" src="${info.qrClassic}" alt="" aria-hidden="true">` : ''}
          <div class="jt"><small>Scan to join</small></div>
        </div>
        <div class="controls">
          <div class="startrow"><button class="go" data-act="start"${here ? '' : ' disabled'}>Start the game</button><span class="kbd">or press <b>Space</b> &middot; ${here} ${here === 1 ? 'player' : 'players'} ready</span></div>
        </div>
        <ul class="strip">${podHtml}</ul>
      </section>`;
  }

  const isVisual = (q) => !!(q.image || q.optionImages || q.optionEmoji);
  const hasTiles = (q) => !!(q.optionImages || q.optionEmoji || q.tiles);

  // The question picture: one box, or two separate boxes side by side (spot the difference).
  const picHtml = (q, second) => !q.image ? '' : q.images ? `<div class="pair trio">${q.images.map((u) => `<div class="qimg"><img src="${esc(u)}" alt=""></div>`).join('')}</div>` : second
    ? `<div class="pair"><div class="qimg"><img src="${esc(q.image)}" alt=""></div><div class="qimg"><img src="${esc(second)}" alt=""></div></div>`
    : `<div class="qimg"><img src="${esc(q.image)}" alt=""></div>`;

  // One answer box. Text-only questions look exactly as before; picture questions add an emoji or an image.
  function optHtml(q, i, cls, picks) {
    const art = q.optionEmoji ? `<span class="em">${q.optionEmoji[i]}</span>` : q.optionImages ? `<img src="${esc(q.optionImages[i])}" alt="">` : '';
    const label = q.options[i] ? `<span class="txt">${esc(q.options[i])}</span>` : '';
    return `<div class="opt${cls}"><b>${letters[i]}</b>${art}${label}${picks || ''}</div>`;
  }
  const rowClasses = (q) => `${isVisual(q) ? ' row' : ''}${hasTiles(q) ? ' tiles' : ''}${hasTiles(q) && !q.image ? ' big' : ''}`;

  // Top of the screen: which question we are on, and where it sits on the 90% to 1% ladder.
  function ladderHtml(tension) {
    const s = state;
    const tiers = s.tiers && s.tiers.length ? s.tiers : [s.tier];
    return `<div class="ladder">
      <div class="where"><span class="tierbig gold">${s.tier}%</span><span class="qn">Question ${s.roundNo} of ${s.totalRounds}</span></div>
      ${tension ? '<div class="timesup">Time&rsquo;s up</div>' : `<ol class="rungs">${tiers.map((t, i) => `<li class="${i < s.roundNo - 1 ? 'done' : i === s.roundNo - 1 ? 'now' : ''}">${t}%</li>`).join('')}</ol>`}
    </div>`;
  }

  function introView() {
    const s = state;
    const last = s.tier === 1;
    return `
      <section class="intro">
        <div class="kick2">${last ? 'Now, the final question' : 'Here is the'}</div>
        <div class="pctbig gold">${s.tier}<span>%</span></div>
        <div class="kick2">question</div>
        <div class="introsub">Question ${s.roundNo} of ${s.totalRounds}${last ? ' &middot; no passes on this one' : ''}</div>
      </section>`;
  }

  function questionView() {
    const s = state;
    const q = s.question;
    const alive = s.players.filter((p) => p.status === 'alive');
    const done = alive.filter((p) => p.locked).length;
    return `
      <section class="q${isVisual(q) ? ' visual' : ''}${q.input && !q.image ? ' typed' : ''}${q.puzzle ? ' puzzled' : ''}">
        ${ladderHtml()}
        <div class="bar" id="bar"><i id="barfill"></i></div>
        <div class="top">
          <span class="meta">${done} of ${alive.length} answers in<button class="link" data-act="reveal">Reveal now</button></span>
          <span id="secs" class="time">&nbsp;</span>
        </div>
        <h2 class="qtext${q.text.length > 220 ? ' long' : ''}">${esc(q.text)}</h2>
        ${q.puzzle ? `<div class="puzzle${q.puzzle.includes('\n') ? ' multi' : ''}">${esc(q.puzzle)}</div>` : ''}
        ${picHtml(q, q.image2)}
        ${q.input
    ? ''
    : `<div class="opts grid${rowClasses(q)}" style="--n:${q.options.length}">
          ${q.options.map((o, i) => optHtml(q, i, '')).join('')}
        </div>`}
      </section>`;
  }

  function revealView() {
    const s = state;
    const q = s.question;
    const r = s.reveal;
    const sq = seq || makeSeq(true);
    const byChoice = (q.options || []).map(() => []);
    s.players.forEach((p) => { if (p.choice !== null && p.choice !== undefined) byChoice[p.choice].push(p); });
    const disputes = s.disputes || [];
    const disputing = new Set(disputes.map((d) => d.id));
    const typedOut = q.input ? s.players.filter((p) => p.justOut && p.typed && !disputing.has(p.id)) : [];
    const next = r.gameOver ? 'See the results' : 'Next question';
    const pickHtml = (i) => `<span class="picks">${sq.correct ? byChoice[i].map((p) => `<span title="${esc(p.name)}">${avatar(p.avatar)}</span>`).join('') : ''}</span>`;
    const stateCls = (i) => (sq.correct ? (i === r.correct ? ' right' : ' plain') : '');
    const answerBox = q.input
      ? `<div class="openq ans"><span class="small">The answer</span><span class="big">${sq.correct ? esc(r.answerText) : '?'}</span>${sq.correct && r.acceptedAnswers && r.acceptedAnswers.length > 1 ? `<span class="small">Also accepted: ${esc(r.acceptedAnswers.slice(1).join(', '))}</span>` : ''}</div>`
      : '';
    const options = q.input ? answerBox : (isVisual(q) || q.tiles)
      ? `<div class="opts grid${rowClasses(q)}" style="--n:${q.options.length}">${q.options.map((o, i) => optHtml(q, i, stateCls(i), pickHtml(i))).join('')}</div>`
      : `<div class="opts list">${q.options.map((o, i) => `
              <div class="opt${stateCls(i)}"><b>${letters[i]}</b><span class="txt">${esc(o)}</span>${pickHtml(i)}</div>`).join('')}
          </div>`;
    return `
      <section class="rv">
        <div class="left">
          ${ladderHtml(!sq.correct)}
          <h2 class="qtext${q.text.length > 220 ? ' long' : ''}">${esc(q.text)}</h2>
        ${q.puzzle ? `<div class="puzzle${q.puzzle.includes('\n') ? ' multi' : ''}">${esc(q.puzzle)}</div>` : ''}
          ${picHtml(q, sq.correct && r.answerImage2 ? r.answerImage2 : q.image2)}
          ${options}
          ${sq.correct && r.explanation ? `<p class="why">${esc(r.explanation)}</p>` : ''}
          <div class="after">
          ${sq.done && r.endReason === 'all-out' ? '<div class="banner">Everybody is out.</div>' : ''}
          ${sq.done && disputes.length ? `<div class="disputes"><span class="small">Dispute! Is this answer right?</span>${disputes.map((d) => `<div class="dispute"><span class="who">${avatar(d.avatar)} <b>${esc(d.name)}</b> typed “${esc(d.typed)}”</span><button class="ok" data-act="resolve" data-accept="1" data-id="${esc(d.id)}">Valid</button><button class="no" data-act="resolve" data-accept="0" data-id="${esc(d.id)}">Not valid</button></div>`).join('')}</div>` : ''}
          ${sq.done && typedOut.length ? `<div class="override"><span class="small">Was one of these right? Let them back in:</span>${typedOut.map((p) => `<button class="link" data-act="reinstate" data-id="${esc(p.id)}">${avatar(p.avatar)} ${esc(p.name)}: “${esc(p.typed)}”</button>`).join('')}</div>` : ''}
          <div class="cta">${sq.done
            ? (disputes.length
              ? `<button class="go" data-act="next" disabled>Settle the dispute first</button>`
              : `<button class="go" data-act="next">${next}</button><span class="kbd">Space</span>`)
            : ''}</div>
          </div>
        </div>
      </section>`;
  }

  function finishedView() {
    const rows = (state && state.standings) || [];
    const winners = rows.filter((p) => p.survived);
    const others = rows.filter((p) => !p.survived);
    const outChips = others.map((p) => `<span class="chip"><span class="rowav">${avatar(p.avatar)}</span><b>${esc(p.name)}</b><i>${p.survived ? 'Survived' : `Out in round ${p.outRound}`}</i></span>`).join('');
    if (!winners.length) {
      return `
      <section class="fin">
        <h1>Nobody survived</h1>
        <p class="sub">The 1% wins this time. Better luck next time.</p>
        <div class="alsoran">${outChips}</div>
        <div><button class="go" data-act="reset">Play again</button><span class="kbd">Space</span></div>
      </section>`;
    }
    const many = winners.length > 1;
    const size = winners.length === 1 ? 'one' : winners.length === 2 ? 'two' : winners.length <= 4 ? 'few' : winners.length <= 6 ? 'many' : 'lots';
    const faces = winners.map((w) => `<figure class="champ"><div class="frame">${avatar(w.avatar)}</div><figcaption>${esc(w.name)}</figcaption></figure>`).join('');
    return `
      <section class="fin win">
        <div class="burst"></div>
        <p class="congrats gold">Congratulations!</p>
        <div class="champs ${size}">${faces}</div>
        <p class="crown">${many ? 'Winners' : 'Winner'} of the <b>Annual Doherty Family 1% Club Quiz</b></p>
        <p class="sub">${many ? 'You made it all the way down to the 1%.' : 'You made it all the way down to the 1%.'}</p>
        ${outChips ? `<div class="alsoran">${outChips}</div>` : ''}
        <div><button class="go" data-act="reset">Play again</button><span class="kbd">Space</span></div>
      </section>`;
  }

  function view() {
    if (!state) return '<section class="fin"><p class="sub">Connecting...</p></section>';
    switch (state.phase) {
      case 'intro': return introView();
      case 'question': return questionView();
      case 'reveal': return revealView();
      case 'finished': return finishedView();
      default: return lobbyView();
    }
  }

  // flashing bulbs and confetti for the winners' screen (built once; shown by CSS only on body.win)
  (function buildCelebration() {
    const lights = document.createElement('div');
    lights.className = 'celebrate';
    const bulbs = (cls) => `<div class="bulbs ${cls}">${Array.from({ length: 36 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>`;
    const colours = ['#ffd75e', '#ff5a4d', '#ffffff', '#5ad1ff', '#9dff7a', '#ff8fd8'];
    const confetti = Array.from({ length: 70 }, () => {
      const left = Math.random() * 100, delay = Math.random() * 6, dur = 4 + Math.random() * 5, w = 8 + Math.random() * 8;
      return `<s style="left:${left.toFixed(1)}%;width:${w.toFixed(0)}px;height:${(w * 1.6).toFixed(0)}px;background:${colours[Math.floor(Math.random() * colours.length)]};animation-delay:-${delay.toFixed(1)}s;animation-duration:${dur.toFixed(1)}s"></s>`;
    }).join('');
    lights.innerHTML = `${bulbs('top')}${bulbs('bottom')}<div class="confetti">${confetti}</div>`;
    document.body.appendChild(lights);
  })();

  function render() {
    const html = view();
    if (html === lastKey) return;
    lastKey = html;
    document.body.dataset.phase = state ? state.phase : 'lobby';
    document.body.classList.toggle('win', !!(state && state.phase === 'finished' && (state.standings || []).some((p) => p.survived)));
    document.body.classList.toggle('bigpic', !!(state && state.question && state.question.big && (state.phase === 'question' || state.phase === 'reveal')));
    const hb = document.getElementById('howbtn'); if (hb) hb.hidden = !!state && state.phase !== 'lobby';
    const dl = document.getElementById('demolink'); if (dl) dl.hidden = !!state && state.phase !== 'lobby';
    const eg = document.getElementById('endgame');
    if (eg) eg.hidden = !state || state.phase === 'lobby';
    $app.innerHTML = html;
    tick();
  }

  // ---------- the stage ----------
  // Podium elements are kept between updates (not rebuilt), so the lights can fade and flicker smoothly.
  function renderStage() {
    const show = state && state.phase !== 'lobby' && state.phase !== 'intro';
    $stage.hidden = !show;
    if (!show) { $stage.innerHTML = ''; return; }
    const list = state.players.filter((p) => p.status !== 'watching');
    const keep = new Set(list.map((p) => p.id));
    [...$stage.children].forEach((el) => { if (!keep.has(el.dataset.pid)) el.remove(); });
    list.forEach((p, idx) => {
      let el = $stage.querySelector(`[data-pid="${p.id}"]`);
      if (!el) {
        el = document.createElement('div');
        el.className = 'pod';
        el.dataset.pid = p.id;
        el.innerHTML = '<div class="cone"></div><div class="av"></div><div class="nm"></div><div class="tag"></div><div class="pass">PASS</div>';
      }
      if ($stage.children[idx] !== el) $stage.insertBefore(el, $stage.children[idx] || null);

      let off = p.status === 'out';
      if (state.phase === 'reveal' && p.justOut) off = seq ? seq.off.has(p.id) : true;
      el.classList.toggle('off', off);
      el.classList.toggle('away', !p.connected && !off);
      el.classList.toggle('winner', state.phase === 'finished' && p.status === 'alive');
      if (state.phase !== 'reveal') el.classList.remove('dying');

      const av = el.querySelector('.av');
      const avHtml = avatar(p.avatar);
      if (av.dataset.a !== avHtml) { av.innerHTML = avHtml; av.dataset.a = avHtml; }
      av.style.setProperty('--c', p.color);
      el.querySelector('.nm').textContent = p.name;
      el.querySelector('.nm').title = p.name;
      el.querySelector('.pass').hidden = !(p.hasPass && !off && state.phase !== 'finished' && !p.passed);

      const tag = el.querySelector('.tag');
      let text = '';
      let cls = 'tag';
      if (p.passed && !off) { text = 'Passed'; cls += ' passed'; }
      else if (!p.connected && !off) text = 'Away';
      else if (state.phase === 'question' && p.status === 'alive') {
        if (p.locked) { text = 'Locked in'; cls += ' locked'; } else if (p.answered) text = 'Choosing';
      } else if (state.phase === 'reveal' && (p.status !== 'out' || p.justOut) && p.typed !== null && p.typed !== undefined) {
        text = p.typed;
        cls += seq && seq.correct ? (p.lastCorrect ? ' right' : ' wrong') : ' pick';
      } else if (state.phase === 'reveal' && p.status !== 'out' || (state.phase === 'reveal' && p.justOut)) {
        if (p.choice === null || p.choice === undefined) text = 'No answer';
        else {
          text = letters[p.choice];
          cls += seq && seq.correct ? (p.choice === state.reveal.correct ? ' right' : ' wrong') : ' pick';
        }
      }
      if (tag.textContent !== text) tag.textContent = text;
      if (tag.className !== cls) tag.className = cls;
    });
  }

  // ---------- countdown ----------
  function tick() {
    if (!state || state.phase !== 'question') { lastBeepSec = null; A.music.setIntensity(0); return; }
    const fill = document.getElementById('barfill');
    const secs = document.getElementById('secs');
    if (!fill || !secs) return;
    const rem = Math.max(0, endAt - Date.now());
    fill.style.transform = `scaleX(${Math.min(1, rem / (state.settings.timerSeconds * 1000))})`;
    const sec = Math.ceil(rem / 1000);
    secs.textContent = sec > 0 ? sec : 'Waiting for the last answers';
    secs.classList.toggle('waiting', sec === 0);
    const low = rem <= 10000;
    document.getElementById('bar').classList.toggle('low', low);
    secs.style.color = low ? 'var(--coral)' : '';
    A.music.setIntensity(low);
    if (sec !== lastBeepSec) {
      lastBeepSec = sec;
      if (sec > 0 && sec <= 10) A.sfx.urgent();
    }
  }
  setInterval(tick, 200);

  // ---------- controls ----------
  const emit = (ev, data) => { A.unlock(); socket.emit(ev, data, (res) => { if (res && res.ok === false && res.error) alert(res.error); }); };

  function primary() {
    if (!state) return;
    if (seq && !seq.done) { finishSeq(); return; } // skip ahead through the lights-out sequence
    if (state.phase === 'lobby') emit('start');
    else if (state.phase === 'intro') emit('skipIntro');
    else if (state.phase === 'reveal') { if (!(state.disputes && state.disputes.length)) emit('next'); }
    else if (state.phase === 'finished') emit('reset');
  }

  $app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    switch (el.dataset.act) {
      case 'howto': toggleHowTo(true); break;
      case 'start': emit('start'); break;
      case 'next': emit('next'); break;
      case 'reset': emit('reset'); break;
      case 'reveal': emit('reveal'); break;
      case 'kick': emit('kick', el.dataset.id); break;
      case 'reinstate': emit('reinstate', el.dataset.id); break;
      case 'resolve': emit('resolveDispute', { id: el.dataset.id, accept: el.dataset.accept === '1' }); break;
      default: break;
    }
  });

  // Browsers only allow sound after the first click or key press.
  const unlockSound = () => { A.unlock(); syncMusic(); };
  document.addEventListener('pointerdown', unlockSound, { capture: true });
  document.addEventListener('keydown', unlockSound, { capture: true });
  setInterval(() => { $unlock.hidden = A.isRunning(); }, 400);

  function endGame() {
    if (!state || state.phase === 'lobby') return;
    if (state.phase === 'finished' || window.confirm('End this game and go back to the start screen? Everyone stays connected.')) emit('reset');
  }
  document.getElementById('endgame').addEventListener('click', endGame);

  // ---------- how to play ----------
  const $how = document.createElement('div');
  $how.className = 'howto';
  $how.hidden = true;
  document.body.appendChild($how);
  function howHtml() {
    const wifi = '<div class="hq" id="wifiqr" hidden><img src="/wifi-qr.png" alt="Wi-Fi QR code" onload="this.parentNode.hidden=false" onerror="this.parentNode.remove()"><span>Wi-Fi</span></div>';
    const game = (info.qrClassic || info.qr) ? `<div class="hq"><img src="${info.qrClassic || info.qr}" alt="QR code to join the game"><span>The game</span></div>` : '';
    return `
      <div class="howcard" role="dialog" aria-label="How to play">
        <h2 class="gold">How to play</h2>
        <div class="howgrid">
          <ol>
            <li><b>Get on the same Wi-Fi.</b> Your phone has to be on the same network as this TV, or the game won't load.</li>
            <li><b>Scan the game code</b> with your phone camera${info.joinUrl ? ` (or open <u>${esc(info.joinUrl)}</u>)` : ''}.</li>
            <li><b>Tap your face</b> and join. Your picture will appear on the big screen.</li>
            <li><b>Answer on your phone.</b> Tap a letter and press <i>Lock in answer</i>, or type your answer. You have about a minute.</li>
            <li><b>Get it wrong and you're out.</b> Stay in through every round, all the way down to the 1% question!</li>
            <li><b>One pass each</b> skips a question safely, but not on the final 1% question.</li>
          </ol>
          <div class="hqs">${wifi}${game}</div>
        </div>
        <button class="go" data-how="close">Got it</button>
      </div>`;
  }
  function toggleHowTo(on) {
    const show = on === undefined ? $how.hidden : on;
    if (show) $how.innerHTML = howHtml();
    $how.hidden = !show;
  }
  document.getElementById('howbtn').addEventListener('click', () => toggleHowTo(true));
  $how.addEventListener('click', (e) => { if (e.target === $how || e.target.closest('[data-how]')) toggleHowTo(false); });

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (!$how.hidden && (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter' || e.key === 'h' || e.key === 'H')) { e.preventDefault(); toggleHowTo(false); return; }
    if ((e.key === 'h' || e.key === 'H') && (!state || state.phase === 'lobby')) { toggleHowTo(true); return; }
    if (e.code === 'Escape') { endGame(); return; }
    if (e.code === 'KeyQ') { document.body.classList.toggle('qr-classic'); return; }
    if (e.code === 'Space' && !e.repeat) { e.preventDefault(); primary(); }
    if (e.key === 'f' || e.key === 'F') toggleFs();
    if (e.key === 'm' || e.key === 'M') toggleSfx();
    if (e.key === 'n' || e.key === 'N') toggleMusic();
    if (e.key === 'v' || e.key === 'V') toggleVoice();
  });

  const $music = document.getElementById('music');
  const $mute = document.getElementById('mute');
  const $fs = document.getElementById('fs');
  function toggleMusic() { A.setMusicOn(!A.isMusicOn()); $music.textContent = A.isMusicOn() ? 'Music on (N)' : 'Music off (N)'; }
  function toggleSfx() { A.setSfxOn(!A.isSfxOn()); $mute.textContent = A.isSfxOn() ? 'Effects on (M)' : 'Effects off (M)'; }
  function toggleFs() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
  }
  const $voice = document.getElementById('voice');
  function toggleVoice() { V.setOn(!V.isOn()); $voice.textContent = V.isOn() ? 'Voice on (V)' : 'Voice off (V)'; }
  if (!V.supported) $voice.hidden = true;
  $voice.addEventListener('click', toggleVoice);
  $music.addEventListener('click', toggleMusic);
  $mute.addEventListener('click', toggleSfx);
  $fs.addEventListener('click', toggleFs);
})();
