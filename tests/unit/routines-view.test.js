import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { givenBy, pickedIn, stepped } from "../../src/view.js";
import { attendRoutines, createGuri as openGuri, settle } from "../setup.js";

const at = (text) => setSystemTime(new Date(`${text}Z`));
const ofPath = (guri, path) => guri.find("c.path = ?", path);
const contents = (guri, path = "routines") => ofPath(guri, path).map(({ content }) => content);
const inside = (guri) => guri.channels().filter((path) => path.startsWith("routines/"));
/** What a person asks for out of a conversation, in one line. */
const routine = (guri, line) => {
  const [first, every, ...text] = line.split(" ");
  return guri.call("POST /routines", { first, every, text: text.join(" ") }, { person: "emilia" });
};

/** The time comes. */
async function attend(guri, text) {
  at(text);
  await attendRoutines(guri);
  await settle(guri);
}

beforeEach(() => at("2030-01-01T08:00"));
const opened = [];
const createGuri = () => opened[opened.push(openGuri()) - 1];
afterEach(() => {
  setSystemTime();
  for (const guri of opened.splice(0)) guri.stopped = true; // or its timer writes a routine in the middle of another test with this clock
});

const view = async (guri, person = "emilia") => (await guri.call("GET /routines", {}, { person })).rows;
const summaryOf = (rows) => rows.map(({ title, status, text }) => [title, status, Array.isArray(text) ? text.map((part) => typeof part === "string" ? part : "*").join("") : text]);
const change = (guri, input, person = "emilia") => guri.call("PATCH /routines/:id", input, { person }).then(() => "", (error) => error.message);

test("the view says what each one does, when, and how the last one ended, in groups", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d check the mail");
  await routine(guri, "09:00 once call the bank");
  expect(guri.views().find(({ title }) => title === "Routines")).toEqual({ path: "GET /routines", title: "Routines", kind: "list", icon: "clock", place: "center", channel: "routines" });
  expect(summaryOf(await view(guri))).toEqual([["check the mail", "Active", "Every day at * · Next * · Has not run yet · guri"], ["call the bank", "Active", "Once, * · Has not run yet · guri"]]);
  await attend(guri, "2030-01-01T09:00");
  const rows = await view(guri);
  expect(summaryOf(rows)).toEqual([["check the mail", "Active", "Every day at * · Next * · Last *: done · guri"], ["call the bank", "Finished", "Once, * · Last *: done · guri"]]);
  expect(rows[0].beside.groups[1].facts).toEqual([[[{ at: Date.now() }], "done"]]);
  expect(await view(guri, "ana")).toEqual([]);
});

test("a paused one does not run, and on again it waits for its next time", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  const [{ id }] = ofPath(guri, "routines");
  expect(await change(guri, { id, paused: true }, "ana")).toContain("you have no routine");
  await change(guri, { id, paused: true });
  await attend(guri, "2030-01-03T10:00");
  expect(inside(guri)).toEqual([]);
  expect((await view(guri))[0].status).toBe("Paused");
  await change(guri, { id, paused: false });
  await attend(guri, "2030-01-03T10:01");
  expect(inside(guri)).toEqual([]);
  expect(contents(guri)[0].first).toBe("2030-01-04T09:00:00.000Z");
});

test("the person runs one now, and changes what it asks and when", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  const [{ id }] = ofPath(guri, "routines");
  const run = (person) => guri.call("POST /routines/:id/runs", { id }, { person }).then(() => "", (error) => error.message);
  expect(await run("ana")).toContain("you have no routine");
  expect(await run("emilia")).toBe("");
  await settle(guri);
  expect(contents(guri, inside(guri)[0])[0]).toMatchObject({ text: "@guri x", asked: id });
  await attend(guri, "2030-01-01T09:00");
  expect(contents(guri, inside(guri)[0]).filter(({ asked }) => asked)).toHaveLength(2);
  expect(await change(guri, { id, text: "/quit" })).toContain("write what to do");
  expect(await change(guri, { id, every: "1m" })).toContain("from 5m");
  expect(await change(guri, { id, first: "2029-01-01T09:00" })).toContain("has not passed");
  await change(guri, { id, text: "read the news", every: "1w", first: "2030-01-02T07:00" });
  expect(contents(guri)[0]).toMatchObject({ text: "@guri read the news", every: "1w", first: "2030-01-02T07:00:00.000Z" });
});

const fieldsOf = async (guri) => (await view(guri))[0].beside.actions[0];

