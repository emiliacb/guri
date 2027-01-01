/** What listens in the computer of a window, with pieces of sound in place of the microphone, and a recognizer that says what it was given. */
import { afterAll, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { ROOT, until } from "../setup.js";

const TINY = `
const textOf = (bytes) => new TextDecoder().decode(bytes);
export async function openTiny(program, model, voices, language) {
  if (language === "fails") throw new Error("it is wrong");
  if (language === "broken") setTimeout(() => { throw new Error("it broke"); });
  return (sound) => [{ text: [language, ...[program, model, voices].map(textOf)].join(" "), start: 0, end: sound.length / 16_000 }];
}`;
const voice = join(newFolder(), "voice");
cpSync(join(ROOT, "plugins", "voice"), voice, { recursive: true });
writeFileSync(join(voice, "tiny.js"), TINY);
const { listen } = await import(join(voice, "here.js"));
const { FILES } = await import(join(voice, "files.js"));
const bytesOf = ["program", "model", "voices"].map((text, i) => i ? Bun.gzipSync(text) : new TextEncoder().encode(text));
FILES.forEach((one, i) => Object.assign(one, { name: new Bun.CryptoHasher("sha256").update(bytesOf[i]).digest("hex"), size: bytesOf[i].length }));
const names = FILES.map(({ name }) => name);

let asked; // what the gateway got, and what it answers in place of the file
let answers;
let got; // what the screen was told
let microphone;
let folder;
beforeEach(() => {
  [asked, answers, got] = [[], [], { words: [], sound: [], loads: [], ended: [] }];
  folder = join(newFolder(), "voice");
  microphone = { closed: 0 };
});
const opened = [];
afterAll(() => { for (const { stop } of opened) stop(true); });

async function open(more = {}) {
  const one = await listen({
    languages: ["en-US", "fr-FR", "pt-BR", "es-AR"], folder,
    async ask(...request) {
      asked.push(request);
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next ?? new Response(bytesOf[names.indexOf(request[1].name)]);
    },
    async microphone(to) {
      Object.assign(microphone, to);
      return () => { microphone.closed++; };
    },
    ...Object.fromEntries(Object.keys(got).map((name) => [name, (what) => got[name].push(what)])), ...more,
  });
  opened.push(one);
  return one;
}
/** A second of a note, or of silence, in the parts that a microphone may give. */
function speak(loud) {
  for (let i = 0; i < 20; i++) microphone.sound(Float32Array.from({ length: 800 }, (_, j) => loud * Math.sin(2 * Math.PI * 440 * (i * 800 + j) / 16_000)));
}

const SAID = "pt program model voices"; // the first language that it knows besides English

test("what it hears is written when it ends, and the screen knows whether there is sound and what comes", async () => {
  const { stop } = await open();
  speak(0.5);
  speak(0);
  await until(() => got.words.length, "a pause ends a sentence");
  expect(asked).toEqual(names.map((name) => ["GET /voice/files/:name", { name }])); // and nothing of what was said
  expect(got).toEqual({ words: [SAID], sound: [...Array(10).fill(true), ...Array(9).fill(false)], loads: ["0 MB come to this computer, only this time", ""], ended: [] });
  speak(0.5);
  stop();
  expect(microphone.closed).toBe(1);
  await until(() => got.ended.length, "it ended");
  expect([got.words, got.ended]).toEqual([[SAID, SAID], [undefined]]);
});

test("the language that the person chose goes before, and without one that it knows it is English", async () => {
  for (const [more, language] of [[{ language: "it" }, "it"], [{ languages: ["fr-FR", "en-GB"] }, "en"]]) {
    const { stop } = await open(more);
    speak(0.5);
    stop();
    await until(() => got.ended.length, "it ended");
    expect([got.words.pop(), got.ended.pop()]).toEqual([expect.stringMatching(`^${language} `), undefined]);
  }
});

test("what is dropped writes nothing, and closes the microphone once", async () => {
  const { stop } = await open();
  await until(() => got.loads.length === 2, "it opened");
  speak(0.5);
  stop(true);
  stop(true);
  const after = await open(); // it ends after the other one would
  after.stop();
  await until(() => got.ended.length, "it ended");
  expect([microphone.closed, got.words, got.ended]).toEqual([2, [], [undefined]]);
});

test("what is still coming stops when it is dropped, and nothing of it is kept", async () => {
  const cut = Promise.withResolvers();
  answers = [new Response(new ReadableStream({ start: (to) => to.enqueue(bytesOf[0].slice(0, 2)), cancel: cut.resolve }))];
  const { stop } = await open();
  await until(() => existsSync(folder) && readdirSync(folder).some((name) => name.includes(".")), "it is coming");
  stop(true);
  await cut.promise;
  await until(() => readdirSync(folder).every((name) => !name.includes(".")), "the half is not kept");
  expect([readdirSync(folder).includes(names[0]), got.ended]).toEqual([false, []]);
});

test("a microphone that is taken away before it could hear writes what was said, and then says why", async () => {
  await open();
  speak(0.5);
  microphone.ended(new Error("The microphone stopped"));
  await until(() => got.ended.length, "it ended");
  expect([got.words, got.ended[0].message]).toEqual([[SAID], "The microphone stopped"]);
});

test("without permission nothing is downloaded, and it says what to do", async () => {
  const no = new Error("guri cannot use the microphone");
  await expect(open({ microphone: () => Promise.reject(no) })).rejects.toBe(no);
  expect([asked, existsSync(folder)]).toEqual([[], false]);
});

test("what fails closes the microphone and says it", async () => {
  for (const [language, says] of [["fails", "What hears the voice stopped. Try again"], ["broken", "could not open"]]) {
    await open({ language });
    await until(() => got.ended.length, says);
    expect(got.ended.shift().message).toContain(says);
  }
  expect(microphone.closed).toBe(2);
});

test("a file comes once, again while the gateway brings it, and only the right one is kept", async () => {
  answers = [new Response(null, { status: 202 }), new Response(bytesOf[1]), new Response(bytesOf[2].slice(0, 9))];
  await open();
  await until(() => got.ended.length, "it says it");
  expect(got.ended.shift().message).toContain("came cut");
  await until(() => readdirSync(folder).length === 2 && asked.length === 4, "the others are kept");
  expect(readdirSync(folder).sort()).toEqual(names.slice(0, 2).sort());
  asked = [];
  answers = [new Error("guri is not there")];
  await open();
  await until(() => got.ended.length, "it says it");
  expect(got.ended[0].message).toBe("guri is not there");
  await open();
  await until(() => got.loads.at(-1) === "", "it opened");
  got.loads = [];
  await open();
  await until(() => got.loads.length, "it opened");
  expect(got.loads).toEqual([""]);
  expect(asked).toEqual(Array(2).fill(["GET /voice/files/:name", { name: names[2] }]));
});
