// Spoken host: reads questions, answers and eliminations aloud using the browser's built-in speech (no internet needed on a Mac).
window.OPCVoice = (() => {
  const synth = window.speechSynthesis;
  let on = true;
  let voice = null;
  const pick = () => {
    if (!synth) return;
    const vs = synth.getVoices();
    if (!vs.length) return;
    voice = vs.find((v) => /en[-_]IE/i.test(v.lang)) || vs.find((v) => /en[-_]GB/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  };
  if (synth) { pick(); synth.addEventListener && synth.addEventListener('voiceschanged', pick); }

  // Long utterances get cut off in Chrome, so speak one sentence at a time.
  function say(text) {
    if (!synth || !on || !text) return;
    String(text).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean).forEach((s) => {
      const u = new SpeechSynthesisUtterance(s);
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-IE';
      u.rate = 0.95;
      synth.speak(u);
    });
  }
  const stop = () => { if (synth) synth.cancel(); };
  return {
    say, stop,
    isOn: () => on,
    setOn: (v) => { on = !!v; if (!on) stop(); },
    supported: !!synth,
  };
})();
