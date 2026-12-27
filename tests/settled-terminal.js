/** What the program of the terminal loads first in a test: after what is typed it says how much of it is done, in a sequence that no terminal shows. */
import "./settled.js";

const { stdin, stdout } = process;
const { emit } = stdin;
let read = 0;

stdin.emit = function (event, ...given) {
  const heard = emit.call(this, event, ...given);
  if (event === "data") {
    const done = read += Buffer.byteLength(given[0]);
    globalThis.settled().then(() => stdout.write(`\x1b]7777;${done}\x07`));
  }
  return heard;
};
