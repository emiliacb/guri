/** Two small logistic regressions, whether a sentence asks for a task and whether it promises one, over its words, their pairs and the ends of the long ones, which in Spanish say who does it. */
import text from "./examples.txt";

const EPOCHS = 30;
const RATE = 0.3;
const DECAY = 1e-4;
const HELD_OUT = 5; // one of each so many examples is never learned, only measured

/** Without accents and in small letters, with the same length, so what is found here can be cut from the text. */
export const fold = (written) => written.normalize("NFC").replace(/[À-ž]/g, (letter) => letter.normalize("NFD")[0]).toLowerCase();

function cuesOf(sentence) {
  const written = sentence.normalize("NFC").toLowerCase().replaceAll("’", "'").replace(/\d+/g, "0").match(/[\p{L}'0]+|[^\s\p{L}'0]/gu) ?? [];
  const words = ["^", ...written.map(fold), "$"];
  const accented = written.filter((word) => word !== fold(word)); // mando is a promise, and mandó is of somebody else
  const ends = words.filter((word) => word.length > 4).map((word) => `-${word.slice(-2)}`);
  return new Set([...words, ...accented, ...ends, ...words.slice(1).map((word, i) => `${words[i]} ${word}`)]);
}

/** @type {{ kind: "asks" | "promises" | "no", language: string, text: string, isHeld: boolean }[]} */
export const examples = text.trim().split("\n\n").flatMap((section) => {
  const [title, ...lines] = section.split("\n");
  const [, kind, language] = title.split(" ");
  return lines.map((line, i) => ({ kind, language, text: line, isHeld: i % HELD_OUT === HELD_OUT - 1 }));
});

const oddsOf = (weights, cues) => [...cues].reduce((sum, cue) => sum + (weights.get(cue) ?? 0), 0) / Math.sqrt(cues.size);

/** @returns {Map<string, number>} the weight of each cue */
function train(rows, kind) {
  const weights = new Map();
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[(i * 367 + epoch) % rows.length]; // mixed, and the same each time
      const wrong = Number(row.kind === kind) - 1 / (1 + Math.exp(-oddsOf(weights, row.cues)));
      for (const cue of row.cues) {
        const weight = weights.get(cue) ?? 0;
        weights.set(cue, weight + RATE * (wrong - DECAY * weight));
      }
    }
  }
  return weights;
}

/** @returns {(sentence: string) => { kind: "asks" | "promises", odds: number }} what a sentence is most like, with its odds as a logarithm: over 0, it is more likely than not */
export function createClassifier(learned) {
  const rows = learned.map((one) => ({ ...one, cues: cuesOf(one.text) }));
  const kinds = ["asks", "promises"].map((kind) => ({ kind, weights: train(rows, kind) }));
  return (sentence) => {
    const cues = cuesOf(sentence);
    const [asks, promises] = kinds.map(({ kind, weights }) => ({ kind, odds: oddsOf(weights, cues) }));
    return asks.odds > promises.odds ? asks : promises;
  };
}
