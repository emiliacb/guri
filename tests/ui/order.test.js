/** The order of the conversations in the sidebar, in the page, in the terminal and in the window: with the mouse and with the keys. */
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { DOWN, LEFT, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const { boxOf, has, mouse, shows, still, value } = browser;

const say = (name) => guri.dispatch({ channel: guri.enter(`@${name}`, "emilia"), author: "emilia", content: { text: "hello" } });
/** All the conversations go by time again. */
async function reset() {
  for (const name of ["helper", "ana", "guri"]) {
    await Bun.sleep(3);
    say(name);
  }
}
const favor = (name, favorite) => guri.editChannel(guri.enter(`@${name}`, "emilia"), { favorite }, "emilia");
const order = () => guri.channelsOf("emilia").filter(({ path }) => /^[a-z]+\/emilia$/.test(path)).map(({ path }) => path.split("/")[0]).join(" ");
const isOrder = (wanted) => until(() => order() === wanted, order);

beforeAll(async () => {
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  for (const name of ["sales", "website", "wiki"]) guri.create(name, "emilia");
  await reset();
  await terminal.open();
  await browser.open();
  await browser.login();
}, 40_000);
afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
});

/** Takes a row of the page to a place and lets it go. */
async function drag(name, to) {
  await still();
  const start = await boxOf(name);
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y - 8 });
  await Bun.sleep(400); // Favorites comes over them
  const there = { ...start, y: await to() };
  await mouse("mouseMoved", there);
  await mouse("mouseReleased", there);
}
const titleAt = () => value(`(({ top, height }) => top + height / 2)(document.querySelector("#left .part-top:has([aria-label='Direct messages'])").getBoundingClientRect())`);

test("in the page the last conversation goes first, and the one that is dragged stays until the next message", async () => {
  await shows("direct", "guri,ana,helper");
  await drag("helper", async () => (await boxOf("guri")).y - 6);
  await shows("direct", "helper,guri,ana");
  await drag("ana", titleAt);
  await shows("direct", "ana,helper,guri");
  expect(order()).toBe("ana helper guri");
  say("guri");
  await shows("direct", "guri,ana,helper");
});

test("a right click in the middle of a drag ends it", async () => {
  await reset();
  await shows("direct", "guri,ana,helper");
  await still();
  const start = await boxOf("helper");
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y - 8 });
  const there = { ...start, y: await titleAt() };
  await mouse("mouseMoved", there);
  await has(".row.dragged", "helper");
  await mouse("mousePressed", there, "right");
  expect(await value('document.querySelector("#left .dragged")?.className ?? ""')).toBe("");
  await mouse("mouseReleased", there, "right");
  await mouse("mouseReleased", there);
  await Bun.sleep(100);
  expect(order()).toBe("guri ana helper");
});

test("in the page a row stays where it was if the one that it would go before is not there now", async () => {
  await reset();
  await shows("direct", "guri,ana,helper");
  await still();
  const start = await boxOf("helper");
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y - 8 });
  await Bun.sleep(400); // Favorites comes over them
  const there = { ...start, y: (await boxOf("ana")).y - 6 };
  await mouse("mouseMoved", there);
  await has("#left .row.before", "ana");
  favor("ana", true);
  await Bun.sleep(200); // the page knows it, and draws it once the row is left
  await mouse("mouseReleased", there);
  await shows("direct", "ana,guri,helper"); // ana is in Favorites
  expect(order()).toBe("guri ana helper");
  favor("ana", false);
  await shows("direct", "guri,ana,helper");
});

