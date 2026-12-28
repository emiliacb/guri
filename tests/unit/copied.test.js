/** The data of a guri that is opened in another folder. */
import { expect, test } from "bun:test";
import { cpSync, renameSync } from "node:fs";
import { join } from "node:path";
import { tellCopied } from "../../src/gateway.js";
import { newFolder } from "../folders.js";
import { close, createGuri, openGuri } from "../setup.js";

test.each([["whole", () => true], ["without its lock", (path) => !path.includes("lock.db")]])("a copy %s says once that it is one, and the folder that it comes from does not", (_, filter) => {
  const guri = createGuri();
  const { dir } = guri;
  expect(tellCopied(guri)).toBe(false);
  close(guri);
  const [copy, moved] = [newFolder(), join(newFolder(), "moved")];
  cpSync(dir, copy, { recursive: true, filter });

  const open = (folder) => {
    const again = openGuri(folder);
    const said = tellCopied(again);
    const told = again.find("c.path = 'guri/emilia' AND m.content ->> '$.failed'").map(({ content }) => content.text);
    close(again);
    return [said, told];
  };
  const told = [expect.stringContaining("Leave only one open")];
  expect(open(copy)).toEqual([true, told]);
  expect(open(copy)).toEqual([false, told]);
  expect(open(dir)).toEqual([false, []]);
  renameSync(dir, moved);
  expect(open(moved)).toEqual([false, []]);
});
