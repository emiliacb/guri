/** The parts of the sidebars in the hand of the person, in the program that draws them. The clock goes one frame after each thing. */
import { afterAll, beforeAll, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findProgram } from "../../plugins/desktop/window.js";
import { pixelsOf } from "../corners.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

setDefaultTimeout(20_000);
const RIGHT = [1100, 300];
const FIRST = JSON.stringify([["left", ["Board", "Wiki", "Routines", "Files", "Favorites", "Channels", "Direct messages"]], ["right", ["Activity"]]]);
const guri = createGateway();
const desktop = createDesktop(guri, undefined, ["1240", "760"]);
const { ask, hear, key, nodes, press, sees } = desktop;

const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
const drawn = async (name) => all((await ask({ tree: true })).tree).filter((node) => node.name === name).map(({ bounds: [x, y, w, h] }) => [x + w / 2, y + h / 2]);
const mouse = (what, [x, y], frames = 1) => ask({ do: what, x, y, frames });
/** Where each part is: the ones that are together have a + between them. */
const sides = () => nodes().filter(({ t }) => t === "places").map(({ side, in: groups }) => [side, groups.map(({ in: heads }) => heads.filter(({ t }) => t === "head").map(({ label }) => label).join("+"))]);
const on = (where) => Object.fromEntries(sides())[where] ?? [];
const isThere = (where, name) => until(() => on(where).includes(name), () => `${name} at the ${where} in ${JSON.stringify(sides())}`);
const settle = () => until(async () => !(await ask({ frames: 20 })).moves, "it is still");

async function take(name) {
  const [from] = await drawn(name);
  await mouse("move", from);
  await mouse("down", from);
  await mouse("move", [from[0] + 8, from[1]]);
  return from;
}
/** Where a hand is on the line of a title, to its right. */
async function rightOf(name) {
  const [[x, y]] = await drawn(name);
  return [x + 70, y];
}
async function carry([x, y], [toX, toY], frames) {
  for (let i = 1; i <= frames; i++) await mouse("move", [x + (toX - x) * i / frames, y + (toY - y) * i / frames]);
}