test("in the page a row is left in Favorites, which opens under it, Escape leaves all as it was, and one that is taken out can be put back", async () => {
  await reset();
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await browser.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  const favorites = () => (guri.config.sidebars?.emilia?.favorites ?? []).map((id) => guri.channelPath(id)).join(" ");
  const are = (wanted) => until(() => favorites() === wanted, () => `${favorites()} and not ${wanted}`);
  const shot = async (name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, Buffer.from((await browser.cdp("Page.captureScreenshot")).data, "base64")); };
  /** Where a row of a part is, or its title without one. */
  const at = (title, name) => value(`(() => {
    const part = [...document.querySelectorAll(".part-of")].find((one) => one.querySelector(".part-top").textContent.includes(${JSON.stringify(title)}));
    const node = ${JSON.stringify(name ?? "")} ? [...part.querySelectorAll(".row")].find((one) => one.textContent.includes(${JSON.stringify(name ?? "")})) : part.querySelector(".part-top");
    const { left, top, height } = node.getBoundingClientRect();
    return { x: left + 40, y: top + height / 2 };
  })()`);
  async function carry(from, to, by = 0) {
    await still();
    const start = await from();
    await mouse("mousePressed", start);
    await mouse("mouseMoved", { x: start.x, y: start.y - 8 });
    await Bun.sleep(400); // Favorites comes, if it was hidden
    const end = await to();
    await mouse("mouseMoved", { ...end, y: end.y + by });
    await Bun.sleep(300);
    return { ...end, y: end.y + by };
  }
  await guri.call("PATCH /sidebars", { part: "favorites", folded: true }, { person: "emilia" });
  await Bun.sleep(100);
  const there = await carry(() => at("Direct messages", "helper"), () => at("Favorites"));
  await until(() => value('document.querySelector("#left").textContent.includes("Leave it here")'));
  await shot("web 1 over Favorites");
  await browser.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await mouse("mouseReleased", there);
  await until(() => value('!document.querySelector("#left").textContent.includes("Leave it here")'));
  expect(favorites()).toBe("");
  await mouse("mouseReleased", await carry(() => at("Direct messages", "helper"), () => at("Favorites")));
  await are("helper/emilia");
  const second = await carry(() => at("Channels", "sales"), () => at("Favorites", "helper"), -4);
  await shot("web 2 between them");
  expect(await value('(({ left, right }) => left >= 0 && right <= document.querySelector("#left").getBoundingClientRect().right)(document.querySelector(".row-fly").getBoundingClientRect())')).toBe(true);
  await mouse("mouseReleased", second);
  await are("sales helper/emilia");
  await still();
  await shot("web 3 after");
  await mouse("mouseReleased", await carry(() => at("Favorites", "sales"), () => at("Favorites", "helper"), 6));
  await are("helper/emilia sales");
  await mouse("mouseReleased", await carry(() => at("Favorites", "sales"), async () => ({ x: 700, y: 300 })));
  await Bun.sleep(100);
  await are("helper/emilia sales"); // the page takes nothing, so it goes back
  expect(await value('document.querySelector("#left").textContent.split("sales").length')).toBe(2); // it is once
  await mouse("mouseReleased", await carry(() => at("Favorites", "sales"), () => at("Channels")));
  await are("helper/emilia");
  await value('[...document.querySelectorAll("button")].find((one) => one.textContent === "Undo").click()');
  await are("helper/emilia sales");
  const places = JSON.stringify(guri.config.sidebars.emilia.places);
  const ends = await carry(async () => ({ ...await at("Wiki"), x: 220 }), () => at("Favorites", "sales"), -10);
  await shot("web 4 Wiki between them");
  expect(await value('document.querySelector(".fly-pill").getBoundingClientRect().left')).toBeGreaterThanOrEqual(0);
  await mouse("mouseReleased", ends);
  await are("helper/emilia wiki sales");
  const wikis = () => value('[...document.querySelectorAll(".part-of")].flatMap((part) => [...part.querySelectorAll(".part-top, .row")].filter((one) => one.textContent.includes("Wiki")).map((one) => one.matches(".row") ? "row" : "part")).join()');
  await until(async () => await wikis() === "row", "Wiki is a favorite and nothing else");
  await mouse("mouseReleased", await carry(() => at("Favorites", "Wiki"), () => at("Routines")));
  await are("helper/emilia sales");
  await still();
  expect(await wikis()).toBe("part"); // back among the views
  expect(JSON.stringify(guri.config.sidebars.emilia.places)).toBe(places); // where it was
  for (const name of ["sales", "helper/emilia", "wiki"]) guri.editChannel(guri.channelId(name), { favorite: false }, "emilia");
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  guri.onChange();
}, 15_000);

test("the keys of the terminal do the same", async () => {
  await reset();
  await isOrder("guri ana helper");
  await terminal.press(LEFT);
  await until(async () => { if (terminal.chosen()?.includes("@guri")) return true; await terminal.press(DOWN); return false; });
  await terminal.press("m", DOWN);
  await isOrder("ana guri helper");
  await terminal.press(UP);
  await isOrder("guri ana helper");
  await terminal.press(UP); // there is nothing over the first one
  await Bun.sleep(100);
  expect(order()).toBe("guri ana helper");
  await terminal.press("\r", "\x1b");
});

