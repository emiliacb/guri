/** What hears the voice: TinyASR, the model of its four languages and the one that finds the voice. They are never in the project: each one is always the same version, and its name here is its sha256. The browser loads this file too. */
const MODELS = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models";

export const PROGRAM = { name: "feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7", size: 885_977, from: "https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/web/tinyasr.wasm" };
export const MODEL = { name: "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20", size: 32_201_841, from: `${MODELS}/en-es-it-pt.tzf.gz` };
export const VOICES = { name: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13", size: 1_936_861, from: `${MODELS}/silero_vad.onnx.gz` };
export const FILES = [PROGRAM, MODEL, VOICES];

export const LANGUAGES = { en: "English", es: "Español", it: "Italiano", pt: "Português" };
/** The first language of a person that it knows besides English: it writes many English words in the middle of the others, and not the other way. */
export const languageOf = (all) => all.map((one) => one.slice(0, 2).toLowerCase()).find((one) => one !== "en" && Object.hasOwn(LANGUAGES, one)) ?? "en";
