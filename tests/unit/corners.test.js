/** The corners of the window are the ones of the page. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import "../setup.js";

const { CORNER } = await import("../../plugins/desktop/elements.js"); // setup.js says first what guri/ui is

test("the window and the page have the same corners", () => {
  const css = readFileSync(join(import.meta.dir, "..", "..", "plugins", "wui", "page.css"), "utf8");
  const page = Object.fromEntries([...css.matchAll(/--corner(?:-(\w+))?: calc\(([\d.]+)(px|%)/g)].map(([, name = "medium", size, unit]) => [name, unit === "%" ? size / 100 : Number(size)]));
  const { sheet, ...others } = page; // only a phone has it
  expect(others).toEqual(CORNER);
});
