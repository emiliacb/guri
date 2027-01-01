/**
 * What hears, apart from the page so it never stops it. It ends with each dictation, which gives its memory back. Its first message is
 * `{ language, token }`, and then it gets its files from the gateway the first time and keeps them in the browser, or `{ language, files }`
 * with them already unpacked, as `{ program, model, voices }`, and then it needs nothing of a browser. The next ones are the pieces of
 * mic.js, and null at the end.
 */
import { createCuts } from "./cuts.js";
import { FILES, MODEL, PROGRAM, VOICES } from "./files.js";
import { openTiny } from "./tiny.js";

const AGAIN_MS = 500; // between two times that it asks for a file that the gateway is downloading
const addressOf = ({ name }) => `/voice/files/${name}`;

/** An error that a person can read. */
class Said extends Error {}

const waiting = []; // what was said before it could hear
let cuts;

/** The file, which is kept only if it is the right one. A browser that keeps nothing brings it each time. */
async function bring(one, token, kept) {
  let response;
  while ((response = await fetch(addressOf(one), { headers: { authorization: `Bearer ${token}` } })).status === 202) await new Promise((done) => setTimeout(done, AGAIN_MS));
  if (!response.ok) throw new Said((await response.json().catch(() => ({}))).error ?? "guri does not answer");
  const bytes = await response.arrayBuffer().catch(() => new ArrayBuffer());
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (hash !== one.name) throw new Said("What hears the voice came cut, so it was not kept. Try again");
  await kept?.put(addressOf(one), new Response(bytes)).catch(() => {}); // without room
  return bytes;
}

/** The files of the browser, unpacked. */
async function bringAll(token) {
  const kept = await caches.open("guri-voice").catch(() => undefined);
  for (const { url } of await kept?.keys() ?? []) if (!FILES.some((one) => url.endsWith(addressOf(one)))) await kept.delete(url);
  const found = await Promise.all(FILES.map((one) => kept?.match(addressOf(one))));
  if (!found.every(Boolean)) postMessage({ loads: `${Math.round(FILES.reduce((sum, { size }, i) => found[i] ? sum : sum + size, 0) / 1e6)} MB come to this browser, only this time` });
  const files = new Map(await Promise.all(FILES.map(async (one, i) => [one, await (found[i]?.arrayBuffer() ?? bring(one, token, kept))])));
  const unpacked = (one) => new Response(new Blob([files.get(one)]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer().then((buffer) => new Uint8Array(buffer));
  return { program: files.get(PROGRAM), model: await unpacked(MODEL), voices: await unpacked(VOICES) };
}

async function open({ token, language, files }) {
  const { program, model, voices } = files ?? await bringAll(token);
  const recognize = await openTiny(program, model, voices, language);
  cuts = createCuts(recognize, (words) => postMessage({ words }));
  postMessage({ loads: "" });
}

/** A piece of sound, or null at the end. */
function take(piece) {
  if (piece) return cuts.push(piece);
  cuts.end();
  postMessage({ ended: true });
}

onmessage = async ({ data }) => {
  try {
    if (data?.language) {
      await open(data);
      while (waiting.length) take(waiting.shift());
    } else if (cuts) take(data);
    else waiting.push(data);
  } catch (error) {
    console.error(error);
    postMessage({ error: error instanceof Said ? error.message : "What hears the voice stopped. Try again" });
  }
};