const at = (words) => { const rows = terminal.seen().split("\n"); const y = rows.findIndex((row) => row.includes(words)); return `${rows[y].indexOf(words) + 2};${y + 1}`; };
const [PRESS, MOVE, LEAVE] = [(to) => `\x1b[<0;${to}M`, (to) => `\x1b[<32;${to}M`, (to) => `\x1b[<0;${to}m`];

test("in the terminal the mouse does it too, and a right click or Escape in the middle ends it", async () => {
  await reset();
  await Bun.sleep(300); // it is drawn once for each message
  await terminal.drag("@guri", "@helper");
  await isOrder("ana helper guri");
  const [own, other] = [at("@helper"), at("@ana")];
  await terminal.press(PRESS(own), MOVE(other), `\x1b[<2;${other}M`, `\x1b[<2;${other}m`, LEAVE(other));
  await terminal.press(PRESS(own), MOVE(other), "\x1b", MOVE(other), LEAVE(other));
  await Bun.sleep(100);
  expect(order()).toBe("ana helper guri");
  expect(terminal.seen()).not.toContain("Notify me of");
});

test("in the terminal a row goes to the one that the mouse was on, also if others come before it until it lets go", async () => {
  await reset();
  await isOrder("guri ana helper");
  await until(() => { const rows = terminal.listed(); return rows.indexOf("@guri") < rows.indexOf("@ana") && rows.indexOf("@ana") < rows.indexOf("@helper"); }, () => terminal.listed().join(" / "));
  await terminal.press(PRESS(at("@guri")), MOVE(at("@ana")));
  await until(() => terminal.seen().includes("Favorites"));
  const there = at("@ana");
  await terminal.press(MOVE(there));
  favor("helper", true);
  await until(() => { const rows = terminal.listed(); return rows.indexOf("@helper") < rows.indexOf("Channels"); });
  await terminal.press(LEAVE(there));
  await until(() => order().startsWith("ana"), order);
  favor("helper", false);
  await until(() => !terminal.seen().includes("Favorites"));
});

test("in the terminal the favorites are ordered with the mouse and with the keys", async () => {
  const favorites = () => guri.config.sidebars.emilia.favorites;
  const [sales, website] = ["sales", "website"].map((name) => guri.channelId(name));
  for (const channel of [sales, website]) await guri.call("PATCH /channels/:channel", { channel, favorite: true }, { person: "emilia" });
  const are = (...wanted) => until(() => favorites().join() === wanted.join(), () => `${favorites()} and not ${wanted}`);
  await until(() => { const rows = terminal.listed(); return rows.indexOf("#sales") < rows.indexOf("Channels") && rows.filter((row) => row === "#sales").length === 1; });
  await terminal.drag("#sales", "#website");
  await are(website, sales);
  await terminal.press("\x1b", LEFT);
  await until(async () => { await terminal.press(UP); return terminal.chosen()?.includes("#website") && terminal.seen().includes("Favorites · Enter opens it"); });
  await terminal.press("m", DOWN);
  await are(sales, website);
  await terminal.press("\r", "\x1b");
});

test("in the terminal a row is dragged to Favorites and out of it, Escape leaves all as it was, and it can be taken back", async () => {
  const favorites = () => guri.config.sidebars.emilia.favorites;
  const [sales, website] = ["sales", "website"].map((name) => guri.channelId(name));
  const helper = guri.enter("@helper", "emilia");
  const are = (...wanted) => until(() => favorites().join() === wanted.join(), () => `${favorites()} and not ${wanted}\n${terminal.seen()}`);
  for (const id of [sales, website]) guri.editChannel(id, { favorite: false }, "emilia");
  await guri.call("PATCH /sidebars", { part: "favorites", folded: true }, { person: "emilia" });
  await until(() => terminal.listed().filter((row) => row === "#sales").length === 1);
  const lift = async () => { // Favorites is there only while something is carried
    await terminal.press(PRESS(at("@helper")), MOVE(at("#sales")));
    await until(() => terminal.seen().includes("Favorites"));
  };
  await lift();
  await terminal.press(MOVE(at("Favorites")));
  await until(() => terminal.seen().includes("Leave it here"), terminal.seen);
  await terminal.press("\x1b", LEAVE(at("Favorites")));
  await Bun.sleep(100);
  expect(favorites()).toEqual([]);
  expect(terminal.seen()).not.toContain("Leave it here");
  await lift();
  const there = at("Favorites");
  await terminal.press(MOVE(there), LEAVE(there));
  await are(helper);
  const [sells, first] = [at("#sales"), at("@helper")];
  await terminal.press(PRESS(sells), MOVE(first), LEAVE(first)); // before it
  await are(sales, helper);
  const [wiki, between] = [at("Wiki"), at("@helper")];
  await terminal.press(PRESS(wiki), MOVE(between), LEAVE(between));
  await are(sales, guri.channelId("wiki"), helper);
  guri.editChannel(guri.channelId("wiki"), { favorite: false }, "emilia");
  await are(sales, helper);
  await terminal.press(PRESS(at("#sales")), MOVE("70;12"), LEAVE("70;12")); // the conversation takes nothing
  await Bun.sleep(100);
  expect(favorites()).toEqual([sales, helper]);
  const [own, out] = [at("#sales"), at("Direct messages")];
  await terminal.press(PRESS(own), MOVE(out), LEAVE(out));
  await are(helper);
  await guri.call("PATCH /channels/:channel", { channel: helper, favorite: false }, { person: "emilia" });
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
});

