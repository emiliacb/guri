/** A routine that is open in the terminal, only with the keys. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { addRoutine, createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, click, press, seen, sees } = terminal;

const routine = () => guri.find("c.path = ?", "routines").findLast(({ content }) => content.every);
const text = "@guri water the plants\nand feed the cat";

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await addRoutine(guri);
  await addRoutine(guri, { text: "water the plants" });
  guri.amend(routine(), "emilia", { text });
  await terminal.open();
});
afterAll(() => terminal.screen.kill());

test("Enter opens it with its data beside the list, which stays, and the keys reach its actions", async () => {
  await press(ESCAPE, LEFT);
  await until(async () => { await press(UP); return terminal.chosen().includes("Routines"); });
  await press("\r");
  await sees("check the mail");
  await press(DOWN);
  await chooses("check the mail");
  await press("\r");
  await sees("Last runs");
  await press("\t", "\t", "\t"); // past the left sidebar and the column, to the data
  await sees("p pause");
  await press("p");
  await sees("Paused");
  await sees("Resume");
  await press(ESCAPE); // to the text
  await sees("Text · ");
  await sees("▴ Paused");
  expect(seen()).toContain("water the plants"); // the list stays
});

test("its fields keep what they had: lines are not lost, how often is said in words, and Enter through them changes nothing", async () => {
  const { first } = routine().content;
  await press(LEFT);
  await until(async () => { await press(UP); return terminal.chosen().includes("water"); }, () => seen());
  await press("\r");
  await sees("Not all of this channel");
  await press("\t", "\t", "\t", "e");
  await sees("What it asks");
  await sees("and feed the cat");
  await press("\r");
  await sees("Next time");
  const dayOf = () => seen().match(/\d{4}-\d\d-(\d\d) \d\d:\d\d/)[1];
  const day = dayOf();
  await press(UP);
  await until(() => dayOf() !== day, () => seen());
  await press(DOWN);
  await until(() => dayOf() === day, () => seen());
  const month = /Mo Tu We Th Fr Sa Su/;
  expect(seen()).toMatch(month);
  const other = day === "15" ? "16" : "15";
  await click(other, { after: "Mo Tu We" });
  await until(() => dayOf() === other, () => seen());
  expect(seen().split(`-${other} `)).toHaveLength(2); // only in its field, and not where a page gets its name
  const written = seen().match(/\d{4}-\d\d-\d\d \d\d:\d\d/)[0];
  const titleOf = (by) => new Date(Date.UTC(Number(written.slice(0, 4)), Number(written.slice(5, 7)) - 1 + by)).toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" });
  await click("Mo Tu We"); // no day and no arrow: the form stays with what it has
  await click(" › ", { after: titleOf(0) });
  await sees(titleOf(1));
  expect(seen()).toContain(written); // looking at another month chooses nothing
  await click("15", { after: "Mo Tu We" });
  await until(() => seen().includes(`${new Date(Date.UTC(Number(written.slice(0, 4)), Number(written.slice(5, 7)), 15)).toISOString().slice(0, 10)} ${written.slice(11)}`), () => seen());
  await press(...Array(16).fill("\x7f"), `${written.slice(0, 8)}${day}${written.slice(10)}`);
  await until(() => dayOf() === day, () => seen());
  await press("\r");
  await sees("How often");
  await sees("every day");
  await press("\r");
  await sees("Who does it");
  await press("\r");
  await until(() => !seen().includes("Who does it"), () => seen());
  expect(routine().content).toMatchObject({ text, first, every: "1d" });
});

test("who does it is chosen from a list with people and agents, with the arrows or by its name", async () => {
  const names = guri.agents().map(({ name }) => name);
  const choose = async (...keys) => {
    await press("\t", "\t", "\t", "e"); // after a form the keys are in the text again
    for (const field of ["What it asks", "Next time", "How often"]) {
      await sees(field);
      await press("\r");
    }
    await sees("Who does it");
    for (const name of names) await sees(`│ @${name[0].toUpperCase()}${name.slice(1)} `);
    expect(seen()).not.toContain("undefined");
    await press(...keys, "\r");
    await until(() => !seen().includes("Who does it"), () => seen());
  };
  const steps = names.indexOf("ana") - names.indexOf("guri");
  await choose(...Array(Math.abs(steps)).fill(steps < 0 ? UP : DOWN));
  await until(() => routine().content.text === text.replace("@guri", "@ana"));
  expect(guri.channelPath(routine().content.to)).toBe("ana/emilia");
  guri.saveAgent({ name: "gur", model: null, password: "a hash" }); // before a change, which brings it to the list, after guri
  await choose("guri");
  await until(() => routine().content.text === text);
  await choose("gur");
  await until(() => routine().content.text === text.replace("@guri", "@gur"), () => routine().content.text);
  await choose("guri");
  await until(() => routine().content.text === text);
});

test("where there is no room beside, the data scrolls with the page keys, and the field being written is in sight", async () => {
  terminal.screen.terminal.resize(60, 16);
  await sees(" ‹ ");
  await press(ESCAPE); // to the list
  await until(async () => { await press(UP); return terminal.chosen().includes("water"); }, () => seen());
  await press("\r");
  await sees("↓ more");
  await press("\t", "\t");
  for (let i = 0; i < 4; i++) await press("\x1b[6~");
  await sees("Last runs");
  await press("e");
  await sees("and feed the cat");
  await press("\x1b\r", "now");
  await sees("now");
  await press(ESCAPE);
  expect(routine().content.text).toBe(text);
});

test("the whole channel opens with the keys and with the mouse, and the data is gone", async () => {
  terminal.screen.terminal.resize(130, 34);
  await sees("Routines");
  const openIt = async () => {
    await terminal.click("Routines");
    await sees("Choose one at the left.");
    await terminal.click("water");
    await sees("Show the whole channel");
  };
  await openIt();
  await press("\t", "\t", "\t", DOWN, "\r");
  await until(() => !seen().includes("Last runs"), () => seen());
  await openIt();
  await terminal.click("Show the whole channel");
  await until(() => !seen().includes("Last runs"), () => seen());
});