test("how often is read and written in words, and the short form works too", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  const [{ id }] = ofPath(guri, "routines");
  expect((await fieldsOf(guri)).fields[2].value).toBe("every day");
  for (const [written, kept] of [["Every 2 hours", "2h"], ["every week", "1w"], ["every 30 minutes", "30m"], ["3d", "3d"], ["once", "once"]]) {
    expect(await change(guri, { id, every: written })).toBe("");
    expect(contents(guri)[0].every).toBe(kept);
  }
  expect(await change(guri, { id, every: "every minute" })).toContain("from 5m");
  // What a bot reads can be written back as it is.
  expect(await guri.call("POST /routines", { first: "10:00", every: "every 2 hours", text: "y" }, { person: "emilia" })).toContain("every 2 hours · next");
});

test("running more often does not write at once the time of today that passed", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1w x");
  const [{ id }] = ofPath(guri, "routines");
  await attend(guri, "2030-01-03T10:00");
  const ran = inside(guri).length;
  await change(guri, { id, every: "every day" });
  await attend(guri, "2030-01-03T10:01");
  expect(inside(guri)).toHaveLength(ran);
  expect(contents(guri)[0].first).toBe("2030-01-04T09:00:00.000Z");
});

test("what the form sends: an hour alone is the next one here, and new line breaks count", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  const edit = await fieldsOf(guri);
  setSystemTime(new Date(2030, 0, 1, 10, 0));
  const [, first] = edit.fields;
  expect(givenBy(edit, { first: "09:00" }).first).toBe(new Date(2030, 0, 2, 9, 0).toISOString().slice(0, 16));
  expect(givenBy(edit, { first: "11:30" }).first).toBe(new Date(2030, 0, 1, 11, 30).toISOString().slice(0, 16));
  expect(givenBy(edit, { text: edit.fields[0].value, first: first.value, every: "every day" })).toEqual({ id: edit.input.id });
  expect(givenBy(edit, { text: edit.fields[0].value.replace(" ", "\n") }).text).toBe("@guri\nx");
});

test("a finished one is removed, and its channel is not one of yours anymore", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 once call the bank");
  await attend(guri, "2030-01-01T09:00");
  const [row] = await view(guri);
  const remove = row.beside.actions.at(-1);
  expect(remove).toMatchObject({ title: "remove", path: "DELETE /routines/:id" });
  await guri.call(remove.path, remove.input, { person: "emilia" });
  expect(summaryOf(await view(guri))).toEqual([["call-the-bank", "Others", "No routine of yours writes here"]]);
});

test("one that runs once from now on still does its next time", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  const [{ id }] = ofPath(guri, "routines");
  await attend(guri, "2030-01-01T09:00");
  const ran = inside(guri).map((path) => contents(guri, path).length);
  await change(guri, { id, every: "once" });
  await attend(guri, "2030-01-01T09:01");
  expect(inside(guri).map((path) => contents(guri, path).length)).toEqual(ran);
  expect(contents(guri)[0].first).toBe("2030-01-02T09:00:00.000Z");
  expect((await view(guri))[0].status).toBe("Active");
});

test("a written time moves by its parts, and a month without that day gives its last one", () => {
  expect(stepped("2027-01-31 09:00", "Month", 1)).toBe("2027-02-28 09:00");
  expect(stepped("2028-02-29 09:00", "FullYear", 1)).toBe("2029-02-28 09:00");
  expect(stepped("2027-01-31 23:30", "Minutes", 30)).toBe("2027-02-01 00:00");
  expect(pickedIn("2027-01-31 09:00")).toEqual(["2027-01-31", "09:00"]);
  expect(pickedIn("2027-01-31")).toEqual(["2027-01-31", "00:00"]);
  expect(pickedIn("2027-01-31 09:")).toEqual(["2027-01-31", "00:00"]);
  expect(pickedIn("some day")[0]).toMatch(/^\d{4}-\d\d-\d\d$/);
});

test("a written time moves by the clock also where the hour changes", () => {
  const zone = process.env.TZ;
  process.env.TZ = "Europe/Madrid"; // on 2027-03-28 there is no 02:30
  try {
    expect(new Date(2027, 6, 1).getTimezoneOffset()).toBe(-120);
    expect(stepped("2027-03-28 03:00", "Minutes", -30)).toBe("2027-03-28 02:30");
    expect(stepped("2027-03-27 02:30", "Date", 1)).toBe("2027-03-28 02:30");
    expect(stepped("2027-03-28 02:30", "Date", 1)).toBe("2027-03-29 02:30");
    expect(pickedIn("2027-03-28 02:30")).toEqual(["2027-03-28", "02:30"]);
  } finally {
    process.env.TZ = zone ?? "UTC";
  }
});
