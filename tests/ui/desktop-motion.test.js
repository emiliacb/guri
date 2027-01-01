/** Search opens and closes in the program that draws the window. The clock goes one frame after each thing. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

setDefaultTimeout(180_000);
describe.skipIf(!findProgram())("Search", () => {
  const guri = createGateway();
  const desktop = createDesktop(guri, undefined, ["1240", "760"]);
  const { ask, isStill, key, nodes, write } = desktop;
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const find = async (is) => all((await ask({ tree: true })).tree).find(is)?.bounds;
  /** The box of the field, closed or open. */
  const box = () => find(({ role, name }) => (role === "dialog" && name === "Search") || (role === "button" && name === "Search…"));
  const isOpen = () => nodes().some((node) => node.key === "finds");
  const right = ([x, , w]) => Math.round(x + w);
  const isBetween = (now, field, panel) => [2, 3].every((i) => now[i] > field[i] + 0.15 * (panel[i] - field[i]) && now[i] < panel[i] - 0.15 * (panel[i] - field[i]));
  const click = async ([x, y, w, h]) => { for (const what of ["down", "up"]) await ask({ do: what, x: x + w / 2, y: y + h / 2 }); };
  async function open(how = "keys") {
    if (how === "keys") await key("main+k");
    else await click(await box());
    await until(isOpen);
    await ask({}); // the program has it too
  }
  async function close() {
    await key("escape");
    await until(() => !isOpen());
    await ask({});
  }

  beforeAll(async () => {
    guri.create("sales", "emilia");
    await desktop.open();
    await desktop.login();
    await desktop.sees("sales");
    await ask({ do: "hold" });
    await ask({ pass: 1000 });
  }, 180_000);
  afterAll(() => {
    desktop.stop();
    desktop.close();
  });

  test.each(["mouse", "keys"])("its field grows from its place with the %s, and has the letters that are typed at once", async (how) => {
    const field = await box();
    const one = () => nodes().filter(({ key: name }) => name === "search").length + nodes().filter(({ key: name }) => name === "searched").length;
    expect(one()).toBe(2); // the box and its field, in the two states
    await open(how);
    expect(one()).toBe(2);
    expect((await box()).map(Math.round)).toEqual(field.map(Math.round));
    await ask({ pass: 120 });
    const half = await box();
    await isStill();
    const panel = await box();
    expect([panel[2], isBetween(half, field, panel), right(half), right(panel)]).toEqual([520, true, right(field), right(field)]);
    await close();
    await ask({ pass: 80 });
    expect((await box())[2]).toBeLessThan(half[2]); // it closes faster
    await isStill();
    expect(await box()).toEqual(field);

    await open(how);
    await write("sal");
    await desktop.sees("Create #sal");
    await close();
    await isStill();
  });

  test("turns around halfway from where it is", async () => {
    const field = await box();
    await open();
    await ask({ pass: 60 });
    const opening = await box();
    await close();
    expect((await box())[2]).toBeGreaterThan(opening[2] * 0.9);
    await ask({ pass: 60 });
    const closing = await box();
    expect([closing[2] > field[2], closing[2] < opening[2] + 60]).toEqual([true, true]);
    await open();
    expect((await box())[2]).toBeLessThan(400);
    await isStill();
    expect((await box())[2]).toBe(520);
    await close();
    await isStill();
  });

  test("a click on its empty space leaves it open, and one outside closes it", async () => {
    await open();
    await isStill();
    const [x, y, w, h] = await box();
    await click([x, y + h - 3, w, 0]);
    await write("sal");
    await desktop.sees("Create #sal");
    await click([x, 700, w, 0]);
    await until(() => !isOpen());
    await isStill();
  });

  test("all that it finds fits in a low window", async () => {
    for (let i = 0; i < 20; i++) guri.create(`place ${i}`, "emilia");
    await desktop.sees("place 19");
    await ask({ do: "size", x: 1240, y: 420 });
    await open();
    await isStill();
    const [, y, , h] = await box();
    expect([h > 300, y + h <= 420]).toEqual([true, true]);
    await close();
    await ask({ do: "size", x: 1240, y: 760 });
    await isStill();
  });

  test("only fades with less motion", async () => {
    await ask({ do: "still" });
    await open();
    expect([(await box())[2], (await ask({ frames: 1 })).moves]).toEqual([520, true]);
    await close();
    expect((await box())[2]).toBe(200);
  });

  test("a sidebar that fades over the field does not take its click", async () => {
    await ask({ do: "size", x: 1000, y: 760 });
    await isStill();
    await desktop.press("Show the right sidebar");
    await until(() => nodes().some(({ label }) => label === "Hide the right sidebar"));
    await isStill();
    await click(await find(({ name }) => name === "Hide the right sidebar"));
    await until(() => !nodes().some(({ label }) => label === "Hide the right sidebar"));
    const { moves } = await ask({ pass: 60 });
    await open("mouse");
    expect([moves, isOpen()]).toEqual([true, true]);
  });
});
