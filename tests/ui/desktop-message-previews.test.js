/** What the addresses of a message show in the window, with its program where somebody built it. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { newFolder } from "../folders.js";
import { addPreviews, asked, at } from "../previews.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const isBuilt = Boolean(findProgram());
const desktop = createDesktop(guri, undefined, isBuilt ? ["1000", "900"] : undefined);
const { hear, nodes, sees } = desktop;
const say = (text) => guri.send(text, { channel: "sales", author: "ana" });
const pictures = () => nodes().filter(({ t, name }) => t === "image" && name?.startsWith("preview "));
const waiting = () => nodes().filter(({ nears }) => nears).map(({ nears }) => nears[1]);

setDefaultTimeout(60_000);
beforeAll(async () => {
  addPreviews(guri);
  guri.create("sales", "emilia");
  guri.join("sales", "ana");
  for (let i = 0; i < 40; i++) say(`![one](${at(`/file/16-9.png?${i}`)})`);
  say(`${at("/card/wide.png")} and ![the pot](${at("/card/16-9.png")}) and ![tall](${at("/file/9-16.png")}) and ![gone](${at("/nowhere")})`);
  await desktop.open();
  await desktop.login();
  await sees("sales");
  await desktop.write("#sales");
  await desktop.key("enter");
}, 60_000);
afterAll(() => desktop.stop());

test("a message has its card and its picture, in the space that was kept, and an address alone is a link", async () => {
  if (!isBuilt) for (const address of waiting().slice(-3)) await hear({ act: ["preview", address] });
  await until(() => pictures().some(({ name }) => name.includes("9-16")), "the picture");
  await until(() => nodes().some(({ runs }) => runs?.some(({ s, do: does }) => s === "gone" && does)), "the link");
  expect(pictures().find(({ name }) => name.includes("9-16"))).toMatchObject({ maxh: 236 });
  expect(nodes().filter(({ t }) => t === "card").map(({ words, target }) => [words, target])).toEqual([["the pot", at("/card/16-9.png")]]);
  expect(nodes().find(({ runs }) => runs?.some(({ s }) => s === at("/card/wide.png"))).runs[0].do).toEqual(["open", at("/card/wide.png")]);
  expect(asked.some(({ path }) => path === "/card/wide.png")).toBe(false);
});

test("what is far from the screen waits, with its space", () => {
  expect(waiting().length).toBeGreaterThan(20);
  expect(nodes().find(({ nears }) => nears)).toMatchObject({ h: 236 });
});

test("a GIF moves, and for less motion it is still until it is pressed", async () => {
  if (!isBuilt) return;
  const folder = process.env.PICTURES ?? newFolder();
  /** Whether what is seen changes by itself. */
  const moves = async (name) => {
    const seen = new Set();
    for (let i = 0; i < 6 && seen.size < 2; i++) {
      await desktop.ask({ picture: join(folder, name), pass: 300 }); // each of its four pictures lasts 250 ms
      seen.add(Bun.hash(await Bun.file(join(folder, name)).bytes()));
    }
    return seen.size > 1;
  };
  const bird = () => pictures().find(({ name }) => name.includes("moving.gif"));
  say(`![a bird](${at("/file/moving.gif")})`);
  await until(async () => (await desktop.ask({}), bird()), "the GIF", 60_000); // a frame, which says that it is near
  await desktop.ask({ do: "hold" }); // or a whole second goes on before each picture, which is what the GIF lasts
  expect(await moves("window-gif.png")).toBe(true);
  await desktop.ask({ do: "still" });
  expect(await moves("window-gif-still.png")).toBe(false);
  await desktop.press(bird().key);
  expect(await moves("window-gif-played.png")).toBe(true);
}, 180_000); // each picture of a window without a graphics card takes some seconds
