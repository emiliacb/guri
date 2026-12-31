/** Which programs of this computer a screen can open beside it. */
import { expect, test } from "bun:test";
import { programsHere } from "../../src/gateway.js";
import { Plugins } from "../../src/plugins.js";
import { addPlugin, createData } from "../setup.js";

test("only the ones that say it in this computer, and that are on", async () => {
  const dir = createData();
  const here = { title: "Work here", help: "While this is open" };
  addPlugin(dir, "work", "export const open = ({ url, plugins }) => [url, Boolean(plugins)];", { "work/ui/open": { function: "open", here }, "other/ui/open": "open" });
  const plugins = new Plugins(dir);
  const programs = programsHere(plugins, {});
  expect(programs.find("work")).toEqual(here);
  expect(await programs.open("work", { url: "https://a.example" })).toEqual(["https://a.example", true]);
  expect(programs.find("join").title).toBe("Use this computer");
  for (const name of ["other", "tui", "nothing"]) {
    expect(programs.find(name)).toBeUndefined();
    await expect(programs.open(name, {})).rejects.toThrow("cannot be opened from a screen");
  }
  expect(programsHere(plugins, { plugins: { work: { enabled: false } } }).find("work")).toBeUndefined();
});
