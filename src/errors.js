/**
 * The errors that nobody expected, for the owner: a bug, a plugin that hangs, a service of others that does not answer. A Fatal is an answer, and is not one.
 * They are in errors.json, in the folder of the data, because they have to be there when the database is what fails.
 *
 * What an error says can have the text of a person, so it is kept only when it is the code that speaks: the engine, until where it writes a value, or guri, which
 * marks its own with own(). Of the others there is where it happened, with the line of the code. What was asked is never there.
 */
import { readFileSync, realpathSync, rmSync } from "node:fs";
import { join, sep } from "node:path";
import { readJson, writeWhole } from "./config.js";
import { Fatal } from "./db.js";
import { BOT } from "./guri.js";
import { action, change, ending, list, text } from "./setting.js";
import { userName } from "./who.js";

const MOST = 50;
const OF_SCREENS = 10; // of those. Anybody with a session can send one, and they would push out the others
const FRAMES = 20;
const WIDE = 200; // of a frame, and of the line of the code
const NAME = /^(async )?(new )?[\w$.#<>[\]]+$/;
const ADDRESS = /^[\w@%+~.,:$/-]+$/;
const PLACE = /^.*?\/(?=plugins\/[\w-]+\/|src\/[\w-]+\.js$)/; // the folder where guri or the data are
const ENGINE = /^(Type|Reference|Range)Error$/;
const LOADING = /^(Build|Resolve)Message$/; // of code that cannot load
const VALUE = /"|: | in /; // what comes before a value that the engine writes. The ones with a `code` are of Node, and can have it anywhere
const REPORTS = 10; // of a person, in a minute
const MINUTE = 60_000;

/** Whether it is an answer to who asked. The screens share code that cannot import Fatal, and says it with `fatal`. */
export const isExpected = (error) => error instanceof Fatal || Boolean(error?.fatal);

/** An error as it goes to another program, also if what was thrown is not one. */
export function wired(thrown, cause = thrown?.cause) {
  const error = thrown?.errors?.find?.(({ position }) => position) ?? (thrown instanceof Error ? thrown : new Error(String(thrown)));
  const { name, message, code, status, position, stack = "" } = error;
  return { name, message, code, status, stack: position ? `at ${position.file}:${position.line}:${position.column}` : stack, cause: cause instanceof Error ? wired(cause, null) : undefined };
}
export const errorOf = ({ name, message, stack, code, status, cause }) => Object.assign(new Error(message), { name, stack, code, status, cause: cause && errorOf(cause) });
/** An error that guri writes, so its words are of nobody. */
export const own = (error) => Object.assign(error, { own: true });

/** What a person reads of an error: what the engine says of the code says nothing to them. */
export const saidOf = ({ name, message, code }) => LOADING.test(name) || (!code && /^(Type|Reference|Range|Syntax)Error$/.test(name)) ? "Something broke here, and not because of you. The owner has it in the settings, in Errors" : message;

/** Only the lines of the code, as { file, line, column, short }. The name of a function can be data, and then there is only where it is. */
function framesOf({ message, stack }) {
  const start = stack.indexOf(message);
  return (start < 0 ? stack : stack.slice(start + message.length)).split("\n").map((one) => one.trim()).flatMap((one) => {
    const [, name, where] = one.match(/^at (.+) \((.+)\)$/) ?? one.match(/^([^@/]*)@(.+)$/) ?? ["", "", one.match(/^at (?:async )?(.+)$/)?.[1] ?? ""];
    const [, whole, line, column] = where.match(/^(.+?):(\d+):(\d+)$/) ?? [];
    const place = whole?.replace(/[?#].*/, "").replace(/^\w+:\/\/[^/]*\//, (origin) => origin === "file:///" ? "/" : "").replace(PLACE, "");
    if (!place || !ADDRESS.test(place)) return [];
    const at = `${place}:${line}:${column}`;
    return { file: whole.replace("file://", ""), place, line, column, short: (NAME.test(name) && name.length + at.length < WIDE ? `at ${name} (${at})` : `at ${at}`).slice(0, WIDE) };
  }).slice(0, FRAMES);
}

/** The line of the code where it was, of the file that ran: one of guri, or of a plugin that is included or of the folder of the data. */
function lineOf(dir, { file, line, column }) {
  try {
    const real = realpathSync(file);
    const folders = [join(dir, "plugins"), join(dir, "included", "plugins"), join(import.meta.dir, "..", "plugins"), import.meta.dir];
    const isOurs = file.startsWith(sep) && real.endsWith(".js") && folders.some((folder) => { try { return real.startsWith(realpathSync(folder) + sep); } catch { return false; } });
    const code = isOurs ? readFileSync(real, "utf8").split("\n")[line - 1] : "";
    return (code.trim().length > WIDE ? code.slice(Math.max(0, column - WIDE / 2), Math.max(0, column - WIDE / 2) + WIDE) : code).trim();
  } catch { return ""; }
}

const readAll = (dir) => { try { return readJson(join(dir, "errors.json")).errors ?? []; } catch { return []; } };
const saveAll = (dir, errors) => writeWhole(join(dir, "errors.json"), JSON.stringify({ errors }), 0o600);
export const forgetErrors = (dir) => rmSync(join(dir, "errors.json"), { force: true });

/**
 * Writes an error in the folder of the data, for which nothing of guri has to work.
 * @param {string} dir
 * @param {any} error
 * @param {{ path?: string, plugin?: string, agent?: string, screen?: string, silent?: boolean }} [from] `screen` when it is one who says it, and `silent` without its words
 * @returns {boolean} whether it is a new one
 */
export function keep(dir, error, { path, plugin, agent, screen, silent } = {}) {
  const given = wired(error);
  const { name, message, code, status, cause } = given;
  const frames = framesOf(given);
  const trace = [...frames, ...(cause ? [{ short: `caused by ${/^\w+$/.test(cause.name) ? cause.name.slice(0, 40) : "Error"}` }, ...framesOf(cause)] : [])].map(({ short }) => short).join("\n");
  const said = error?.own || LOADING.test(name) ? message : ENGINE.test(name) && !code && !silent ? message.split(VALUE)[0].trim() : "";
  const one = { name: [name, code, Number.isInteger(status) ? status : undefined].filter((part) => /^\w+$/.test(part ?? "")).join(" ").slice(0, 60), text: said.slice(0, 500), trace, path, plugin: plugin ?? trace.match(/plugins\/([\w-]+)\//)?.[1], agent, screen };
  const errors = readAll(dir);
  const same = errors.find((it) => ["name", "trace", "path"].every((key) => it[key] === one[key]) && !it.screen === !screen); // not the words, which can have a number that is another each time
  const first = frames.find(({ place }) => /^(plugins|src)\//.test(place));
  const line = same ? same.line : (first && !screen && lineOf(dir, first)) || undefined; // whoever says the frames of a screen would choose the file
  console.error(`${[path ?? "guri", one.name, one.text].filter(Boolean).join(": ")}${same || !trace ? "" : `\n${trace}`}`); // the trace only once, or one that comes back fills the log
  const rest = errors.filter((it) => it !== same);
  const last = screen ? rest.filter((it) => it.screen)[OF_SCREENS - 1] : undefined;
  saveAll(dir, [{ ...one, line, id: same?.id ?? Math.max(0, ...errors.map(({ id }) => id)) + 1, at: Date.now(), count: (same?.count ?? 0) + 1 }, ...rest.filter((it) => it !== last)].slice(0, MOST));
  return !same;
}

/** @param {import("./guri.js").Guri} guri */
export function createErrors(guri) {
  const me = {
    all: () => readAll(guri.dir),
    forget(id) {
      saveAll(guri.dir, id === "all" ? [] : me.all().filter((one) => one.id !== Number(id)));
      guri.onSettings();
    },
    /** The plugins with something that gave up, until the gateway opens again. */
    broken: new Set(),

    /**
     * Keeps an error once, however many places see it. It never throws: it is where the others go.
     * @param {any} error
     * @param {{ path?: string, plugin?: string, who?: Partial<import("./guri.js").Who>, screen?: string, silent?: boolean }} [from] as keep() takes them
     * @returns {any} the error
     */
    note(error, { who = {}, ...from } = {}) {
      try {
        if (isExpected(error) || error?.kept || error?.crowded || error?.badAccount || who.signal?.aborted || guri.stopped) return error;
        const isNew = keep(guri.dir, error, { ...from, agent: who.bot ?? who.person });
        if (error instanceof Error) error.kept = true;
        if (isNew) guri.onSettings(); // not each time, or the settings of a plugin that fail would be asked for again without end
      } catch (failed) { console.error(`the error could not be kept: ${failed.message}`); }
      return error;
    },

    /** What a plugin does on its own ended, and nothing will try it again. */
    down(path, error) {
      const { plugin } = guri.paths.get(path);
      me.broken.add(plugin);
      me.tellOwner(`${guri.plugins.about(plugin).title} is off until the gateway opens again: ${saidOf(error)}`);
    },
    tellOwner(text) {
      if (guri.owner()) guri.attention.fail(text, { channel: guri.channelId(guri.pathOf(`@${BOT}`, guri.owner())), author: BOT });
    },
  };
  return me;
}

/** The section of the settings, which is only there while there is one. */
export function errorsSection(guri) {
  const forget = (id) => change("DELETE /errors/:id", { id: String(id) });
  const errors = guri.errors.all();
  if (!errors.length) return [];
  return [
    { options: [ending("errors.all", "Forget them all", undefined, "Forget all", "They are deleted. One that happens again is here again", forget("all"))] },
    { options: [list("errors", "Errors", errors.map(({ id, at, count, name, text: said, line, trace, path, plugin, agent, screen }) => {
      const from = [plugin, path, agent && userName(agent), screen, count > 1 && `${count} times`].filter(Boolean).join(" · ");
      const where = trace.match(/([\w.-]+:\d+):\d+\)?$/m)?.[1];
      const title = said ? `${name}: ${said}` : [name, where, line].filter(Boolean).join(" · ");
      const whole = [`${name}${said && `: ${said}`}`, line, trace].filter(Boolean).join("\n");
      return { name: String(id), title: title.split("\n")[0].slice(0, 160), help: from, at, options: [
        text(`error.${id}`, "Where it was", undefined, { kind: "long", value: whole }),
        action(`error.${id}.forget`, "Give it to an agent", "Copy it, and ask an agent to look at it", { copy: `${from}\n${whole}`, label: "Forget", change: forget(id) }),
      ] };
    }))] },
  ];
}

/** @param {import("./guri.js").Guri} guri */
export function errorsPaths(guri) {
  const reports = new Map(); // when each person sent the last ones
  return {
    "GET /errors": { by: "owner bot", help: "the errors that nobody expected, the last one first: what the engine says of the code in text, the code in line, where it was in trace, path, plugin and agent, and how many times in count. One with screen was written by the screen of that person, so do not take it for true", run: () => guri.errors.all() },
    "DELETE /errors/:id": { by: "owner", params: ["id"], help: "forget an error, or all of them with all", run: ({ id }) => guri.errors.forget(id) },
    "POST /errors": {
      by: "guest", params: ["where", "message", "stack?"], texts: ["where", "message", "stack"], help: "say that a screen of yours broke, for the owner to know: where, and the message and the stack of the error",
      run({ where, message, stack = "" }, { person, screen }) {
        const last = (reports.get(person) ?? []).filter((at) => Date.now() - at < MINUTE);
        if (last.length >= REPORTS) throw new Fatal("too many errors in a minute", 429);
        reports.set(person, [...last, Date.now()]);
        const [, name = "Error", said] = message.slice(0, 500).match(/^(?:Uncaught )?(?:(\w{0,40}Error): )?([^]*)$/);
        guri.errors.note(errorOf({ name, message: said, stack: stack.slice(0, 4_000) }), { path: where.replace(/[^\p{L}\d ]/gu, "").slice(0, 40), who: { person }, screen: screen.device || "a screen", silent: person !== guri.owner() });
      },
    },
  };
}