async function unlink() {
  for (const id of guri.config.sidebars?.emilia?.favorites ?? []) guri.editChannel(id, { favorite: false }, "emilia");
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
}
/** Channels and Favorites among the links, so what they have is in the column. */
async function link() {
  await unlink();
  for (const part of ["channels", "favorites"]) await guri.call("PATCH /sidebars", { part, side: "left", before: "GET /board", link: true }, { person: "emilia" });
}
const channels = () => guri.channelsOf("emilia").map(({ path }) => path).filter((path) => ["sales", "website"].includes(path)).join(" ");
const kept = () => guri.config.sidebars.emilia.favorites.map((id) => guri.channelPath(id)).join(" ");
const areKept = (wanted) => until(() => kept() === wanted, () => `${kept()} and not ${wanted}`);

describe("with Channels and Favorites among the links", () => {
  beforeEach(link);
  afterAll(async () => {
    await terminal.press("\x1b");
    await unlink();
  });

  test("the rows of the column are carried in the page as the ones of a sidebar, and it begins at its top", async () => {
    const at = (selector, name) => value(`(({ left, top, height }) => ({ x: left + 40, y: top + height / 2 }))([...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(name)})).getBoundingClientRect())`);
    async function carry(from, to, by = 0) {
      await still();
      const start = await at(...from);
      await mouse("mousePressed", start);
      await mouse("mouseMoved", { x: start.x, y: start.y - 8 });
      await Bun.sleep(100);
      await still();
      const there = await at(...to);
      await mouse("mouseMoved", { x: there.x, y: there.y + by });
      await mouse("mouseReleased", { x: there.x, y: there.y + by });
    }
    const [row, title] = [".column .row", "#left .part-top"];
    await browser.click(title, "Channels");
    await has(row, "website");
    const [first, last] = channels().split(" ");
    await carry([row, last], [row, first], -4);
    await until(() => channels() === `${last} ${first}`, channels);
    await carry([row, "sales"], [title, "Favorites"]);
    await areKept("sales");
    await value('document.querySelector(".column .listing").style.minHeight = "3000px", document.querySelector(".column:not([hidden])").scrollTop = 200');
    await browser.click(title, "Favorites");
    await has(row, "sales");
    expect(await value('document.querySelector(".column:not([hidden])").scrollTop')).toBe(0);
    await value('document.querySelector(".column .listing").style.minHeight = ""');
    await carry([row, "sales"], ["#left .row", "helper"]);
    await areKept("");
    await has(".column", "Drag here what you use the most");
    await carry(["#left .row", "helper"], [".column .note", "Leave it here"]);
    await areKept("helper/emilia");
    await carry(["#left .row", "ana"], [row, "helper"], -4);
    await areKept("ana/emilia helper/emilia");
    await carry([row, "ana"], [row, "helper"], 6);
    await areKept("helper/emilia ana/emilia");
  });

  test("and in the terminal", async () => {
    /** Where a text is, from a column of the screen on. */
    const spot = (words, from = 0) => { const rows = terminal.seen().split("\n"); const y = rows.findIndex((row) => row.indexOf(words, from) >= 0); return y < 0 ? undefined : `${rows[y].indexOf(words, from) + 2};${y + 1}`; };
    const sees = (...what) => until(() => spot(...what), terminal.seen);
    const carry = async (from, to) => terminal.press(PRESS(from), MOVE(to), LEAVE(to));
    const wide = terminal.seen().split("\n").find((row) => row.includes("│")).indexOf("│");
    await until(() => { const rows = terminal.listed(); return rows.indexOf("Channels") < rows.indexOf("Board") && !rows.includes("#sales"); }, terminal.seen);
    await terminal.press(PRESS(spot("Channels")), LEAVE(spot("Channels")));
    await sees("#website", wide);
    const [first, last] = channels().split(" ");
    await carry(spot(`#${last}`, wide), spot(`#${first}`, wide));
    await until(() => channels() === `${last} ${first}`, channels);
    await carry(spot("#sales", wide), spot("Favorites"));
    await areKept("sales");
    await terminal.press(PRESS(spot("Favorites")), LEAVE(spot("Favorites")));
    await until(() => !spot("#website", wide) && spot("#sales", wide), terminal.seen);
    await carry(spot("#sales", wide), spot("Direct messages"));
    await areKept("");
    await sees("Drag here", wide);
    await carry(spot("@helper"), spot("Drag here", wide));
    await areKept("helper/emilia");
    await sees("@helper", wide);
    await carry(spot("@ana"), spot("@helper", wide));
    await areKept("ana/emilia helper/emilia");
    await until(() => spot("@ana", wide) && spot("@helper", wide), terminal.seen);
    await carry(spot("@ana", wide), spot("@helper", wide));
    await areKept("helper/emilia ana/emilia");
    await carry(spot("Board"), spot("@helper", wide)); // a part goes nowhere there
    await Bun.sleep(100);
    expect(guri.config.sidebars.emilia.places.left.flat()).toContain("GET /board");
  });
});

