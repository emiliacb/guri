/** The guides that the bots read: `skills/<name>/SKILL.md` of guri, and of each plugin that has its own. */
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "./db.js";

/** One part of a long text, for a bot. */
export function pieceOf(whole, from, most) {
  const end = Number(from) + most;
  return `${whole.slice(Number(from), end)}${end < whole.length ? `\n[it goes on: ask for it from ${end} of ${whole.length}]` : ""}`;
}

/** @param {import("./guri.js").Guri} guri */
export function guidesPaths(guri) {
  const { plugins } = guri;
  /** By name. A plugin cannot take the place of a guide of guri, and a link could lead to any file, so none is read. */
  function guides() {
    const found = new Map();
    for (const folder of [realpathSync(plugins.root), ...plugins.names().map((name) => plugins.folderOf(name))]) {
      for (const path of [...new Bun.Glob("skills/*/SKILL.md").scanSync(folder)].sort()) {
        const [, name] = path.split(/[\\/]/);
        const file = join(folder, path);
        if (!found.has(name) && realpathSync(file) === file) found.set(name, readFileSync(file, "utf8"));
      }
    }
    return found;
  }

  return {
    "GET /guides": {
      by: "bot", help: "the guides that there are, each with what it is for",
      run: () => [...guides()].map(([name, text]) => `${name}: ${text.match(/^description: (.+)$/m)?.[1] ?? ""}`).join("\n"),
    },
    "GET /guides/:name": {
      by: "bot", params: ["name", "from?"], help: "read a guide of GET /guides, and from which character if it is long: make-plugin before you make or change a plugin or a screen of guri, and use-paths for all the paths",
      run({ name, from = 0 }, who) {
        const text = guides().get(name);
        if (text === undefined) throw new Fatal(`there is no guide called ${name}`, 404);
        return pieceOf(text, from, Math.floor(guri.setting("bash_chars", guri.channelPath(who.channel)) / 2)); // as JSON it is longer, and a command only gives the end of what does not fit
      },
    },
  };
}
