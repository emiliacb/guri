/** Finds a task in a message of a person to another one: who does it, what, and until when. Nothing here reads or writes anything. */
import { createClassifier, examples, fold } from "./classifier.js";
import { timeIn } from "./times.js";

const SURE = 1.5; // the odds, as a logarithm, from which it is a task: higher finds fewer, and is wrong less
const LONGEST = 80; // characters of a goal
const SENTENCE = 400; // characters: what is longer is pasted
const STEP = 0.25; // what an answer moves
const FAR = 0.75; // so nobody turns it off, or gets anything, with what they answer

const CUE = /\b(?:(?:can|could|would|will) (?:you|u)(?: be able to| please| mind)?|i(?:'d like| need|t would be great if) you to|need you to|make sure (?:to|you)|don'?t forget to|remember to|i(?:'?ll| will|'?m going to|'?m gonna)|let me|(?:podes|podrias|puedes)|(?:necesito|necesitaria|te pido|quiero|te encargo) que|acordate de|no te olvides de|tenes que|(?:yo )?me (?:encargo|ocupo|hago cargo)(?: yo)? del?|encargate (?:vos )?del?|ocupate del?|voy a)(?: |$)/;
const POLITE = /^(?:(?:hey|hi|hola|che|dale|ok|okay|sure|yes|si|yo|please|por favor|porfa|and|y|then|so)\b[\s,]*)+|[\s,]*\b(?:please|por favor|porfa|thanks|thank you|gracias)$/g;
const POINTS = /\b(?:it|that|this|them|lo|los|eso|esto)\b|\w(?:me|te|se)l[oa]s?\b/; // what only the messages before say
const EMPTY = new Set("a al algo an and che con da dale de del do el en eso esto for from he hey hi him hola i i'll i'm it la las le les lo los me mi mis my nos ok on or para please por porfa que se she si so su sus sure te that the them this to tu tus u un una us vos with y yes yo you your can could would will need let podes podrias puedes voy".split(" "));

/** The code, the lines that are quoted and what is between quotes were not said by who writes. */
const saidIn = (text) => text.replace(/```[\s\S]*?(?:```|$)/g, "\n").replace(/^ *>.*$/gm, "").replace(/["“«][^"“«”»\n]*["”»]/g, (quote) => quote.includes(" ") ? "…" : quote);

/** The words that say something, in their order. */
const wordsOf = (text) => [...new Set(fold(text).match(/[\p{L}\d']+/gu))].filter((word) => !EMPTY.has(word));

/** @returns {string} the goal that a part of a sentence says, or nothing if it needs the messages before to be understood */
function goalOf(part, until) {
  if (wordsOf(part).length < (until && !POINTS.test(fold(part)) ? 1 : 2)) return "";
  const cue = fold(part).match(CUE);
  const written = cue ? part.slice(cue.index + cue[0].length) : part;
  const trimmed = written.replace(/^[\s,:;-]+|[\s,:;.!?…-]+$/g, "");
  const polite = [...fold(trimmed).matchAll(POLITE)];
  const start = polite.find(({ index }) => index === 0)?.[0].length ?? 0;
  const goal = trimmed.slice(start, polite.find(({ index }) => index > 0)?.index).match(new RegExp(`^.{1,${LONGEST}}(?=\\s|$)`))?.[0] ?? "";
  return goal && goal[0].toUpperCase() + goal.slice(1);
}

/** @typedef {{ kind: "asks" | "promises", goal: string, until?: number, odds: number }} Task */

let classify;

/**
 * @param {string} text of a message
 * @param {number} now when it was written
 * @returns {Task | undefined} what is most like a task there, which isSure() says if it is
 */
export function find(text, now) {
  classify ??= createClassifier(examples.filter(({ isHeld }) => !isHeld));
  return saidIn(text).split(/(?<=[.!?…])\s+|\n+/).filter((sentence) => sentence.trim() && sentence.length <= SENTENCE).map((sentence) => {
    const { kind, odds } = classify(sentence);
    const parts = sentence.split(/[,;:](?=\s)|(?<=\?)/).filter((part) => part.trim()).map((part) => ({ part, ...classify(part) }));
    const { part } = parts.filter((one) => one.kind === kind).sort((a, b) => b.odds - a.odds)[0] ?? { part: sentence };
    const { until } = timeIn(sentence, now);
    return { kind, goal: goalOf(timeIn(part, now).rest, until), until, odds };
  }).filter(({ goal }) => goal).sort((a, b) => b.odds - a.odds)[0];
}

/** What the answers teach: how much each trait of a task counts. They are too few for more, and a trait says nothing of what was written. */
export const traitsOf = ({ kind, until }) => [kind, until ? "timed" : "open"];

export const isSure = (task, learned) => traitsOf(task).reduce((sum, trait) => sum + (learned[trait] ?? 0), task.odds) > SURE;

/** @returns {Record<string, number>} what is learned, after a task with these traits was accepted or dismissed */
export const learn = (learned, traits, accepted) => ({ ...learned, ...Object.fromEntries(traits.map((trait) => [trait, Math.max(-FAR, Math.min(FAR, (learned[trait] ?? 0) + (accepted ? STEP : -STEP)))])) });

/** Whether two goals are of the same thing, also when one asks for it and the other promises it. The first word is the verb, which changes with who says it. */
export function isSame(one, other) {
  const [few, many] = [one, other].map((goal) => wordsOf(goal)).map((words) => words.length > 1 ? words.slice(1) : words).sort((a, b) => a.length - b.length);
  return few.length > 0 && few.filter((word) => many.includes(word)).length * 2 >= few.length;
}

/** @returns {string | undefined} who a message is for: the only other one of the conversation, or the only one that it names */
export function heardBy(text, author, people) {
  const named = text.match(/@[\p{L}\p{N}_-]+/gu)?.map((name) => name.slice(1).toLowerCase());
  const others = [...new Set(people)].filter((name) => name !== author && (!named || named.includes(name.toLowerCase())));
  return others.length === 1 ? others[0] : undefined;
}
