import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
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