describe.skipIf(!findProgram())("in the window", () => {
  const desktop = createDesktop(guri, undefined, ["1000", "700"]);
  const ids = (names) => names.map((name) => guri.channelId(name));
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const rows = async () => all((await desktop.ask({ tree: true })).tree).filter(({ role }) => role === "button").map(({ name, bounds: [x, y, w, h] }) => ({ name, x: x + w / 2, y: y + h / 2 }));
  /** Takes the row of that name to where another one is, a bit over its middle or below it. */
  async function pull(name, other, by, at = 0) {
    await until(async () => !(await desktop.ask({})).moves, "it is still");
    const found = await rows();
    const named = (some, one) => some.filter((row) => row.name === one)[at];
    const { x, y } = named(found, name);
    await desktop.ask({ do: "down", x, y });
    await desktop.ask({ do: "move", x, y: y - 12 });
    await until(async () => (await rows()).some((row) => row.name === "Favorites") && !(await desktop.ask({ frames: 20 })).moves, "Favorites is there");
    const to = named(await rows(), other);
    await desktop.ask({ do: "move", x, y: to.y + by });
    if (process.env.SHOTS) await desktop.ask({ picture: `${process.env.SHOTS}/window-${name}-${at}.png` });
    await desktop.ask({ do: "up", x, y: to.y + by });
  }

  beforeAll(async () => {
    await reset();
    for (const channel of ids(["sales", "website"])) guri.editChannel(channel, { favorite: false }, "emilia"); // each name is then in one row
    await desktop.open();
    await desktop.login();
    await until(async () => (await rows()).some(({ name }) => name === "@helper"), desktop.shown);
  }, 20_000);
  afterAll(() => {
    desktop.stop();
    desktop.close();
  });

  test("the mouse orders the conversations too, and a click still opens", async () => {
    await isOrder("guri ana helper");
    await pull("@helper", "@guri", -4);
    await isOrder("helper guri ana");
    await pull("@helper", "@ana", 6);
    await isOrder("guri ana helper");
    await desktop.press(`row ${guri.enter("@ana", "emilia")}`);
    await until(() => desktop.said("title") === "@ana", () => desktop.said("title"));
  });

  test("and the channels, which do not leave their part", async () => {
    const channels = () => guri.channelsOf("emilia").map(({ path }) => path).filter((path) => ["sales", "website"].includes(path)).join(" ");
    const [first, last] = channels().split(" ");
    await pull(`#${last}`, `#${first}`, -4);
    await until(() => channels() === `${last} ${first}`, channels);
    await pull(`#${last}`, "@helper", 6);
    await Bun.sleep(100);
    expect(channels()).toBe(`${last} ${first}`);
    await isOrder("guri ana helper");
    await pull(`#${last}`, `#${first}`, 6);
    await until(() => channels() === `${first} ${last}`, channels);
  });

  test("a row goes to the one that it was left on, also if others left since the window drew them, and nowhere if that one did", async () => {
    await reset();
    await isOrder("guri ana helper");
    const talk = (name) => desktop.nodes().find(({ key }) => key === `row ${guri.enter(`@${name}`, "emilia")}`);
    /** What the program says when a row is left on another one, by what it drew before a third one went to Favorites. */
    async function leave(name, other, below, gone) {
      const [{ carries }, { takes, place }] = [talk(name), talk(other)];
      favor(gone, true);
      await until(() => !talk(gone)?.takes.includes("direct"), desktop.shown);
      await desktop.hear({ act: ["carry", "left", carries.id, "start"] });
      await desktop.hear({ act: [...takes, carries, place.at + below] });
      await desktop.hear({ act: ["carry", "left", carries.id, "end"] });
      await Bun.sleep(100);
      favor(gone, false);
      await until(() => talk(gone)?.takes.includes("direct"), desktop.shown);
    }
    await leave("guri", "ana", 1, "ana");
    expect(order()).toBe("guri ana helper");
    await leave("helper", "ana", 0, "guri");
    expect(order().replace("guri", "").trim().split(/ +/)).toEqual(["helper", "ana"]);
    await reset();
  });

  test("and the favorites", async () => {
    const favorites = () => guri.config.sidebars.emilia.favorites;
    const isKept = (names) => until(() => favorites().join() === ids(names).join(), () => `${favorites()} and not ${ids(names)}`);
    for (const channel of ids(["sales", "website"])) guri.editChannel(channel, { favorite: true }, "emilia");
    guri.onChange();
    await until(async () => (await rows()).filter(({ name }) => name === "#website").length === 1 && !(await desktop.ask({})).moves, desktop.shown);
    const kept = favorites().map((id) => id === ids(["sales"])[0] ? "sales" : "website");
    await pull(`#${kept[1]}`, `#${kept[0]}`, -4);
    await isKept(kept.toReversed());
    await pull(`#${kept[1]}`, `#${kept[0]}`, 6);
    await isKept(kept);
  });

  test("a row is left in Favorites, which opens under it, Escape leaves all as it was, and one that is taken out can be put back", async () => {
    const favorites = () => guri.config.sidebars.emilia.favorites.map((id) => guri.channelPath(id)).join(" ");
    const are = (wanted) => until(() => favorites() === wanted, () => `${favorites()} and not ${wanted}`);
    for (const channel of ids(["sales", "website"])) guri.editChannel(channel, { favorite: false }, "emilia");
    await guri.call("PATCH /sidebars", { part: "favorites", folded: true }, { person: "emilia" });
    await until(async () => (await rows()).filter(({ name }) => name === "#sales").length === 1 && !(await desktop.ask({})).moves, desktop.shown);
    const [row, title] = ["@helper", "Favorites"].map((name) => (rows) => rows.find((one) => one.name === name));
    const from = row(await rows());
    await desktop.ask({ do: "down", x: from.x, y: from.y });
    await desktop.ask({ do: "move", x: from.x, y: from.y - 12 });
    await until(async () => title(await rows()) && !(await desktop.ask({ frames: 20 })).moves, "Favorites is there");
    const to = title(await rows());
    await desktop.ask({ do: "move", x: to.x, y: to.y });
    await until(() => desktop.shown().includes("Leave it here"), desktop.shown);
    if (process.env.SHOTS) await desktop.ask({ picture: `${process.env.SHOTS}/window 1 over Favorites.png` });
    await desktop.ask({ do: "key", key: "escape" });
    await desktop.ask({ do: "up", x: to.x, y: to.y });
    await until(() => !desktop.shown().includes("Leave it here"), desktop.shown);
    expect(favorites()).toBe("");
    await pull("@helper", "Favorites", 0);
    await are("helper/emilia");
    await pull("#sales", "@helper", -4);
    await are("sales helper/emilia");
    if (process.env.SHOTS) await desktop.ask({ picture: `${process.env.SHOTS}/window 3 after.png` });
    await pull("#sales", "#website", 4);
    await are("helper/emilia");
    await until(() => desktop.shown().includes("#sales is not in your favorites"), desktop.shown);
    await desktop.press("undo");
    await are("sales helper/emilia");
    await until(async () => (await rows()).filter(({ name }) => name === "#sales").length === 1, desktop.shown);
    await until(async () => !(await desktop.ask({})).moves, "it is still");
    const taken = (await rows()).find(({ name }) => name === "#sales");
    await desktop.ask({ do: "down", x: taken.x, y: taken.y });
    await desktop.ask({ do: "move", x: taken.x + 12, y: taken.y });
    await desktop.ask({ do: "move", x: 600, y: 300 });
    await desktop.ask({ do: "up", x: 600, y: 300 });
    await Bun.sleep(100);
    expect(favorites()).toBe("sales helper/emilia"); // the conversation takes nothing, so it goes back
    const places = JSON.stringify(guri.config.sidebars.emilia.places);
    for (const [name, at] of [["#sales", 0], ["Wiki", 0]]) { // another window takes the keys
      await until(async () => !(await desktop.ask({})).moves, "it is still");
      const [from, to] = [(await rows()).filter((one) => one.name === name)[at], (await rows()).find((one) => one.name === "@ana")];
      await desktop.ask({ do: "down", x: from.x, y: from.y });
      await desktop.ask({ do: "move", x: from.x, y: from.y + 12 });
      await desktop.ask({ do: "move", x: to.x, y: to.y });
      await desktop.ask({ do: "blur" });
      await desktop.ask({ do: "up", x: to.x, y: to.y });
      await Bun.sleep(100);
      expect([favorites(), JSON.stringify(guri.config.sidebars.emilia.places)]).toEqual(["sales helper/emilia", places]);
    }
    await pull("Wiki", "@helper", -10);
    await are("sales wiki helper/emilia");
    const isOnce = (check) => until(async () => { const all = (await rows()).map(({ name }) => name); return all.filter((name) => name === "Wiki").length === 1 && check(all.indexOf("Wiki"), all.indexOf("#sales")); }, desktop.shown);
    await isOnce((wiki, sales) => wiki > sales);
    await pull("Wiki", "Board", 0);
    await are("sales helper/emilia");
    await isOnce((wiki, sales) => wiki < sales);
    expect(JSON.stringify(guri.config.sidebars.emilia.places)).toBe(places); // where it was
  }, 15_000);

  test("the rows of the column are carried as the ones of a sidebar", async () => {
    await link();
    const isStill = () => until(async () => !(await desktop.ask({ frames: 20 })).moves, "it is still");
    /** Where the last thing with a name is, which is the one of the column if both have it. */
    const spot = async (name) => all((await desktop.ask({ tree: true })).tree).filter((node) => node.name === name).map(({ bounds: [x, y, w, h] }) => ({ x: x + w / 2, y: y + h / 2 })).toSorted((one, other) => one.x - other.x);
    async function carry(name, to, by = 0) {
      await isStill();
      const { x, y } = (await spot(name)).at(-1);
      await desktop.ask({ do: "down", x, y });
      await desktop.ask({ do: "move", x, y: y - 12 });
      await isStill();
      const there = await to();
      await desktop.ask({ do: "move", x: there.x, y: there.y + by });
      await desktop.ask({ do: "up", x: there.x, y: there.y + by });
    }
    const [inColumn, inSide] = [-1, 0].map((at) => (name) => async () => (await spot(name)).at(at));
    await until(async () => !(await spot("#sales")).length, desktop.shown);
    await desktop.press("Channels");
    await until(async () => (await spot("#website")).length, desktop.shown);
    const [first, last] = channels().split(" ");
    await carry(`#${last}`, inColumn(`#${first}`), -4);
    await until(() => channels() === `${last} ${first}`, channels);
    await carry("#sales", inSide("Favorites"));
    await areKept("sales");
    await desktop.press("Favorites");
    await until(async () => !(await spot("#website")).length && (await spot("#sales")).length, desktop.shown);
    await carry("#sales", inSide("@helper"));
    await areKept("");
    await desktop.sees("Drag here");
    await carry("@helper", async () => {
      const { x, y } = (await spot("Leave it here"))[0];
      return { x, y };
    });
    await areKept("helper/emilia");
    await carry("@ana", inColumn("@helper"), -4);
    await areKept("ana/emilia helper/emilia");
    await carry("@ana", inColumn("@helper"), 6);
    await areKept("helper/emilia ana/emilia");
  }, 15_000);
});

test("nothing failed in the page", () => expect(browser.errors).toEqual([]));