if (findProgram()) {
  beforeAll(async () => {
    for (const path of ["alpha", "beta", "sales", "wiki"]) guri.create(path, "emilia");
    guri.editChannel(guri.channelId("beta"), { favorite: true }, "emilia");
    await desktop.open();
    await desktop.login();
    await sees("Favorites");
    await ask({ do: "hold" });
  });
  afterAll(() => {
    desktop.stop();
    desktop.close();
  });
  beforeEach(async () => {
    await guri.call("PUT /sidebars", {}, { person: "emilia" });
    guri.onChange();
    await until(() => JSON.stringify(sides()) === FIRST, () => JSON.stringify(sides()));
    await settle();
  });

  test("the sidebars and the center have the same four round corners", async () => {
    const file = join(tmpdir(), `guri-corners-${process.pid}.png`);
    const shown = all((await ask({ picture: file, tree: true })).tree);
    const [left, right] = ["The left sidebar", "The right sidebar"].map((name) => shown.find((node) => node.name === name).bounds);
    const { at } = pixelsOf(readFileSync(file));
    const [, top, , tall] = left;
    for (const [from, to] of [[left[0], left[0] + left[2]], [left[0] + left[2] + 8, right[0] - 8], [right[0], right[0] + right[2]]]) {
      for (const [x, toX] of [[from, 1], [to, -1]]) for (const [y, toY] of [[top, 1], [top + tall, -1]]) {
        const seen = (far) => at(Math.round((x + far * toX) * 2), Math.round((y + far * toY) * 2)).toString("hex");
        expect([x, y, seen(2) === seen(8), seen(5) === seen(8)]).toEqual([x, y, false, true]);
      }
    }
  });

  test("a part goes with the hand to the other sidebar, Undo takes it back, and then nothing moves", async () => {
    const from = await take("Favorites");
    await carry(from, RIGHT, 20);
    await mouse("move", RIGHT, 20);
    await mouse("up", RIGHT);
    await isThere("right", "Favorites");
    await sees("Favorites: at the end of the right sidebar");
    await press("Undo");
    await isThere("left", "Favorites");
    await settle();
  });

  test("a part that is alone has no title, and the menu of its first line empties its sidebar", async () => {
    const field = async () => all((await ask({ tree: true })).tree).find(({ name }) => name === "Search…" || name === "Search").bounds;
    expect(await drawn("Activity")).toEqual([]);
    const before = await field();
    const line = nodes().find(({ key }) => key === "agents");
    await hear({ act: line.alt, x: 1000, y: 60 });
    await press("To the left sidebar");
    await until(() => !sides().some(([side]) => side === "right"));
    await settle();
    expect(await field()).not.toEqual(before);
  });

  test("a sidebar comes and goes in less than 250 ms, turns around halfway, and is there at once with the keys", async () => {
    const at = async () => (await drawn("Wiki"))[0]?.[0] ?? -Infinity;
    await ask({ frames: 60 }); // while a part flies to its place a sidebar goes at its pace
    const first = await at();
    /** The mouse on the button, and then the frames that it moves. */
    const toggle = async (says, next, frames) => {
      const [button] = await drawn(`${says} the left sidebar`);
      await mouse("down", button, 0);
      await mouse("up", button, 0);
      await until(() => nodes().some(({ label }) => label === `${next} the left sidebar`));
      await ask({}); // the program has it too
      await ask({ frames });
    };
    await toggle("Hide", "Show", 15);
    expect(await at()).toBe(-Infinity);
    await toggle("Show", "Hide", 15);
    expect(await at()).toBeCloseTo(first, 0);
    await settle();
    await toggle("Hide", "Show", 4);
    const halfway = await at();
    expect(halfway).toBeLessThan(first - 10);
    await toggle("Show", "Hide", 1);
    expect(Math.abs(await at() - halfway)).toBeLessThan(90); // it goes on from there: a frame at its fastest, and not all the way
    await settle();
    expect(await at()).toBe(first);
    for (const isThere of [false, true]) {
      await key("cmd+b");
      await until(() => nodes().some(({ label }) => label === `${isThere ? "Hide" : "Show"} the left sidebar`));
      await ask({ frames: 1 });
      expect(await at()).toBe(isThere ? first : -Infinity);
    }
  });

  test("one that is thrown over the conversation goes back too, and not to the other sidebar", async () => {
    const from = await take("Favorites");
    await carry(from, [660, 280], 8);
    await mouse("up", [660, 280]);
    await settle();
    expect(on("left")).toContain("Favorites");
  });

  test("one that is let go out of the sidebars stays where it was, also while Favorites is empty", async () => {
    guri.editChannel(guri.channelId("beta"), { favorite: false }, "emilia");
    await guri.call("PATCH /sidebars", { part: "GET /wiki", side: "left", before: "direct" }, { person: "emilia" });
    await until(() => on("left").join() === "Board,Routines,Files,Channels,Wiki,Direct messages");
    await settle();
    const [before, places] = [sides(), JSON.stringify(guri.config.sidebars.emilia.places)];
    const from = await take("Wiki");
    await carry(from, [660, 400], 20);
    await mouse("move", [660, 400], 10);
    expect(on("left").slice(-3)).toEqual(["Channels", "Wiki", "Direct messages"]);
    await mouse("up", [660, 400]);
    await until(() => !on("left").includes("Favorites"));
    await settle();
    expect(sides()).toEqual(before);
    expect(JSON.stringify(guri.config.sidebars.emilia.places)).toBe(places);
    guri.editChannel(guri.channelId("beta"), { favorite: true }, "emilia");
  });

  test("one that is still when it is left over the conversation goes back", async () => {
    const from = await take("Favorites");
    await carry(from, [500, 280], 12);
    await mouse("move", [500, 280], 30);
    await mouse("up", [500, 280]);
    await settle();
    expect(on("left")).toContain("Favorites");
  });

  test("a hand that goes fast over a title does not leave it as a tab", async () => {
    const title = await rightOf("Channels");
    const from = await take("Direct messages");
    await carry(from, title, 4);
    await mouse("up", title);
    await settle();
    expect(on("left").filter((name) => name.includes("+"))).toEqual([]);
  });

  test("a link goes above or below another one by the half that is nearer, never as its tab, and can always go back", async () => {
    const [[, wiki], [, routines]] = [(await drawn("Wiki"))[0], (await drawn("Routines"))[0]];
    for (const [title, by, wanted] of [["Files", 0.3, "Board,Routines,Files,Wiki"], ["Files", -0.3, "Board,Routines,Wiki,Files"], ["Board", -0.3, "Wiki,Board,Routines,Files"], ["Board", 0.3, "Board,Wiki,Routines,Files"]]) {
      const [[x, y]] = await drawn(title);
      const from = await take("Wiki");
      const to = [x, y + by * (routines - wiki)];
      await carry(from, to, 12);
      await mouse("move", to, 30);
      await mouse("up", to);
      await until(() => on("left").slice(0, 4).join() === wanted, () => `${title} ${by}: ${wanted}, and not ${on("left")}`);
      await settle();
      await ask({ frames: 60 });
    }
  });

  test("between the last link and the first list it is one or the other by the nearer", async () => {
    const titled = () => nodes().filter(({ t }) => t === "group").find(({ front }) => front === "GET /wiki").titled;
    for (const [by, isList] of [[48, true], [18, false]]) {
      const [[x, y]] = await drawn("Files");
      const from = await take("Wiki");
      await carry(from, [x, y + by], 12);
      await mouse("move", [x, y + by], 30);
      await mouse("up", [x, y + by]);
      await until(() => on("left").slice(0, 5).join() === "Board,Routines,Files,Wiki,Favorites" && titled() === isList, () => `${by}: ${titled()} ${on("left")}`);
      await settle();
      await ask({ frames: 60 });
    }
  });

  test("a divider is between the links and the lists while a part is carried, also without any of them, and what goes over it changes", async () => {
    const divider = async () => (await drawn("Between the links and the lists"))[0]?.[1];
    const isLink = (id) => guri.config.sidebars.emilia.places?.links.includes(id);
    /** Takes a part near the divider, and then to its other side, as far from it as `by` says. */
    async function cross(name, id, by) {
      expect(await divider()).toBeUndefined();
      const from = await take(name);
      await ask({ frames: 30 });
      const near = [from[0], await divider() - 40 * Math.sign(by)];
      await carry(from, near, 12);
      await mouse("move", near, 40);
      const to = [from[0], await divider() - 16 * Math.sign(by) + by];
      await carry(near, to, 12);
      await mouse("move", to, 30);
      await mouse("up", to);
      await until(() => isLink(id) === by < 0, () => JSON.stringify(guri.config.sidebars.emilia));
      await settle();
      expect(await divider()).toBeUndefined();
    }
    await cross("Files", "GET /files", 8);
    await cross("Files", "GET /files", -8);
    for (const one of ["board", "wiki", "routines", "files"]) await guri.call("PATCH /sidebars", { part: `GET /${one}`, side: "hidden" }, { person: "emilia" });
    await until(() => on("left").length === 3);
    await settle();
    await cross("Channels", "channels", -8);
    await cross("Channels", "channels", 8);
    await cross("Channels", "channels", -8);
    for (const part of ["favorites", "direct"]) await guri.call("PATCH /sidebars", { part, side: "hidden" }, { person: "emilia" });
    await until(() => on("left").length === 1);
    await settle();
    await cross("Channels", "channels", 8);
  });

  test("Channels among the links opens in the column, with what is chosen beside it, until the column is hidden", async () => {
    await desktop.ask({ do: "size", x: 1440, y: 760 }); // with room for the column
    await guri.call("PATCH /sidebars", { part: "channels", side: "left", before: "GET /wiki" }, { person: "emilia" });
    await until(() => on("left")[1] === "Channels");
    await settle();
    expect(await drawn("#alpha")).toEqual([]);
    await press("Channels");
    await until(() => nodes().some(({ label }) => label === "#alpha"), () => desktop.shown());
    await settle();
    const [[link]] = (await drawn("Channels")).toSorted(([one], [other]) => one - other);
    expect((await drawn("#alpha"))[0][0]).toBeGreaterThan(link + 150);
    await press("#alpha");
    await until(() => nodes().some(({ label, fill }) => label === "#alpha" && fill === "raised"));
    await press("listing");
    await until(() => !nodes().some(({ label }) => label === "#alpha"));
    await press("listing");
    await until(() => nodes().some(({ label }) => label === "#alpha"));
    await desktop.ask({ do: "size", x: 1240, y: 760 });
  });

  test("a slow one does", async () => {
    const title = await rightOf("Channels");
    const from = await take("Direct messages");
    const aside = [title[0], from[1]]; // so it is to the right before it comes to the list, which else makes room for it
    await carry(from, aside, 10);
    await carry(aside, title, 20);
    await mouse("move", title, 30);
    await mouse("up", title);
    await isThere("left", "Channels+Direct messages");
  });

  test("an open list does too from above, and stays it under the same hand", async () => {
    const title = await rightOf("Direct messages");
    const from = await take("Channels");
    await carry(from, title, 20);
    await mouse("move", title, 60);
    expect(on("left")).toContain("Direct messages+Channels");
    await mouse("up", title);
    await isThere("left", "Direct messages+Channels");
  });

  for (const side of ["left", "right"]) test(`a list goes between a closed one and the next one at the ${side}, and is a tab only to the right of a title`, async () => {
    for (const part of ["favorites", "direct", "channels"]) await guri.call("PATCH /sidebars", { part, side, before: null, ...(part !== "direct" && { folded: true }) }, { person: "emilia" });
    const lists = () => on(side).filter((name) => /Favorites|Channels|Direct/.test(name)).join();
    await until(() => lists() === "Favorites,Direct messages,Channels", lists);
    await settle();
    const [[, top]] = await drawn("Favorites");
    const right = await rightOf("Favorites");
    const [x, y] = await take("Channels");
    const seen = [];
    let at = y;
    /** Slowly, as who looks for the place. */
    const goes = async (to) => {
      while (at !== to) {
        at += Math.sign(to - at) * Math.min(2, Math.abs(to - at));
        await mouse("move", [x, at], 2);
        if (seen.at(-1)?.now !== lists()) seen.push({ now: lists(), y: at });
      }
    };
    await goes(top - 10);
    await goes(y);
    expect(seen.map(({ now }) => now)).toEqual(["Favorites,Direct messages,Channels", "Favorites,Channels,Direct messages", "Channels,Favorites,Direct messages", "Favorites,Channels,Direct messages", "Favorites,Direct messages,Channels"]);
    const [, enters, leaves, comesBack, goesOut] = seen.map(({ y }) => y);
    expect(Math.min(enters - leaves, goesOut - comesBack)).toBeGreaterThan(40);
    await carry([x, y], right, 30);
    await mouse("move", right, 30);
    expect(lists()).toBe("Favorites+Channels,Direct messages");
    const below = [right[0], right[1] + 23]; // the middle of the two titles
    await carry(right, below, 20);
    await mouse("move", below, 30);
    expect(lists()).toBe("Favorites,Channels,Direct messages");
    await mouse("up", below);
    await settle();
    expect(lists()).toBe("Favorites,Channels,Direct messages");
  });

  test("a second tab that goes straight over the title of another list is not its tab", async () => {
    for (const input of [{ part: "favorites", side: "left", before: null, folded: true }, { part: "direct", side: "left", before: null }, { part: "channels", with: "direct" }]) await guri.call("PATCH /sidebars", input, { person: "emilia" });
    const lists = () => on("left").slice(4).join();
    await until(() => lists() === "Favorites,Direct messages+Channels", lists);
    await settle();
    const [[, y]] = await drawn("Favorites");
    const [[x, from]] = await drawn("Channels");
    await mouse("move", [x, from]);
    await mouse("down", [x, from]);
    const seen = new Set();
    for (let at = from; at > y - 10; at -= 2) {
      await mouse("move", [x, at], 2);
      seen.add(lists());
    }
    await mouse("up", [x, y - 10]);
    await settle();
    expect([...seen]).toEqual(["Favorites,Direct messages+Channels", "Favorites,Channels,Direct messages", "Channels,Favorites,Direct messages"]);
  });

  test("Escape takes it back to where it was", async () => {
    const before = sides();
    const from = await take("Favorites");
    await carry(from, RIGHT, 20);
    await key("escape");
    await settle();
    await mouse("up", RIGHT);
    expect(sides()).toEqual(before);
  });

  test("one that flies can be caught, and goes on from there", async () => {
    const from = await take("Favorites");
    await carry(from, RIGHT, 20);
    await mouse("move", RIGHT, 20);
    await mouse("up", RIGHT);
    await isThere("right", "Favorites");
    await mouse("down", RIGHT);
    await carry(RIGHT, [90, 300], 30);
    await mouse("move", [90, 300], 20);
    await mouse("up", [90, 300]);
    await isThere("left", "Favorites");
    expect(on("right")).not.toContain("Favorites");
  });

  test("what the keys do has no movement", async () => {
    await key("left");
    await until(async () => nodes().some(({ t, ring, label }) => t === "head" && ring && label === "Channels") || !(await key("up")));
    await key(" ");
    for (const [arrow, side, name] of [["up", "left", "Channels"], ["right", "right", "Channels"]]) {
      await key(arrow);
      await until(() => on(side).some((one) => one.includes(name)));
      expect([arrow, (await ask({ frames: 1 })).moves]).toEqual([arrow, false]);
    }
    await key("escape");
    await key("escape");
  });

  test("the border under a part has its own keys, which show more or less rows at once", async () => {
    const border = async () => all((await ask({ tree: true })).tree).find(({ name }) => name === "Height of Channels");
    const kept = () => guri.config.sidebars.emilia.places?.rows.channels;
    const count = nodes().find(({ t, front }) => t === "group" && front === "channels").rows.length;
    for (let i = 0; !(await border()).states?.includes("focused"); i++) {
      expect(i).toBeLessThan(80);
      await key("tab");
    }
    await settle();
    if (process.env.SHOTS) await ask({ picture: `${process.env.SHOTS}/border.png` });
    for (const [arrow, rows] of [["up", count - 1], ["down", undefined], ["down", undefined], ...Array(count).fill(["up"])]) {
      await key(arrow);
      expect([arrow, kept(), (await ask({ frames: 1 })).moves]).toEqual([arrow, kept(), false]);
      if (arrow === "down" || rows) await until(() => kept() === rows, () => `${kept()} and not ${rows}`);
    }
    await until(() => kept() === 2, kept);
    expect((await border()).states).toContain("focused");
  });

  test("a sidebar without parts has a door in the header, which brings back what is hidden", async () => {
    await hear({ act: ["options", "part agents", undefined, "right"], x: 1000, y: 60 });
    await press("Hide");
    await until(() => !on("right").length);
    await press("The right sidebar is empty");
    await press("Show Activity");
    await isThere("right", "Activity");
  });

  test("the settings put each part at the left, at the right or hide it, and all of them as at first", async () => {
    const isKept = (side, id) => until(() => guri.config.sidebars.emilia.places?.[side].flat().includes(id), `${id} is ${side}`);
    await press("settings");
    await press("section sidebars");
    for (const [name, side] of [["Right", "right"], ["Hidden", "hidden"]]) {
      await press("Choose: Channels");
      await press(name);
      await isKept(side, "channels");
      await settle();
    }
    await press("Put back: Put all as at first");
    await press("save");
    await until(() => !guri.config.sidebars.emilia.places, "all as at first");
    await key("escape");
    await isThere("left", "Channels");
  });
}
