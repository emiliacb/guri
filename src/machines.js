/** What the machines of the agents do, in the words that every screen shows. It says "computer", for who never heard of machines. */
import { when } from "./thread.js";
import { userName } from "./who.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ORDER = ["failed", "starting", "waking", "on"];

const inTime = (ms) => ms < MINUTE ? `${Math.ceil(ms / 1_000)}s` : ms < 2 * HOUR ? `${Math.ceil(ms / MINUTE)} min` : `${Math.ceil(ms / HOUR)} h`;

/** How the text of a machine begins when the program of a turn could not hide the keys of the models in it. The reason comes after. */
export const NOT_HIDDEN = "The keys are not hidden from the agents here: ";

/** The text of a machine that was made again, which can also say that the keys are not hidden. */
export const both = (gone, note) => [gone, note].filter(Boolean).join(". ") || undefined;

/** The sentence of a machine, which `Machine` in rows.js describes, with the name that is shown of its agent in `called`. The one that starts has its seconds. `now` is the time in the gateway, as all of its times. */
export function machineText({ bot, called, state, text, again, at }, now) {
  const why = text ? `: ${text}` : "";
  if (state === "asleep") return `The computer of ${called} is asleep. It wakes up when it has to run something`;
  const hidden = text?.indexOf(NOT_HIDDEN) ?? -1;
  if (state === "on" && hidden === 0) return `The keys are not hidden from the agents in the computer of ${called}: ${text.slice(NOT_HIDDEN.length)}`;
  if (state === "on" && hidden > 0) return `The computer of ${called} is new: ${text.slice(0, hidden)}The keys are not hidden from the agents in it: ${text.slice(hidden + NOT_HIDDEN.length)}`;
  if (state === "on") return `The computer of ${called} is new${why}`;
  if (state === "failed") return `The computer of ${called} did not start${why}${again ? `. Write to ${userName(bot)} again ${again > now ? `in ${inTime(again - now)}` : "now"}` : ""}`;
  const doing = state === "waking" ? `Waking up the computer of ${called}` : `Starting the computer of ${called} for this channel`;
  return doing + why + (again > now ? `. It tries again in ${inTime(again - now)}` : ` · ${Math.max(0, Math.floor((now - (at ?? now)) / 1_000))}s`);
}

/** The state of a machine in a few words. */
export const stateWord = ({ state, text }) => `${{ on: "On", asleep: "Asleep", starting: "Starting its computer", waking: "Waking up", failed: "Did not start" }[state]}${text ? `: ${text}` : ""}`;

/**
 * Why a turn did not start yet: for the model, or for a computer of a `place`. `before` is how many go first, `began` when the oldest one that works there did, and `until` when there can be another computer.
 * @typedef {{ place?: string, before: number, began?: number, until?: number }} Queued
 * @param {Queued} queued
 * @param {number} now the time in the gateway
 */
export function queueText({ place, before, began, until }, now) {
  if (until) return `${place} starts no more computers for now · next at ${when(until)}`;
  return [`Waiting for ${place ? "a computer" : "the model"}`, before && `${before} before`, began && `the one ahead began ${inTime(Math.max(1, now - began))} ago`].filter(Boolean).join(" · ");
}

/**
 * What to say of the machines of a channel while no agent works there. The ones that are asleep go together at the end.
 * @returns {{ text: string, state: string, moves: boolean }[]} `moves` if the text changes with the time
 */
export function machineLines(machines, now) {
  const lines = ORDER.flatMap((state) => machines.filter((one) => one.state === state && (state !== "on" || one.text)))
    .map((one) => ({ text: machineText(one, now), state: one.state, moves: one.state === "starting" || one.state === "waking" || one.again > now }));
  const asleep = machines.filter(({ state }) => state === "asleep");
  const names = asleep.map(({ called }) => called);
  const text = names.length > 1 ? `The computers of ${names.slice(0, -1).join(", ")} and ${names.at(-1)} are asleep. Each one wakes up when it has to run something` : asleep.map((one) => machineText(one, now)).join();
  return text ? [...lines, { text, state: "asleep", moves: false }] : lines;
}
