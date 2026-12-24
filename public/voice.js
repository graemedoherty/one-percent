// Spoken host. Plays recorded neural-voice clips from /voice/ when they exist (see scripts/make-voice.js),
// and falls back to the browser's built-in speech for anything that has no recording.
window.OPCVoice = (() => {
  const synth = window.speechSynthesis;
  let on = true;
  let voice = null;
  let queue = [];
  let playing = null;
  let token = 0;
  const pick = () => {
    if (!synth) return;
    const vs = synth.getVoices();
    if (!vs.length) return;
    voice = vs.find((v) => /en[-_]IE/i.test(v.lang)) || vs.find((v) => /en[-_]GB/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  };
  if (synth) { pick(); synth.addEventListener && synth.addEventListener('voiceschanged', pick); }

  // Long utterances get cut off in Chrome, so the fallback speaks one sentence at a time.
  function browserSay(text, done) {
    if (!synth || !text) { done(); return; }
    const sentences = String(text).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    let i = 0;
    const next = () => {
      if (i >= sentences.length) { done(); return; }
      const u = new SpeechSynthesisUtterance(sentences[i++]);
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-IE';
      u.rate = 0.95;
      u.onend = next; u.onerror = next;
      synth.speak(u);
    };
    next();
  }

  function pump() {
    if (playing || !queue.length || !on) return;
    const item = queue.shift();
    const my = token;
    const finish = () => { if (my !== token) return; playing = null; pump(); };
    playing = item;
    if (item.url) {
      const a = new Audio(item.url);
      item.audio = a;
      a.onended = finish;
      let fell = false;
      const fallback = () => { if (fell || my !== token) return; fell = true; browserSay(item.text, finish); }; // a missing clip fires both error and play-rejection: speak once
      a.onerror = fallback;
      a.play().catch(fallback);
    } else browserSay(item.text, finish);
  }

  // say(text, url?): speak `text`; if a recording url is given, play that instead (the text is the fallback).
  function say(text, url) {
    if (!on || (!text && !url)) return;
    queue.push({ text, url });
    pump();
  }
  function stop() {
    token += 1;
    queue = [];
    if (playing && playing.audio) { playing.audio.pause(); }
    playing = null;
    if (synth) synth.cancel();
  }
  return { say, stop, isOn: () => on, setOn: (v) => { on = !!v; if (!on) stop(); }, supported: !!synth || typeof Audio !== 'undefined' };
})();
