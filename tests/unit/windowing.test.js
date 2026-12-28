/** Of a long conversation only what is seen and a margin is drawn. */
import { expect, test } from "bun:test";
import { createWindowing } from "../../plugins/wui/windowing.js";

const keys = Array.from({ length: 200_000 }, (_, i) => i);
const drawn = (parts) => parts.filter(({ gap }) => gap === undefined).map(({ key }) => key);

test("at the end only the last ones are drawn, and the height of all the rest is in one gap", () => {
  const windowing = createWindowing({ estimate: 50, margin: 500 });
  const parts = windowing.draw(keys, { size: 1000 });
  expect(drawn(parts)).toEqual(keys.slice(-30));
  expect(parts[0]).toEqual({ gap: 50 * (200_000 - 30), after: undefined });
});

test("around one that is in sight, with the ones apart, and what arrives at the end moves nothing", () => {
  const windowing = createWindowing({ estimate: 50, margin: 500 });
  for (const key of [99_999, 100_000]) windowing.measure(key, 800);
  const view = { size: 1000, keep: 100_000, also: [7, 199_999] };
  const parts = windowing.draw(keys, view);
  expect(drawn(parts)).toEqual([7, ...keys.slice(99_985, 100_015), 199_999]);
  expect(parts.filter(({ gap }) => gap !== undefined)).toHaveLength(3);
  expect(drawn(windowing.draw([...keys, 200_000], view))).toEqual(drawn(parts));
  expect(windowing.at(keys, 50 * 1000 + 10)).toBe(1000);
});
