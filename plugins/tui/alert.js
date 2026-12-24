/** A notification as each terminal takes it, or its bell. */

/** What a terminal would obey, or read as the end of a part. A message cannot write a sequence. */
const plain = (text) => Bun.stripANSI(text).replace(/[\x00-\x1f\x7f-\x9f\s]+/g, " ").replaceAll(";", ",").trim();
const base64 = (text) => Buffer.from(text).toString("base64");

let count = 0;

/** The one that says that it is each terminal. Inside tmux it is tmux that reads this, and it only passes on the bell. */
function kindOf({ TERM = "", TERM_PROGRAM, LC_TERMINAL, KITTY_WINDOW_ID, TMUX }) {
  if (TMUX || /^(tmux|screen)/.test(TERM)) return "bell";
  if (TERM === "xterm-kitty" || KITTY_WINDOW_ID) return "kitty";
  if (["WezTerm", "WarpTerminal"].includes(TERM_PROGRAM) || /^(foot|rxvt-unicode)/.test(TERM)) return "titled";
  if (["iTerm.app", "ghostty"].includes(TERM_PROGRAM) || LC_TERMINAL === "iTerm2" || TERM === "xterm-ghostty") return "short";
  return "bell";
}

/**
 * What to write in the terminal. Its title starts with a name or a number and a space: a number and a semicolon would be the progress bar of OSC 9.
 * @param {{ title: string, text: string }} notification
 * @param {Record<string, string | undefined>} [env]
 */
export function alertOf({ title, text }, env = process.env) {
  const [first, second] = [plain(title), plain(text)];
  const id = `guri-${process.pid}-${++count}`;
  return {
    kitty: () => `\x1b]99;i=${id}:d=0:e=1;${base64(first)}\x1b\\\x1b]99;i=${id}:d=1:e=1:p=body;${base64(second)}\x1b\\`,
    titled: () => `\x1b]777;notify;${first};${second}\x07`,
    short: () => `\x1b]9;${first}: ${second}\x07`,
    bell: () => "\x07",
  }[kindOf(env)]();
}
