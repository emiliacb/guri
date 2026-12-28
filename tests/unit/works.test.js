/** What a screen knows of the work of the agents. */
import { expect, setSystemTime, test } from "bun:test";
import { createWork, workTexts } from "../../src/works.js";

const places = [{ id: 1, name: "#sales" }, { id: 2, name: "#terminal" }];
const nameOf = (id) => places[id - 1].name;

test("a message is only seen as waiting if its agent is busy, or if nobody reads it for a while", () => {
  const works = {};
  const said = [];
  const ended = [];
  const app = { state: { channel: 1 }, agents: () => [], views: () => [], places: () => places, placeName: nameOf, titleOf: nameOf, messages: () => said, work: (id) => works[id] };
  const work = createWork(app, () => {}, (bot, { name }) => ended.push(`${bot} in ${name}`));
  const add = (id, text) => said.push({ id, channel: 1, waiting: true, content: { text } });
  const queued = () => work.queued(1).map(({ id }) => id);

  add(1, "@guri hello");
  work.follow();
  expect(queued()).toEqual([]);
  works[2] = { bot: "claude", since: Date.now() - 60_000 };
  work.follow();
  add(2, "@claude, and you?");
  work.follow();
  expect([queued(), work.busyWith(said[1]), work.queued(null)]).toEqual([[2], "claude is in #terminal", []]);
  setSystemTime(Date.now() + 3_000);
  expect([queued(), Math.round(work.lasts(2) / 1000)]).toEqual([[1, 2], 63]);
  setSystemTime();
  works[2] = undefined;
  work.follow();
  expect(ended).toEqual(["claude in #terminal"]);
});

test("the line of the work says what is used and for how long, or what its machine does", () => {
  expect(workTexts({ type: "text" }, 5_400)).toEqual(["Thinking", "· 5s"]);
  expect(workTexts({ type: "command", tool: "bash" }, 125_000)).toEqual(["Using bash", "· 2m 5s"]);
  expect(workTexts({ machine: { state: "starting", bot: "guri" } }, 1)[1]).toBe("");
});
