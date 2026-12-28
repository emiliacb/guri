import { expect, test } from "bun:test";
import { PIXELS, besideText, widthsOf } from "../../src/widths.js";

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
  expect(now({ left: 420, right: 480 }, 1100, both)).toEqual([420, 240]);
  expect(now({ left: 420 }, 760, { left: true, right: false })[0]).toBe(320);
  expect(widthsOf(PIXELS, {}, 1100, both)).toMatchObject({ left: { most: 396 }, right: { most: 412 } });
});

test("the column of the center and the titles of a page have room only while the text keeps its width", () => {
  const fits = (...given) => { const { column, titles } = besideText(PIXELS, ...given); return [column.fits, titles.fits]; };
  expect(fits({}, 839)).toEqual([false, false]);
  expect(fits({}, 840)).toEqual([true, false]);
  expect(fits({}, 860)).toEqual([true, true]);
  expect(fits({}, 1107, true)).toEqual([true, false]); // the column leaves less to the titles
  expect(fits({}, 1108, true)).toEqual([true, true]);
  expect(besideText(PIXELS, { column: 420 }, 900).column).toEqual({ least: 200, now: 260, most: 260, fits: true }); // pulling the edge never leaves it without room
  expect(besideText(PIXELS, { column: 420 }, 2000).column.now).toBe(420);
  expect(besideText(PIXELS, {}, 2000).column.now).toBe(248);
});
