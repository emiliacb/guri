/** Loads the page again when the gateway came back with another code. */

const AGAIN_MS = 1_000; // before it asks again what got no answer

/** What changes with the code of the page, or nothing without an answer. A proxy can take it out, and then it is null. */
const code = () => fetch("/").then(({ ok, headers }) => ok ? headers.get("etag") : undefined, () => undefined);
const loaded = code(); // of what was loaded, and not of what is there after a long login

export async function reloadIfOld(app) {
  let now;
  while ((now = await code()) === undefined) { // an old page would show less than what there is, and say nothing
    if (app.link) return; // the next connection looks again
    await new Promise((done) => { setTimeout(done, AGAIN_MS); });
  }
  if (now !== null && now !== await loaded) location.reload();
}
