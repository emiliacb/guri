import { expect, test } from "bun:test";
import { safeName } from "../../src/downloads.js";

test("the name of a downloaded file fits in the disk, whole letters, its extension and its number", () => {
  const joined = "ñ".normalize("NFD"); // two characters
  const family = ["👨", "👩", "👧"].join(String.fromCodePoint(0x200d));
  for (const letter of ["a", "ñ", joined, "漢", family]) for (const n of [0, 12]) {
    const name = safeName(`${letter.repeat(300)}.pdf`, n);
    const end = `${n ? " (12)" : ""}.pdf`;
    expect(name).toEndWith(end);
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(200);
    expect(name.slice(0, -end.length).length).toBeGreaterThan(20);
    expect(name.slice(0, -end.length).replaceAll(letter, "")).toBe("");
  }
  expect([safeName("a:b/c.txt", 1), safeName("..."), safeName(" .env"), safeName('<what>|"why"?*.txt')]).toEqual(["a_b_c (1).txt", "file", "env", "_what___why___.txt"]);
});
