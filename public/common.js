// Small helpers shared by the host screen and the phone page.
window.OPC = {
  letters: ['A', 'B', 'C', 'D', 'E', 'F'],

  // An avatar is either an emoji or the path of a portrait picture.
  avatar(a) {
    if (typeof a === 'string' && a.startsWith('/family/')) {
      const urls = a.split(',');
      if (urls.length === 1) return `<img src="${OPC.esc(a)}" alt="">`;
      // a team sharing one phone: their faces side by side in the one frame
      return `<span class="team t${Math.min(urls.length, 4)}">${urls.map((u) => `<img src="${OPC.esc(u)}" alt="">`).join('')}</span>`;
    }
    return OPC.esc(a);
  },

  esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  // 10 x 10 grid of dots; the first n are lit. delay (ms) staggers the lighting-up.
  dotGrid(n, { delay = 0, cls = '' } = {}) {
    let out = `<svg class="dots ${cls}" viewBox="0 0 100 100" aria-hidden="true">`;
    for (let i = 0; i < 100; i += 1) {
      const x = 5 + (i % 10) * 10;
      const y = 5 + Math.floor(i / 10) * 10;
      const on = i < n;
      const style = on && delay ? ` style="animation-delay:${i * delay}ms"` : '';
      out += `<circle cx="${x}" cy="${y}" r="3.4" class="${on ? 'on' : 'off'}"${style}/>`;
    }
    return `${out}</svg>`;
  },
};
