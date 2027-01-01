/** What listens in a computer, for `listens` of plugin.json: the microphone is of the window, and mic.js and ear.js hear it as in a browser. Only text goes out of this computer. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { FILES, MODEL, PROGRAM, VOICES, languageOf } from "./files.js";
import { keep } from "./keep.js";

const AGAIN_MS = 500; // between two times that it asks for a file that the gateway is downloading

let Pieces; // of mic.js, which expects to be in the sound of a browser
Object.assign(globalThis, { sampleRate: 16_000, AudioWorkletProcessor: class { port = {}; }, registerProcessor(_, made) { Pieces = made; } });
await import("./mic.js");

/** The files of this computer, unpacked. The first time they come from the gateway. */
async function bringAll({ ask, folder, loads, signal }) {
  const pathOf = ({ name }) => join(folder, name);
  async function bring({ name }) {
    let response;
    while ((response = await ask("GET /voice/files/:name", { name })).status === 202) {
      await Bun.sleep(AGAIN_MS);
      signal.throwIfAborted();
    }
    return new Response(response.body.pipeThrough(new TransformStream(), { signal }));
  }
  const missing = FILES.filter((one) => !existsSync(pathOf(one)));
  if (missing.length) loads(`${Math.round(missing.reduce((sum, { size }) => sum + size, 0) / 1e6)} MB come to this computer, only this time`);
  await Promise.all(missing.map((one) => keep(one, pathOf(one), () => bring(one))));
  const unpacked = (one) => new Response(Bun.file(pathOf(one)).stream().pipeThrough(new DecompressionStream("gzip"))).bytes();
  return { program: await Bun.file(pathOf(PROGRAM)).bytes(), model: await unpacked(MODEL), voices: await unpacked(VOICES) };
}

/** @param {import("../../src/dictation.js").Heard & { microphone: (to: { sound: (samples: Float32Array) => void, ended: (error: Error) => void }) => Promise<() => void>, ask: (route: string, input: object) => Promise<Response>, folder: string, languages: string[] }} heard `microphone` opens it and gives what closes it, `ask` asks the gateway, `folder` is where the files stay, and `languages` are the ones of the system of the person */
export async function listen({ language, languages, words, sound, loads, ended, microphone, ask, folder }) {
  const ear = new Worker(new URL("./ear.js", import.meta.url));
  const pieces = new Pieces();
  const dropped = new AbortController(); // by the person, and then what is still coming stops. When only one file fails the others are kept
  let close;
  let why; // it was taken away

  function end(drops) {
    if (drops) ear.terminate();
    if (!close) return;
    close();
    close = undefined;
    if (!drops) ear.postMessage(null);
  }
  function over(error) {
    end(true);
    ended(error);
  }

  pieces.port.postMessage = (piece) => {
    ear.postMessage(piece, [piece.sound.buffer]);
    sound(piece.is);
  };
  ear.onerror = () => over(new Error("What hears the voice could not open. Try again"));
  ear.onmessage = ({ data }) => {
    if ("words" in data) words(data.words);
    else if ("loads" in data) loads(data.loads);
    else over(data.error ? new Error(data.error) : why);
  };
  try {
    close = await microphone({
      sound: (samples) => pieces.process([[samples]]),
      ended(error) {
        why = error;
        end();
      },
    });
  } catch (error) {
    ear.terminate();
    throw error;
  }
  bringAll({ ask, folder, loads, signal: dropped.signal }).then((files) => ear.postMessage({ language: language || languageOf(languages), files }, [files.program, files.model, files.voices].map(({ buffer }) => buffer))).catch((error) => dropped.signal.aborted || over(error));
  return {
    stop(drops) {
      if (drops) dropped.abort();
      end(drops);
    },
  };
}
