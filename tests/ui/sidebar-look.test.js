/** The sidebars of the page after they are used for a while: what is in one line, what is cut, and what the keys do on each row. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { join } from "node:path";
import { ROOT, addChats, createGateway, putFavorite, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, has, login, mouse, open, press, settled, still, value, write } = createBrowser(guri);

const chats = { "helper/emilia/report": { state: "working", agent: "helper", by: "emilia", on: null, since: Date.now() } };

setDefaultTimeout(20_000);
beforeAll(async () => {
  putFavorite(guri, guri.create("sales", "emilia"));
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  addChats(guri, chats);
  guri.channelId("helper/emilia/report");
  guri.join("helper/emilia/report", "emilia");
  for (let i = 0; i < 40; i++) guri.create(`team-${i}`, "emilia");
  await open();
  await login();
}, 30_000);
afterAll(close);

test("Ctrl+R on a favorite renames its channel", async () => {
  const id = guri.channelId("sales");
  await click("#left .row", "sales"); // the favorite is the first one
  await press("Escape");
  await press("ArrowLeft");
  for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "r", code: "KeyR", windowsVirtualKeyCode: 82, modifiers: 2 });
  await settled();
  await until(() => value('document.activeElement.value === "sales"'), "the field has its name");
  await value("document.activeElement.select()");
  await write("orders");
  await until(() => guri.channelPath(id) === "orders", () => guri.channelPath(id));
});

test("the clock of a chat that says nothing is in line with its name", async () => {
  await has("#right .job .since");
  const middle = (selector) => value(`(({ y, height }) => Math.round(y + height / 2))(document.querySelector("#right .job ${selector}").getBoundingClientRect())`);
  expect(Math.abs(await middle(".since") - await middle("b"))).toBeLessThanOrEqual(1);
});

test("the button of each sidebar is at its end of the top bar, also while they are closed", async () => {
  const ends = () => value(`(() => {
    const { left, right } = document.querySelector("#header").getBoundingClientRect();
    const boxes = [...document.querySelectorAll("#header button")].filter((one) => one.checkVisibility()).map((one) => [one.ariaLabel, one.getBoundingClientRect()]).sort(([, one], [, other]) => one.left - other.left);
    const [[first, start], [last, end]] = [boxes[0], boxes.at(-1)];
    return { first, last, room: [start.left - left, right - end.right] };
  })()`);
  for (const does of ["Hide", "Show"]) {
    const { first, last, room } = await ends();
    expect([first, last]).toEqual([`${does} the left sidebar`, `${does} the right sidebar`]);
    expect(room[0]).toBe(room[1]);
    expect(room[0]).toBeLessThan(20);
    for (const side of ["left", "right"]) await click(`#header [aria-label="${does} the ${side} sidebar"]`);
    await has(`#header [aria-label="${does === "Hide" ? "Show" : "Hide"} the right sidebar"]`);
    await still();
  }
});

test("a sidebar that was closed, or is a drawer now, is where it was left", async () => {
  const at = (top) => until(() => value(`document.querySelector("#left .list").scrollTop === ${top}`), `the list is at ${top}`);
  const tap = (button) => value(`document.querySelector('${button}').click()`); // the one of the drawer is not seen beside the conversation
  const drawn = () => value("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))"); // the browser says at each frame where a list is, and what is not seen any more
  const reopen = async (isClosed = "!list.clientHeight") => {
    await drawn();
    await tap("#left .hide");
    await until(() => value(`((list) => ${isClosed})(document.querySelector("#left .list"))`), "it is closed");
    await drawn();
    await tap('[aria-label="Show the left sidebar"]');
  };
  await value('document.querySelector("#left .list").scrollTop = 500');
  await at(500);
  await reopen();
  await at(500);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 700, height: 760, deviceScaleFactor: 1, mobile: false });
  await click('[aria-label="Show the left sidebar"]');
  await at(500);
  await reopen();
  await at(500);
  await value("window.soon = setTimeout, window.setTimeout = (work, ms = 0) => soon(work, ms + 100), true"); // a computer with a lot to do: the drawer is on the screen some frames before its rows have their height
  await reopen('!list.clientHeight && parseFloat(list.querySelector(".parts").style.height) < 500');
  await at(500);
  await value("window.setTimeout = soon, true");
});

test("a row says its whole name only while it is cut", async () => {
  await cdp("Emulation.clearDeviceMetricsOverride");
  const long = "team-with-a-name-that-is-much-longer-than-what-fits";
  guri.create(long, "emilia");
  guri.onChange();
  const row = (name) => `[...document.querySelectorAll("#left .channel .open")].find((one) => one.textContent.includes("${name}"))`;
  const said = async (name) => {
    await until(() => value(`Boolean(${row(name)})`), name);
    const at = await value(`(() => { ${row(name)}.scrollIntoView({ block: "center" }); const { x, y, height } = ${row(name)}.getBoundingClientRect(); return { x: x + 20, y: y + height / 2 }; })()`);
    await mouse("mouseMoved", { x: 650, y: 300 }, "none");
    await mouse("mouseMoved", at, "none");
    return value(`${row(name)}.title`);
  };
  expect([await said("team-2"), await said(long)]).toEqual(["", long]);
});

test("the button that closes the right sidebar over the conversation is in the line of the agents, with the mouse too", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false });
  await click('[aria-label="Show the right sidebar"]');
  await has(".drawer #right .agent", "All");
  await still();
  const boxOf = (selector) => value(`(({ left, right, top, bottom }) => ({ left, right, middle: (top + bottom) / 2 }))(document.querySelector('${selector}').getBoundingClientRect())`);
  const [faces, hides] = [await boxOf("#right .agents"), await boxOf("#right .hide")];
  expect(Math.abs(faces.middle - hides.middle)).toBeLessThanOrEqual(2);
  expect(faces.right).toBeLessThanOrEqual(hides.left);
});

test("every list of the sidebars is of one scale, with no lines and no green, and what is inside is further in", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1300, height: 800, deviceScaleFactor: 1, mobile: false });
  chats["guri/emilia/old"] = { state: "done", agent: "guri", by: "emilia", on: null, since: Date.now() };
  guri.create("team-9/inside", "emilia"); // the ones of a favorite are not inside of it here
  guri.create("guri/emilia/old", "emilia", "emilia", "it is done");
  await guri.call("POST /files/folders", { name: "trips" }, { person: "emilia" });
  guri.onRefresh("GET /files/tree");
  guri.onChange();
  await write("#team-9/inside");
  if (!await value('document.querySelector("#right").checkVisibility()')) await click("#header [aria-label='Show the right sidebar']");
  await has("#right .row.status");
  await still();
  const look = await value(`(() => {
    const seen = (selector) => [...document.querySelectorAll(selector)].filter((one) => one.checkVisibility() && !one.closest(".fly"));
    const rows = seen("#left .row.channel, #left .view-link");
    const inset = (one) => parseFloat(getComputedStyle(one.querySelector(".open")).paddingLeft);
    const all = seen("#left, #left *, #right .list, #right .list *");
    const painted = (side) => all.filter((one) => { const style = getComputedStyle(one); return parseFloat(style[\`border\${side}Width\`]) && style[\`border\${side}Style\`] !== "none" && !/, 0\\)$|transparent/.test(style[\`border\${side}Color\`]); }).filter((one) => !one.matches("button, input, #left")).map((one) => one.className);
    const green = all.filter((one) => [getComputedStyle(one).backgroundColor, getComputedStyle(one).color].some((color) => { const [r, g, b, a = 1] = (color.match(/[\\d.]+/g) ?? []).map(Number); return color.startsWith("rgb") && a && g > r + 40 && g > b + 20; })).map((one) => one.className);
    const faces = seen("#right .agents .agent").map((one) => one.getBoundingClientRect());
    const whose = document.querySelector("#right .whose").getBoundingClientRect();
    return {
      heights: [...new Set(rows.map((one) => one.offsetHeight))],
      insets: [...new Set(rows.filter((one) => !one.matches(".nested")).map(inset))],
      nested: seen("#left .row.channel.nested:not(.all)").map(inset),
      lines: [...painted("Left"), ...painted("Top")], green,
      faces: [...new Set(faces.map(({ height }) => Math.round(height)))],
      around: [Math.round(Math.min(...faces.map(({ top }) => top)) - whose.top), Math.round(whose.bottom - Math.max(...faces.map(({ bottom }) => bottom)))],
      said: document.querySelector("#left").textContent,
    };
  })()`);
  expect([look.heights.length, look.insets.length, look.faces.length]).toEqual([1, 1, 1]);
  expect(look.nested.length).toBeGreaterThan(0);
  expect(Math.min(...look.nested)).toBeGreaterThan(look.insets[0]);
  expect([look.lines, look.green]).toEqual([[], []]);
  expect(Math.min(...look.around)).toBeGreaterThanOrEqual(3);
  expect(look.said).not.toMatch(/Only you|Shared in your conversations/);
});

test("the faces, the field and their words are on two left lines, also on a phone, and the box of a part of the path has its sign", async () => {
  const id = guri.channelId("team-9/inside");
  guri.join("team-9/inside", "guri");
  guri.send("hello there", { channel: id, author: "guri" });
  await write("#team-9/inside");
  await has("#thread .message", "hello there");
  for (const [width, mobile] of [[1300, false], [390, true]]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height: 760, deviceScaleFactor: 1, mobile });
    await still();
    const [face, box, said, typed] = await value(`(() => {
      const x = (node) => Math.round(node.getBoundingClientRect().x);
      const field = document.querySelector("#field");
      return [x(document.querySelector("#thread .message .avatar")), x(document.querySelector("#box")), x(document.querySelector("#thread .message .text")), x(field) + parseFloat(getComputedStyle(field).paddingLeft)];
    })()`);
    expect([width, Math.abs(face - box) <= 1, Math.abs(said - typed) <= 1]).toEqual([width, true, true]);
  }
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1300, height: 760, deviceScaleFactor: 1, mobile: false });
  await still();
  const [part, sign, slash] = await value(`["#header h1 .part.up", "#header h1 .part.up .sign", "#header h1 .slash"].map((selector) => (({ left, right }) => ({ left, right }))(document.querySelector(selector).getBoundingClientRect()))`);
  expect([part.left <= sign.left, sign.right <= part.right, part.right <= slash.left + 1]).toEqual([true, true, true]);
});

test("the three dots are as heavy in the page as in the window", async () => {
  const [page, window_] = await Promise.all(["plugins/wui/icons/more.svg", "plugins/desktop/icons.js"].map((path) => Bun.file(join(ROOT, path)).text()));
  const paths = (code) => [...code.matchAll(/ d="([^"]+)"/g)].map(([, d]) => d);
  const drawn = window_.split("\n").find((line) => line.trim().startsWith("more:"));
  expect([page.includes('stroke-width="4"'), drawn.includes('stroke-width="4"'), paths(drawn)]).toEqual([true, true, paths(page)]);
});

test("that button is in the line of the first title when the agents have one, and what the title has is beside it", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false });
  await click('[aria-label="Show the right sidebar"]');
  const boxes = () => value(`[".hide", ".part-top.first .part-tabs", ".part-top.first .part-more"].map((one) => { const { left, right, top, bottom } = document.querySelector("#right " + one).getBoundingClientRect(); return { left, right, middle: (top + bottom) / 2 }; })`);
  const isBeside = async () => {
    await still();
    const [hides, ...rest] = await boxes();
    for (const { middle, right } of rest) {
      expect(Math.abs(middle - hides.middle)).toBeLessThanOrEqual(2);
      expect(right).toBeLessThanOrEqual(hides.left);
    }
  };
  await guri.call("PATCH /sidebars", { part: "favorites", side: "right", before: null }, { person: "emilia" });
  await until(() => value('document.querySelectorAll("#right .part-top:not(.bare)").length === 2'), "both have a title");
  await isBeside();
  for (const part of ["favorites", "channels", "direct"]) await guri.call("PATCH /sidebars", { part, with: "agents" }, { person: "emilia" });
  await until(() => value('document.querySelectorAll("#right .part-tab").length === 4'), "they are together");
  await isBeside();
  await click("#right .hide");
  await until(() => value('!document.querySelector("#right").checkVisibility()'), "it is closed");
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
