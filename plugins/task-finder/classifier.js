/** Two small logistic regressions, whether a sentence asks for a task and whether it promises one, over its words, their pairs, the ends of the long ones, and the forms of the verbs, which in Spanish say who does it. */
import text from "./examples.txt";

const EPOCHS = 30;
const RATE = 0.3;
const DECAY = 1e-4;
const HELD_OUT = 5; // one of each so many examples is never learned, only measured

/** Without accents and in small letters, with the same length, so what is found here can be cut from the text. */
export const fold = (written) => written.normalize("NFC").replace(/[À-ž]/g, (letter) => letter.normalize("NFD")[0]).toLowerCase();

/** The forms of any verb in Spanish, by how it ends. Mandó and mandé are of the past, and are apart from mandá, unlike pedí, which can be both. */
const FORMS = Object.entries({ "~ré": /[aei]r[áé]s?$/, "~á": /á$/, "~é": /é$/, "~í": /í$/, "~ó": /ó$/, "~ás": /[áéí]s$/, "~ame": /..[aeiáéí](?:me|te|les?|nos|l[ao]s?)$/, "~ar": /[aeií]r$/, "~o": /..o$/ });

/** @param {string} before the word that goes before: me mandas is a request without its accent too */
function formOf(word, before) {
  if (/^(?:me|nos)$/.test(before) && /[aei]s$/.test(word)) return "~ás";
  return word.length > 2 ? FORMS.find(([, end]) => end.test(word))?.[0] : undefined;
}

function cuesOf(sentence) {
  const written = sentence.normalize("NFC").toLowerCase().replaceAll("’", "'").replace(/\d+/g, "0").match(/[\p{L}'0]+|[^\s\p{L}'0]/gu) ?? [];
  const words = ["^", ...written.map(fold), "$"];
  const accented = written.filter((word) => word !== fold(word)); // mando is a promise, and mandó is of somebody else
  const ends = words.filter((word) => word.length > 4).map((word) => `-${word.slice(-2)}`);
  // An -o alone says little, because many nouns have it.
  const forms = written.flatMap((word, i) => {
    const form = formOf(word, written[i - 1]);
    return form ? [...(form === "~o" ? [] : [form]), `${/^\p{L}/u.test(written[i - 1] ?? "") ? fold(written[i - 1]) : "^"} ${form}`] : [];
  });
  return new Set([...words, ...accented, ...ends, ...forms, ...words.slice(1).map((word, i) => `${words[i]} ${word}`)]);
}

/** @type {{ kind: "asks" | "promises" | "no", language: string, text: string, isHeld: boolean }[]} */
export const examples = text.trim().split("\n\n").flatMap((section) => {
  const [title, ...lines] = section.split("\n");
  const [, kind, language] = title.split(" ");
  return lines.map((line, i) => ({ kind, language, text: line, isHeld: i % HELD_OUT === HELD_OUT - 1 }));
});

const oddsOf = (weights, cues) => [...cues].reduce((sum, cue) => sum + (weights.get(cue) ?? 0), 0) / Math.sqrt(cues.size);

const divisor = (a, b) => b ? divisor(b, a % b) : a;

/** @returns {Map<string, number>} the weight of each cue */
function train(rows, kind) {
  const weights = new Map();
  let step = 367;  while (divisor(step, rows.length) > 1) step++; // else an epoch would see only some of the rows
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[(i * step + epoch) % rows.length]; // mixed, and the same each time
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
