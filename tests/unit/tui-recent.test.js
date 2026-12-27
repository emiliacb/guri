import { expect, test } from "bun:test";
import { textOf } from "../../plugins/tui/hits.js";
import "../../src/plugins.js"; // guri/ui, for the plugin

const { recentRows } = await import("../../plugins/tui/recent.js");

const talks = (mark, from) => [0, 1, 2].map((i) => ({ id: from + i, name: `${mark}talk${from + i}`, text: `words${from + i}`, when: "10:00" }));
const groups = [{ title: "Channels", rows: talks("#", 1) }, { title: "Team", rows: talks("@", 4) }];
const shown = (width, height, picked) => recentRows(groups, width, height, { picked, colorOf: () => undefined, open() {} }).map((row) => Bun.stripANSI(textOf(row))).join("\n");

test("the picked one is seen whole when not all of them fit, and without one it starts at the top", () => {
  for (const [width, height] of [[40, 5], [40, 2], [90, 4]]) {
    expect(shown(width, height)).toContain("Channels");
    for (const id of [1, 2, 3, 4, 5, 6]) {
      expect(shown(width, height, id)).toContain(`talk${id}`);
      expect(shown(width, height, id)).toContain(`words${id}`);
      expect(shown(width, height, id).split("\n")).toHaveLength(height);
    }
  }
});
