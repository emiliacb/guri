/** How the terminal paints the colors of a person, by what it says of itself. */
import { expect, test } from "bun:test";
import { inksOf } from "../../src/palette.js";
import { newFolder } from "../folders.js";
import { ROOT } from "../setup.js";

const CODE = `await import("./src/plugins.js");
const { codeOf, inked, wear } = await import("./plugins/tui/colors.js");
const { tokenLabel } = await import("./plugins/tui/message.js");
wear();
console.log(JSON.stringify([inked(36), codeOf("#ff0000", true), tokenLabel()]));`;
const paints = (env) => JSON.parse(Bun.spawnSync([process.execPath, "-e", CODE], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: newFolder(), ...env } }).stdout.toString());

test("a terminal that says nothing of its colors has 256, one that says it has all, and NO_COLOR leaves the ones of the terminal", () => {
  const lead = (format) => Bun.color(inksOf().lead, format).slice(2, -1);
  const token = (code) => `\x1b[${code}mtoken> \x1b[0m`;
  expect(paints({ TERM: "xterm-kitty" })).toEqual([lead("ansi-256"), Bun.color("#ff0000", "ansi-256").slice(2, -1).replace("38", "48"), token(lead("ansi-256"))]);
  expect(paints({ TERM: "xterm-kitty", COLORTERM: "truecolor" })).toEqual([lead("ansi-16m"), "48;2;255;0;0", token(lead("ansi-16m"))]);
  expect(paints({ COLORTERM: "truecolor", NO_COLOR: "1" })).toEqual(["36", null, token(36)]);
});
