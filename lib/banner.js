// The splash shown in the terminal when the server starts.
const art = String.raw`
  ____  _   _ ______   _____  ______ _____   _____ ______ _   _ _______
 / __ \| \ | |  ____| |  __ \|  ____|  __ \ / ____|  ____| \ | |__   __|
| |  | |  \| | |__    | |__) | |__  | |__) | |    | |__  |  \| |  | |
| |  | | . \` |  __|   |  ___/|  __| |  _  /| |    |  __| | . \` |  | |
| |__| | |\  | |____  | |    | |____| | \ \| |____| |____| |\  |  | |
 \____/|_| \_|______| |_|    |______|_|  \_\\_____|______|_| \_|  |_|`.replace(/\\`/g, '`');

function box(lines, width = 41) {
  const mid = lines.map((l) => {
    const pad = width - l.length;
    const left = Math.floor(pad / 2);
    return `│${' '.repeat(left)}${l}${' '.repeat(pad - left)}│`;
  });
  return [`╭${'─'.repeat(width)}╮`, ...mid, `╰${'─'.repeat(width)}╯`].join('\n');
}

function banner() {
  const colour = process.stdout.isTTY && !process.env.NO_COLOR;
  const gold = (s) => (colour ? `\x1b[33m${s}\x1b[0m` : s);
  const green = (s) => (colour ? `\x1b[32m${s}\x1b[0m` : s);
  const indent = (s) => s.split('\n').map((l) => `  ${l}`).join('\n');
  return `${gold(indent(art))}\n\n${green(indent(box(['THE DOHERTY FAMILY 1% CLUB', '─── Christmas Special ───'])))}\n`;
}

module.exports = { banner };
