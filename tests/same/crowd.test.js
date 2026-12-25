/** The same as states.test.js, where there is more than what fits: what scrolls to each side, and the images of a message. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { keep } from "../../src/gateway.js";
import { addTasks } from "../setup.js";
import { LEFT, RUNS, clear, click, drag, go, openBoth, press, wheel, write } from "./both.js";

const board = click("#left .view-link", "Board");

/** A JPEG that the browser draws, with flat colors, because each one makes smaller a photo in its own way. */
const jpegOf = (page, width, height) => page.value(`(async () => {
  const canvas = new OffscreenCanvas(${width}, ${height});
  const to = canvas.getContext("2d");
  for (const [color, ...box] of [["#3b6ea5", 0, 0, 1, 1], ["#f2c14e", 0.25, 0.25, 0.5, 0.5]]) {
    to.fillStyle = color;
    to.fillRect(box[0] * ${width}, box[1] * ${height}, box[2] * ${width}, box[3] * ${height});
  }
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 1 })).arrayBuffer());
  return bytes.toBase64();
})()`);

async function fill({ guri, page }) {
  const put = (channel, author, text) => guri.dispatch({ channel: guri.channelId(channel), author, content: { text } });
  for (const name of ["a-name-that-is-longer-than-its-row", "a-name-as-long-with-something-new"]) guri.create(name, "emilia");
  put("a-name-as-long-with-something-new", "ana", "This is new.");
  for (let i = 0; i < 26; i++) guri.create(`place-${i}`, "emilia");
  for (let i = 0; i < 12; i++) guri.saveAgent({ name: `agent-${i}`, model: "sonnet", password: null });
  for (const name of ["aside", "a-table", "b-table", "images", "aside/a-name-that-is-longer-than-its-row", "aside/b"]) guri.create(name, "emilia");
  put("aside", "ana", `\`\`\`js\n${"long(); ".repeat(40)}\n\`\`\``);
  put("aside", "ana", `| ${Array.from({ length: 14 }, (_, i) => `Column ${i}`).join(" | ")} |\n|${" --- |".repeat(14)}\n|${" what it has |".repeat(14)}`);
  put("b-table", "ana", "| One | Two | Three |\n| --- | --- | --- |\n| a cell that is quite long and needs a lot of room | another one that is shorter | and the last one, which is the longest of the three, so it takes more |\n\n| Name | What it does | Command |\n| --- | --- | ---: |\n| **guri** | an agent that is always there, and that does *what somebody asks for* | `bun run send ideas` |");
  put("a-table", "ana", "| Who | What | How many |\n| --- | :---: | ---: |\n| guri | `bun run send` | 7 |\n\n| Short | Row |\n| --- | --- |\n| one | two | three, which the header does not have |\n| only one |\n| the | last |\n\n| One | Two |\n| --- | --- |\n| a cell that is longer than the widest that a column can be, which are thirty letters of the largest size | short |");
  guri.join("images", "ana");
  const [wide, tall, small] = [await jpegOf(page, 1200, 400), await jpegOf(page, 300, 900), await jpegOf(page, 90, 30)].map((one) => keep(guri.images, one));
  const broken = keep(guri.images, Buffer.from("ffd8ffc0000b08001e005a01011100", "hex").toString("base64")); // it only says how large it is
  guri.send(`the wide one ${wide}`, { channel: guri.channelId("images"), author: "ana" });
  guri.send(`${tall} and the small one ${small}`, { channel: guri.channelId("images"), author: "emilia" });
  guri.send(`the broken one ${broken}`, { channel: guri.channelId("images"), author: "ana" });
  const tasks = {};
  for (let i = 0; i < 24; i++) {
    guri.create(`guri/emilia/job-${i}`, "emilia", "guri");
    tasks[`guri/emilia/job-${i}`] = { agent: "guri", by: "emilia", state: "working", step: "", since: Date.now(), result: "" };
  }
  addTasks(guri, tasks);
  guri.readPaths();
}

const STATES = {
  "a long sidebar, and long names": [go("ideas")],
  "a long sidebar, a little down": [go("ideas"), wheel("#left .list", 100)],
  "a long sidebar, at the end": [go("ideas"), wheel("#left .list", 9000)],
  "a long sidebar, at its beginning again": [go("ideas"), wheel("#left .list", 9000), wheel("#left .list", -9000)],
  "many agents": [go("ideas")],
  "many agents, after the mouse dragged them": [go("ideas"), drag(".agents", -60)],
  "many agents, back": [go("ideas"), drag(".agents", 200)],
  "a code and a table that are wide": [go("aside")],
  "a long name inside another channel": [go("aside"), press("ArrowLeft", "ArrowRight", "ArrowDown")],
  "tables that need more than one line": [go("a-table")],
  "tables whose columns share the room": [go("b-table")],
  "images": [go("images")],
  "a long board": [board],
  "a long board, down": [board, wheel(".of-board", 100)],
  "what fits, further down": [go("ideas"), write("#"), press(...Array(12).fill("ArrowDown"))],
  "where to go, further down": [go("ideas"), click("button.place"), press(...Array(14).fill("ArrowDown"))],
};

let both;

describe.skipIf(!RUNS).each([["light"], ["dark"]])("in %s", (mode) => {
  beforeAll(async () => {
    both = await openBoth(mode, 1440);
    await fill(both);
    await both.page.has(LEFT, "images");
  }, 30_000);
  afterAll(() => both?.close());

  test.each(Object.entries(STATES))("%s", async (name, steps) => {
    await both.goTo(clear, wheel("#left .list", -9000), ...steps);
    expect(await both.look(name)).toEqual([]);
  }, 20_000);
});
