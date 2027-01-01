/** Where what somebody says is cut, and what is heard again, with a recognizer that is not real: the loudness of a piece says which word is there. */
import { expect, test } from "bun:test";
import { createCuts } from "../../plugins/voice/cuts.js";

const PIECE = 1_600;
const WORD = 4; // pieces that a word takes
const quiet = (pieces) => Array.from({ length: pieces }, () => ({ sound: new Float32Array(PIECE), loud: 0, is: false }));
const sound = (loud, pieces = WORD) => Array.from({ length: pieces }, () => ({ sound: new Float32Array(PIECE).fill(loud), loud, is: true }));

/** What is said for what comes from the microphone. @param {(numbers: number[], times: number) => number[]} [deaf] the words that it does not hear in a stretch */
function hear(pieces, deaf = () => []) {
  const [said, heard] = [[], []];
  const cuts = createCuts((all) => {
    const loud = Array.from({ length: all.length / PIECE }, (_, i) => Math.round(all[i * PIECE] * 100));
    heard.push(loud);
    const words = loud.flatMap((one, i) => one && one !== loud[i - 1] ? [{ text: `w${one}`, start: i / 10, end: (i + loud.slice(i).findIndex((other) => other !== one)) / 10, one }] : []);
    for (const word of words) if (word.end < word.start) word.end = loud.length / 10;
    const lost = deaf(words.map(({ one }) => one), heard.length);
    return words.filter(({ one }) => !lost.includes(one));
  }, (text) => said.push(text));
  for (const one of pieces) cuts.push(one);
  cuts.end();
  return { said, heard };
}

test("it is cut at the pauses, each stretch is heard whole with the silence before it, and the last one without waiting", () => {
  const { said, heard } = hear([...sound(0.1), ...quiet(2), ...sound(0.2), ...quiet(20), ...sound(0.3)]);
  expect(said).toEqual(["w10 w20", "w30"]);
  expect(heard).toEqual([[0, 0, 0, 0, 0, 10, 10, 10, 10, 0, 0, 20, 20, 20, 20, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 30, 30, 30, 30]]);
});

test("silence is never heard, and says nothing", () => expect(hear(quiet(400))).toEqual({ said: [], heard: [] }));

test("without a pause it is cut after 18 seconds, at the quietest place, and no sound is lost", () => {
  const talk = Array.from({ length: 50 }, (_, i) => sound((i + 1) / 100)).flat();
  talk[150] = { ...talk[150], loud: 0.001 };
  const { said, heard } = hear(talk);
  expect(heard.map((one) => one.filter(Boolean).length)).toEqual([151, 49]);
  expect(heard.flat().filter(Boolean)).toEqual(talk.map((one) => Math.round(one.sound[0] * 100)));
  expect(said).toHaveLength(2);
});

test("a stretch with sound and no word is heard again after the one before, whose words are not written twice", () => {
  const { said, heard } = hear([...sound(0.1), ...quiet(10), ...sound(0.2), ...quiet(10)], (words) => words.length === 1 && words[0] === 20 ? [20] : []);
  expect(said).toEqual(["w10", "w20"]);
  expect(heard).toHaveLength(3);
  expect(heard[2].filter((one, i) => one !== heard[2][i - 1] && one)).toEqual([10, 20]);
});

test("if that is not enough it is heard once more with the next one, and then it says that it did not catch it", () => {
  const talk = (pieces) => [...sound(0.1), ...quiet(10), ...sound(0.2, pieces), ...quiet(10), ...sound(0.3), ...quiet(10), ...sound(0.4), ...quiet(10)];
  const late = hear(talk(WORD), (words) => words.includes(30) ? [] : [20]);
  expect(late.said).toEqual(["w10", "w20 w30", "w40"]);
  const never = hear(talk(12), () => [20]);
  expect(never.said).toEqual(["w10", "w30", "", "w40"]);
  expect(never.heard.filter((one) => one.includes(20))).toHaveLength(4); // alone, after the one before, with the next one, and both after the one before
  expect(hear([...sound(0.2, 12), ...quiet(10)], () => [20]).said).toEqual([""]); // the last one waits for nobody
  expect(hear([...sound(0.2), ...quiet(10)], () => [20]).said).toEqual([]); // as short as a noise
});

test("a word in the pieces that two stretches share is written once", () => {
  const edge = [...sound(0.1), ...quiet(3), { sound: new Float32Array(PIECE).fill(0.2), loud: 0.001, is: false }, ...quiet(2), ...sound(0.3), ...quiet(10)]; // too low to be sound, and the recognizer hears it
  expect(hear(edge).said.join(" ").split(" ")).toEqual(["w10", "w20", "w30"]);
});

test.each([16_000, 44_100, 48_000])("what comes at %i Hz goes at 16,000, in pieces, and says where there is sound", async (rate) => {
  const sent = [];
  let Microphone;
  Object.assign(globalThis, { sampleRate: rate, AudioWorkletProcessor: class { port = { postMessage: (one) => sent.push(one) }; }, registerProcessor: (_, one) => { Microphone = one; } });
  await import(`../../plugins/voice/mic.js?${rate}`);
  const microphone = new Microphone();
  const heard = Float32Array.from({ length: rate * 4 }, (_, i) => i < rate * 2 ? 0 : 0.3 * Math.sin(2 * Math.PI * 440 * i / rate)); // two seconds of silence, and two of a note
  for (let at = 0; at < heard.length; at += 128) microphone.process([[heard.subarray(at, at + 128)]]);
  microphone.process([[]]); // disconnected
  expect(sent.every(({ sound }) => sound.length === PIECE)).toBe(true);
  expect(Math.abs(sent.length - 40)).toBeLessThanOrEqual(1);
  expect(sent.map(({ is }) => is).slice(0, 19)).not.toContain(true);
  expect(sent.map(({ is }) => is).slice(21, 30)).not.toContain(false);
  const all = sent.slice(21, 31).flatMap(({ sound }) => [...sound]);
  const turns = all.filter((one, i) => i && one >= 0 && all[i - 1] < 0).length;
  expect(Math.abs(turns - 440)).toBeLessThanOrEqual(2); // in a second
});
