import { expect, test } from "bun:test";
import { ICONS } from "../../plugins/desktop/icons.js";

test("the three dots of the window are the ones of the page", async () => {
  const drawn = (svg) => [/<g stroke-width="([\d.]+)"|stroke-width="([\d.]+)"/.exec(svg.replace(/<svg[^>]*>/, ""))?.[1], svg.match(/d="[^"]+"/g)];
  const page = await Bun.file(new URL("../../plugins/wui/icons/more.svg", import.meta.url)).text();
  expect(drawn(ICONS.more)).toEqual([/stroke-width="([\d.]+)"/.exec(page)[1], page.match(/d="[^"]+"/g)]);
});
