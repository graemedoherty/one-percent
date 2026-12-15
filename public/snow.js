// Gentle falling snow over the whole background. Sits behind the content (z-index 0, after the stage backdrop).
(() => {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'snow';
  c.setAttribute('aria-hidden', 'true');
  const bd = document.querySelector('.backdrop');
  if (bd) bd.after(c); else document.body.prepend(c);
  const ctx = c.getContext('2d');
  let w = 0; let h = 0; let flakes = [];
  const small = window.innerWidth < 700;
  const make = (anywhere) => ({
    x: Math.random() * w, y: anywhere ? Math.random() * h : -10,
    r: (small ? 0.8 : 1) + Math.random() * (small ? 1.6 : 2.8) * (w > 1400 ? 1.5 : 1),
    v: 0.35 + Math.random() * 0.9, d: Math.random() * Math.PI * 2, s: 0.4 + Math.random() * 0.8,
    a: 0.35 + Math.random() * 0.55,
  });
  function resize() {
    const k = window.devicePixelRatio > 1 ? 1.5 : 1;
    w = window.innerWidth; h = window.innerHeight;
    c.width = w * k; c.height = h * k; ctx.setTransform(k, 0, 0, k, 0, 0);
    const n = Math.round((w * h) / (small ? 14000 : 9000));
    while (flakes.length < n) flakes.push(make(true));
    flakes.length = n;
  }
  function frame() {
    ctx.clearRect(0, 0, w, h);
    for (const f of flakes) {
      f.y += f.v * (f.r * 0.45 + 0.6); f.d += 0.012; f.x += Math.sin(f.d) * f.s;
      if (f.y > h + 10) Object.assign(f, make(false));
      if (f.x > w + 10) f.x = -10; else if (f.x < -10) f.x = w + 10;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832);
      ctx.fillStyle = `rgba(255,255,255,${f.a})`; ctx.fill();
    }
    requestAnimationFrame(frame);
  }
  window.addEventListener('resize', resize);
  resize(); frame();
})();
