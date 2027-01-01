/**
 * `settled()` waits until a screen did all that a key makes it do, instead of some time: what it asked the gateway for is answered,
 * the events that came of it arrived and it is drawn. It runs inside of what is tested: the page, the program of the terminal and,
 * for the window, the test.
 */
const LIMIT_MS = 1_000; // of an answer that a test holds back
const MOVES_MS = 1_500; // of the parts of the sidebars, which go to their place
const real = globalThis.fetch;
let gateway; // the last one that the screen talked to
let asked = 0;
let waiting = 0;

globalThis.fetch = async (address, options) => {
  const { origin, pathname } = new URL(address.url ?? address, globalThis.location?.href);
  if (pathname === "/events" || options?.headers?.pass) return real(address, options); // it does not end, or it is not of the screen: the gateway of this same process asks a plugin, which can be an answer of an agent that never comes
  gateway = [`${origin}/health`, { unix: options?.unix }];
  asked++;
  waiting++;
  const answer = real(address, options);
  answer.then((response) => response.clone().arrayBuffer()).catch(() => {}).finally(() => { waiting--; });
  return answer;
};

// What a screen waits before it connects again and before it says what a button does.
const SHORTER = { 1_000: 50, 600: 60 };
const { setTimeout: later } = globalThis;
globalThis.setTimeout = Object.assign((run, ms, ...more) => later(run, SHORTER[ms] ?? ms, ...more), later);

const turn = () => new Promise((done) => setTimeout(done)); // the screens draw in one

globalThis.settled = async () => {
  const end = performance.now() + LIMIT_MS;
  for (let before; (waiting || asked !== before) && performance.now() < end;) {
    before = asked;
    await turn();
    if (gateway) await real(gateway[0], { ...gateway[1], signal: AbortSignal.timeout(LIMIT_MS) }).catch(() => {}); // the events that the gateway sent before this answer are here with it
    await turn();
  }
  if (!globalThis.requestAnimationFrame) return;
  do await new Promise(requestAnimationFrame); // what the page does with its new sizes
  while (document.documentElement.matches(".parts-move:not(.carries)") && performance.now() < end + MOVES_MS);
};
