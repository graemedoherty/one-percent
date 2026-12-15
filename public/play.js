(() => {
  const { esc, dotGrid, letters, avatar } = window.OPC;
  const $app = document.getElementById('app');
  const $banner = document.getElementById('banner');
  const socket = io('/play');

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* private mode */ } },
  };

  let state = null;
  let joined = false;
  let kicked = false;
  let joinError = '';
  let endAt = 0;
  let lastHtml = '';

  // ---------- joining ----------
  let family = [];
  fetch('/api/family').then((r) => r.json()).then((f) => { family = f; render(); }).catch(() => {});

  // auto = silent re-join with a saved token only. It never sends a name, so an unknown token
  // can't create a fresh player with a random emoji; the person just sees the face picker.
  function tryJoin(name, portrait, auto) {
    socket.emit('join', { name: auto ? '' : name, token: store.get('opc-token'), portrait: portrait || undefined }, (res) => {
      if (res && res.ok) {
        store.set('opc-token', res.token);
        if (name) store.set('opc-name', name);
        joined = true;
        joinError = '';
      } else {
        joined = false;
        joinError = auto ? '' : ((res && res.error) || 'Could not join. Try again.');
        store.del('opc-token');
      }
      render();
    });
  }

  socket.on('connect', () => {
    $banner.hidden = true;
    if (!kicked && (store.get('opc-token') || joined)) tryJoin('', undefined, true);
    render();
  });
  socket.on('disconnect', () => { $banner.hidden = false; });
  socket.on('kicked', () => {
    kicked = true; joined = false; state = null;
    store.del('opc-token');
    render();
  });
  socket.on('state', (s) => {
    state = s;
    endAt = Date.now() + s.endsInMs;
    render();
  });

  // ---------- views ----------
  function joinView() {
    const saved = store.get('opc-name') || '';
    return `
      <form class="join" data-form="join" autocomplete="off">
        <div class="mark">${dotGrid(1)}<div class="num">1%</div></div>
        <h1>Family 1% Quiz</h1>
        ${family.length ? `<p class="dim">Tap your face, then join.</p>
        <div class="faces" role="radiogroup" aria-label="Who are you?">${family.map((f) => `
          <label class="face"><input type="radio" name="portrait" value="${esc(f.id)}" data-name="${esc(f.name)}"><img src="${esc(f.url)}" alt="${esc(f.name || 'Portrait')}"></label>`).join('')}</div>
        <p class="dim">Or type a name if you're not in the pictures.</p>` : '<p class="dim">Type your name to join the game on the big screen.</p>'}
        <label class="sr-only" for="name">Your name</label>
        <input id="name" name="name" maxlength="14" placeholder="Your name" value="${esc(saved)}" autocapitalize="words" autocomplete="off" enterkeyhint="go">
        ${joinError ? `<p class="err" role="alert">${esc(joinError)}</p>` : ''}
        <button class="btn primary" type="submit">Join the game</button>
      </form>`;
  }

  function kickedView() {
    return `
      <section class="stage">
        <h1>You were removed</h1>
        <p class="dim">The host took you out of this game.</p>
        <button class="btn primary" data-act="rejoin">Join again</button>
      </section>`;
  }

  function lobbyView() {
    const me = state.me;
    return `
      <section class="stage">
        <div class="avatar" style="background:${esc(me.color)}">${avatar(me.avatar)}</div>
        <h1>You're in, ${esc(me.name)}</h1>
        <p class="dim">${state.playerCount} ${state.playerCount === 1 ? 'player is' : 'players are'} here. The game starts when the host is ready.</p>
      </section>`;
  }

  function along(me) {
    if (me.status === 'out') return `<p class="chip">You're out. Keep playing along for fun.</p>`;
    if (me.status === 'watching') return `<p class="chip">You joined late. Play along for fun.</p>`;
    return '';
  }

  // Picture questions: an optional image above the answers, and emoji or picture answer buttons.
  const hasTiles = (q) => !!(q.optionImages || q.optionEmoji);
  const art = (q, i) => (q.optionEmoji ? `<span class="em">${q.optionEmoji[i]}</span>` : q.optionImages ? `<img src="${esc(q.optionImages[i])}" alt="">` : '');
  const picture = (q, small) => (q.image ? `<img class="qimg${small ? ' small' : ''}" src="${esc(q.image)}" alt="">` : '');

  function openForm(q, me) {
    const num = q.input === 'number';
    return `
      <form class="typed" data-form="answer" autocomplete="off">
        <label class="sr-only" for="ans">Your answer</label>
        <input id="ans" name="ans" maxlength="40" placeholder="${num ? 'Type a number' : 'Type your answer'}"
          value="${esc(me.locked ? me.selection || '' : '')}" ${num ? 'inputmode="decimal"' : 'autocapitalize="off" autocorrect="off" spellcheck="false"'}
          autocomplete="off" enterkeyhint="done"${me.locked ? ' disabled' : ''}>
        <button class="btn primary" type="submit"${me.locked ? ' disabled' : ''}>${me.locked ? 'Locked in' : 'Lock in answer'}</button>
      </form>
      ${me.locked ? '<p class="dim hint">Waiting for the timer or for everyone to lock in.</p>' : `<p class="dim hint">${num ? 'The answer is a number.' : 'Type your answer.'} You can keep editing until you lock in.</p>`}`;
  }

  function questionView() {
    const { me, question: q } = state;
    if (q.input) {
      return `
      <header class="qhead"><span>Question ${state.roundNo} of ${state.totalRounds}</span><span id="secs" class="secs">&nbsp;</span></header>
      <div class="bar" id="bar"><i id="barfill"></i></div>
      ${along(me)}
      <h2 class="qtext">${esc(q.text)}</h2>
      ${picture(q, false)}
      ${openForm(q, me)}`;
    }
    return `
      <header class="qhead"><span>Question ${state.roundNo} of ${state.totalRounds}</span><span id="secs" class="secs">&nbsp;</span></header>
      <div class="bar" id="bar"><i id="barfill"></i></div>
      ${along(me)}
      <h2 class="qtext">${esc(q.text)}</h2>
      ${picture(q, false)}
      <div class="opts${hasTiles(q) ? ' tiles' : ''}">
        ${q.options.map((o, i) => `
          <button class="opt${me.selection === i ? ' sel' : ''}" data-act="pick" data-i="${i}"${me.locked ? ' disabled' : ''}>
            <b>${letters[i]}</b>${art(q, i)}${o ? `<span>${esc(o)}</span>` : ''}
          </button>`).join('')}
      </div>
      <button class="btn primary" data-act="lock"${me.selection === null || me.locked ? ' disabled' : ''}>${me.locked ? 'Locked in' : 'Lock in answer'}</button>
      ${me.locked ? '<p class="dim hint">Waiting for the timer or for everyone to lock in.</p>' : '<p class="dim hint">Tap an answer, then lock it in. You can change your mind until you lock in.</p>'}`;
  }

  // The TV is still running its lights-out sequence: hold the verdict so nobody finds out from their own phone first.
  function suspenseView() {
    const { me, question: q } = state;
    return `
      <header class="qhead"><span>Question ${state.roundNo} of ${state.totalRounds}</span></header>
      <section class="stage">
        <div class="avatar" style="background:${esc(me.color)}">${avatar(me.avatar)}</div>
        <h1>${me.selection === null ? 'Time is up' : (q.input ? 'You answered' : `You chose ${letters[me.selection]}`)}</h1>
        ${me.selection === null ? '' : `<p class="dim">${esc(q.input ? me.selection : q.options[me.selection])}</p>`}
        <div class="wait" aria-hidden="true"><i></i><i></i><i></i></div>
        <p class="dim">Eyes on the TV...</p>
      </section>`;
  }

  function revealView() {
    if (state.suspense) return suspenseView();
    const { me, question: q, reveal: r } = state;
    const justOut = r.eliminated.includes(me.name);
    let tone = 'meh';
    let head = me.lastCorrect ? 'You got it right' : 'Not this time';
    let sub = me.status === 'alive' ? '' : 'Playing along for fun.';
    if (me.status === 'alive' && me.lastCorrect) { tone = 'good'; head = "You're still in"; sub = 'Nice work.'; }
    if (justOut) { tone = 'bad'; head = "You're out"; sub = me.selection === null ? "You didn't give an answer in time." : 'That was the wrong answer.'; }
    if (me.status !== 'alive' && !justOut && me.lastCorrect) tone = 'good';

    let endNote = '';
    if (r.gameOver) {
      endNote = `<p class="dim hint">${r.endReason === 'all-out' ? 'Everyone was knocked out.' : 'That was the last question.'} Look at the big screen.</p>`;
    }
    return `
      <header class="qhead"><span>Question ${state.roundNo} of ${state.totalRounds}</span></header>
      <div class="verdict ${tone}"><h1>${head}</h1>${sub ? `<p>${sub}</p>` : ''}</div>
      <h2 class="qtext">${esc(q.text)}</h2>
      ${picture(q, true)}
      ${q.input ? `
      <div class="given">
        <p class="dim">You answered</p><p class="was ${me.lastCorrect ? 'ok' : 'no'}">${me.selection === null ? 'Nothing' : esc(me.selection)}</p>
        <p class="dim">The answer</p><p class="was ok">${esc(r.answerText)}</p>
      </div>` : `
      <div class="opts${hasTiles(q) ? ' tiles' : ''}">
        ${q.options.map((o, i) => {
          const cls = i === r.correct ? ' right' : (me.selection === i ? ' wrong' : ' plain');
          return `<div class="opt${cls}"><b>${letters[i]}</b>${art(q, i)}${o ? `<span>${esc(o)}</span>` : ''}</div>`;
        }).join('')}
      </div>`}
      ${r.explanation ? `<p class="why">${esc(r.explanation)}</p>` : ''}
      <div class="pct">
        ${dotGrid(r.target, { cls: 'good' })}
        <p><strong>${r.target} out of 100</strong> people get this right.<br>
        <span class="dim">${r.correctCount} of ${r.participants} of you did.</span></p>
      </div>
      ${endNote}`;
  }

  function finishedView() {
    const me = state.me;
    const rows = state.standings || [];
    const won = me.status === 'alive';
    return `
      <section class="stage" style="margin:12px 0 4px">
        <h1>${won ? 'You won' : 'Game over'}</h1>
        <p class="dim">${won ? 'You were the last one standing.' : 'Here is how everyone finished.'}</p>
      </section>
      <ol class="board">
        ${rows.map((p) => `
          <li class="${p.name === me.name ? 'me ' : ''}${p.rank === 1 ? 'first' : ''}">
            <span class="rank">${p.rank}</span><span class="em">${avatar(p.avatar)}</span>
            <span class="grow">${esc(p.name)}</span>
            <span class="meta">${p.survived ? 'Survived' : `Out in round ${p.outRound}`}</span>
          </li>`).join('')}
      </ol>
      <p class="dim hint">The host can start another game any time.</p>`;
  }

  function view() {
    if (kicked) return kickedView();
    if (!joined || !state) return joinView();
    switch (state.phase) {
      case 'question': return questionView();
      case 'reveal': return revealView();
      case 'finished': return finishedView();
      default: return lobbyView();
    }
  }

  function render() {
    const html = view();
    if (html === lastHtml) return;
    lastHtml = html;
    $app.innerHTML = html;
    tick();
  }

  // ---------- countdown (updates in place, never re-renders) ----------
  function tick() {
    const fill = document.getElementById('barfill');
    const secs = document.getElementById('secs');
    if (!fill || !secs || !state) return;
    const rem = Math.max(0, endAt - Date.now());
    fill.style.transform = `scaleX(${Math.min(1, rem / (state.timerSeconds * 1000))})`;
    secs.textContent = Math.ceil(rem / 1000);
    document.getElementById('bar').classList.toggle('low', rem <= 10000);
  }
  setInterval(tick, 200);

  // ---------- input ----------
  $app.addEventListener('submit', (e) => {
    if (e.target.dataset.form === 'answer') {
      e.preventDefault();
      const text = String(new FormData(e.target).get('ans') || '').trim();
      if (!text) return;
      socket.emit('lock', text);
      if (navigator.vibrate) navigator.vibrate(30);
      return;
    }
    if (e.target.dataset.form !== 'join') return;
    e.preventDefault();
    const fd = new FormData(e.target);
    kicked = false;
    tryJoin(String(fd.get('name') || '').trim(), fd.get('portrait'));
  });

  // Picking a face fills in their name, if family.json has one.
  $app.addEventListener('change', (e) => {
    if (e.target.name !== 'portrait') return;
    const nm = e.target.dataset.name;
    const input = document.getElementById('name');
    if (nm && input) input.value = nm;
  });

  $app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const act = el.dataset.act;
    if (act === 'pick') socket.emit('answer', Number(el.dataset.i));
    if (act === 'lock') { socket.emit('lock'); if (navigator.vibrate) navigator.vibrate(30); }
    if (act === 'rejoin') { kicked = false; joinError = ''; render(); }
  });

  render();
})();
