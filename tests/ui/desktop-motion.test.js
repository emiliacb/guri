/** Search opens and closes in the program that draws the window. The clock goes one frame after each thing. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

describe.skipIf(!findProgram())("Search", () => {
  const guri = createGateway();
  const desktop = createDesktop(guri, undefined, ["1240", "760"]);
  const { ask, key, nodes, write } = desktop;
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const find = async (is) => all((await ask({ tree: true })).tree).find(is)?.bounds;
  const wide = async () => (await find(({ role }) => role === "dialog"))?.[2];
  const isOpen = () => nodes().some((node) => node.key === "finder");
  async function open(how = "keys") {
    if (how === "keys") await key("cmd+k");
    else {
      const [x, y, w, h] = await find(({ name }) => name === "Search…");
      for (const what of ["down", "up"]) await ask({ do: what, x: x + w / 2, y: y + h / 2 });
    }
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
    await ask({ frames: 60 });
  }, 20_000);
  afterAll(() => {
    desktop.stop();
    desktop.close();
  });

  test.each(["mouse", "keys"])("is seen while it opens and closes with the %s, and has the letters that are typed at once", async (how) => {
    await open(how);
    await write("sal");
    expect((await ask({ frames: 2 })).moves).toBe(true);
    await desktop.sees("Create #sal");
    expect((await ask({ frames: 30 })).moves).toBe(false);
    await close();
    expect((await ask({ frames: 1 })).moves).toBe(true);
    expect((await ask({ frames: 30 })).moves).toBe(false);
  });

  test("turns around halfway from where it is", async () => {
    await open();
    await ask({ frames: 20 });
    const whole = await wide();
    await close();
    await ask({ frames: 1 });
    await open();
    const halfway = await wide();
    expect([halfway > whole * 0.94, halfway < whole]).toEqual([true, true]);
    await ask({ frames: 1 });
    expect(await wide()).toBeGreaterThan(halfway);
    await ask({ frames: 20 });
    expect(await wide()).toBe(whole);
    await close();
    await ask({ frames: 20 });
  });

  test("only fades with less motion", async () => {
    await ask({ do: "still" });
    await open();
    await ask({ frames: 20 });
    const whole = await wide();
    await close();
    expect((await ask({ frames: 1 })).moves).toBe(true);
    await open();
    expect(await wide()).toBe(whole);
    await close();
  });
});
