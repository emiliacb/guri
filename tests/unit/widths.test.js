import { expect, test } from "bun:test";
import { PIXELS, widthsOf } from "../../src/widths.js";

const both = { left: true, right: true };
const now = (...given) => Object.values(widthsOf(PIXELS, ...given)).map((one) => one.now);

test("the sidebars have the width that the person asked for, between the least and the most", () => {
  expect(now({}, 1300, both)).toEqual([248, 264]);
  expect(now({ left: 300, right: 340 }, 1300, both)).toEqual([300, 340]);
  expect(now({ left: 10, right: 10 }, 1300, both)).toEqual([200, 220]);
  expect(now({ left: 900, right: 900 }, 3000, both)).toEqual([420, 480]);
  expect(now({}, Infinity, both)).toEqual([248, 264]); // a window before it says its width
});

test("on a small screen the conversation keeps its place, and the right sidebar is the first one to give it", () => {
  expect(now({ left: 400, right: 400 }, 1140, both)).toEqual([400, 300]);
  expect(now({ left: 420, right: 480 }, 1100, both)).toEqual([420, 220]);
  expect(now({ left: 420 }, 760, { left: true, right: false })).toEqual([320, 264]);
  expect(widthsOf(PIXELS, {}, 1100, both)).toMatchObject({ left: { most: 396 }, right: { most: 412 } });
});
