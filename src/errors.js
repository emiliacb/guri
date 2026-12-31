/**
 * The errors that nobody expected, for the owner: a bug, a plugin that hangs, a service of others that does not answer. A Fatal is an answer, and is not one.
 * They are in errors.json, in the folder of the data, because they have to be there when the database is what fails.
 *
 * What an error says can have the text of a person, so it is kept whole only when it is the owner who asked, or of what a plugin does for everybody. Of the others
 * there is what the engine says of the code, and always where it happened. What was asked is never there.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { readJson, writeWhole } from "./config.js";
import { Fatal } from "./db.js";
import { BOT } from "./guri.js";
import { action, change, ending, list, text } from "./setting.js";
import { userName } from "./who.js";

const MOST = 50;
const FRAMES = 20;
const FRAME = /^\s*(at .*|\S*@\S*):\d+:\d+\)?$/;
const FOR_ALL = /^(service|bridge)\/[^/]+\/open$/;
const OF_CODE = /^(Type|Reference)Error$/; // the engine writes the values after the first "
const ENGINE = /^(Type|Reference|Range|Syntax)Error$/;
const REPORTS = 10; // of a person, in a minute
const MINUTE = 60_000;

/** An error as it goes to another program, also if what was thrown is not one. */
export const wired = (error) => error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : { name: "Error", message: String(error), stack: "" };
export const errorOf = ({ name, message, stack }) => Object.assign(new Error(message), { name, stack });

/** What a person reads of an error that is kept: what the engine says of the code says nothing to them. */
export const saidOf = (guri, { name, message, kept }) => kept && ENGINE.test(name) ? `Something broke here, and not because of you. ${userName(guri.owner())} has it in the settings, in Errors` : message;

/** Only the lines of the code, without what the address of a file has after it. */
function framesOf({ message, stack = "" }) {
  const at = stack.indexOf(message);
  return (at < 0 ? stack : stack.slice(at + message.length)).split("\n").filter((line) => FRAME.test(line)).slice(0, FRAMES)
    .map((line) => line.trim().replace(/[?#][^\s:)]*/g, "").replace(/[^\s(@]*\/(?=(plugins|src)\/)/, "").replace(/\w+:\/\/[^/\s]+\//, "").slice(0, 200)).join("\n");
}

/** @param {import("./guri.js").Guri} guri */
export function createErrors(guri) {
  const path = join(guri.dir, "errors.json");
  const all = () => { try { return readJson(path).errors ?? []; } catch { return []; } };
  const save = (errors) => {
    writeWhole(path, JSON.stringify({ errors }), 0o600);
    guri.onSettings();
  };

  function wordsOf({ name, message }, { path, who = {}, whole }) {
    if (whole || (!who.heard && (FOR_ALL.test(path) || (who.starter ?? who.person) === guri.owner()))) return message;
    return (OF_CODE.test(name) && message.split('"')[0].trim()) || "its words are only for who asked";
  }

  const me = {
    all,
    forget: (id) => save(id === "all" ? [] : all().filter((one) => one.id !== Number(id))),
    /** The plugins with something that gave up, until the gateway opens again. */
    broken: new Set(),

    /**
     * Keeps an error once, however many places see it.
     * @param {any} error
     * @param {{ path?: string, plugin?: string, who?: Partial<import("./guri.js").Who>, whole?: boolean }} [from] `whole` when what it says is of nobody
     * @returns {any} the error
     */
    note(error, from = {}) {
      const { path, who = {} } = from;
      if (error instanceof Fatal || error?.kept || error?.crowded || error?.badAccount || who.signal?.aborted || guri.stopped) return error;
      const { name, message, stack } = wired(error);
      const trace = framesOf({ message, stack });
      const one = guri.clean({ name: [name, error?.code].filter((part) => /^\w+$/.test(part ?? "")).join(" "), text: wordsOf({ name, message }, from).slice(0, 500), trace, path, plugin: from.plugin ?? trace.match(/plugins\/([\w-]+)\//)?.[1], agent: who.bot ?? who.person, screen: who.screen?.device || undefined });
      console.error(`${one.path ?? "guri"}: ${one.name}: ${one.text}\n${trace}`);
      try {
        const errors = all();
        const key = (it) => JSON.stringify([it.name, it.text, it.trace, it.path]);
        const same = errors.find((it) => key(it) === key(one));
        const id = same?.id ?? Math.max(0, ...errors.map((it) => it.id)) + 1;
        save([{ ...one, id, at: Date.now(), count: (same?.count ?? 0) + 1 }, ...errors.filter((it) => it !== same)].slice(0, MOST));
        if (error instanceof Error) error.kept = true;
      } catch (failed) { console.error(`the error could not be kept: ${failed.message}`); }
      return error;
    },

    /** What a plugin does on its own ended, and nothing will try it again. */
    down(path, error) {
      const { plugin } = guri.paths.get(path);
      me.broken.add(plugin);
      me.tellOwner(`${guri.plugins.about(plugin).title} is off until the gateway opens again: ${error.message}`);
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
    { options: [list("errors", "Errors", errors.map(({ id, at, count, name, text: said, trace, path, plugin, agent, screen }) => {
      const from = [plugin, path, agent && userName(agent), screen, count > 1 && `${count} times`].filter(Boolean).join(" · ");
      const whole = `${name}: ${said}\n${trace}`;
      return { name: String(id), title: said.split("\n")[0].slice(0, 100) || name, help: from, at, options: [
        text(`error.${id}`, "Where it was", undefined, { kind: "long", value: whole }),
        action(`error.${id}.forget`, "Give it to an agent", "Copy it, and ask an agent to look at it", { copy: `${from}\n${whole}`, label: "Forget", change: forget(id) }),
      ] };
    }))] },
  ];
}

/** @param {import("./guri.js").Guri} guri */
export function errorsPaths(guri) {
  const reports = new Map(); // when each person sent the last ones
  const cut = (given, most) => String(given ?? "").replace(/[^\P{C}\n]/gu, "").slice(0, most);
  return {
    "GET /errors": { by: "owner bot", help: "the errors that nobody expected, the last one first: what it says in text, where it was in trace, path, plugin and agent, and how many times in count. What was written there is not in them", run: () => guri.errors.all() },
    "DELETE /errors/:id": { by: "owner", params: ["id"], help: "forget an error, or all of them with all", run: ({ id }) => guri.errors.forget(id) },
    "POST /errors": {
      by: "guest", params: ["where", "message", "stack?"], help: "say that a screen of yours broke, for the owner to know: where, and the message and the stack of the error",
      run({ where, message, stack }, who) {
        const last = (reports.get(who.person) ?? []).filter((at) => Date.now() - at < MINUTE);
        if (last.length >= REPORTS) throw new Fatal("too many errors in a minute", 429);
        reports.set(who.person, [...last, Date.now()]);
        const [, name = "Error", said] = cut(message, 500).match(/^(?:Uncaught )?(?:(\w*Error): )?([^]*)$/);
        guri.errors.note(errorOf({ name, message: said, stack: cut(stack, 4_000) }), { path: cut(where, 60), who });
      },
    },
  };
}

export const forgetErrors = (dir) => rmSync(join(dir, "errors.json"), { force: true });
