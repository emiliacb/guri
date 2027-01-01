/** The microphone of the page, for `voice` of plugin.json: what it hears goes to ear.js, and never out of the browser. */
import { LANGUAGES } from "./files.js";

const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 9, 1, 7, 0, 65, 0, 253, 15, 26, 11]); // a program with one of the instructions that the recognizer uses
const PROBLEMS = { NotAllowedError: "The browser does not let guri use the microphone. Allow it in what the browser shows beside the address, and try again", NotFoundError: "There is no microphone. Connect one and try again", NotReadableError: "Another program is using the microphone. Close it and try again" };

const canHear = navigator.mediaDevices?.getUserMedia && globalThis.AudioWorkletNode && globalThis.DecompressionStream && WebAssembly.validate(SIMD);

/** The first language of the browser that it knows besides English: it writes many English words in the middle of the others, and not the other way. */
const languageHere = () => navigator.languages.map((one) => one.slice(0, 2).toLowerCase()).find((one) => one !== "en" && Object.hasOwn(LANGUAGES, one)) ?? "en";

/** @param {import("../../src/dictation.js").Heard & { token: string }} heard `token` is the one of the session, for its files */
async function open({ token, language = languageHere(), words, sound, loads, ended }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(({ name, message }) => { throw new Error(PROBLEMS[name] ?? `The microphone could not open: ${message}`); });
  const context = new AudioContext();
  const ear = new Worker("/plugins/voice/ear.js", { type: "module" });
  const [track] = stream.getTracks();
  let isOpen = true;

  function stop(drops) {
    if (drops) ear.terminate();
    if (!isOpen) return;
    isOpen = false;
    track.stop();
    void context.close();
    if (!drops) ear.postMessage(null);
  }
  function over(error) {
    stop(true);
    ended(error && new Error(error));
  }

  ear.onerror = () => over("What hears the voice could not open. Load the page again");
  ear.onmessage = ({ data }) => {
    if ("words" in data) words(data.words);
    else if ("loads" in data) loads(data.loads);
    else over(data.error);
  };
  ear.postMessage({ token, language });
  track.addEventListener("ended", () => stop()); // it was disconnected, or taken away
  try {
    await context.audioWorklet.addModule("/plugins/voice/mic.js");
    const microphone = new AudioWorkletNode(context, "microphone");
    microphone.port.onmessage = ({ data }) => {
      if (!isOpen) return;
      ear.postMessage(data, [data.sound.buffer]);
      sound(data.is);
    };
    context.createMediaStreamSource(stream).connect(microphone);
    await context.resume();
  } catch (error) {
    stop(true);
    throw error;
  }
  return { stop };
}

/** Nothing in a browser that cannot. */
export const listen = canHear ? open : undefined;
