import { expect, test } from "bun:test";
import { headOf, lasted, lineOf, workOf } from "../../src/jobs.js";

const agents = [{ name: "emilia", model: null }, { name: "guri", model: "one" }, { name: "claude", model: "two" }, { name: "scout", model: "two" }];
const place = (id, name, chat) => ({ id, name, goal: "done", progress: { agent: name.slice(1).split("/")[0], since: id, step: "", waits: [], ...chat } });
const places = [
  { id: 1, name: "#sales" }, { id: 2, name: "@claude" },
  place(9, "@claude/prices page", { state: "needs", needs: { text: "Which price?" } }),
  place(4, "@claude/new header", { state: "working", step: "Using bash" }),
  place(5, "@guri/publish it", { state: "todo", step: "After new header" }),
  place(3, "@guri/flights", { state: "needs", needs: { text: "The page did not open", failed: true } }),
  place(6, "@guri/texts", { state: "done", result: "four lines" }),
  place(7, "@guri/days", { state: "archived" }),
  place(8, "@guri/old", { state: "archived", result: "", step: "by guri" }),
];
const seen = (shown) => workOf(places, agents, shown).rows.map(({ title, text = "" }) => `${title}: ${text}`);

test("the chats are in their parts, by when they started, and what needs nothing now is folded", () => {
  expect(seen()).toEqual(["flights: The page did not open", "prices page: Which price?", "new header: Using bash", "To do: ", "Done: ", "Archived: "]);
  expect(seen({ isFolded: (part) => part === "done" }).slice(3)).toEqual(["To do: ", "publish it: After new header", "Done: ", "Archived: ", "old: Goal met, archived by guri", "days: Archived"]);
  expect(workOf(places.slice(0, 2), agents).rows).toEqual([]);
  expect(workOf(places, agents).rows.map(({ heading }) => heading)).toEqual(["Needs attention", undefined, "Working now", undefined, undefined, undefined]);
});

test("there is a tab for each agent, which leaves only its chats, with a mark if one needs the person", () => {
  const { tabs } = workOf(places, agents);
  expect(tabs.map(({ title, current, notifies = false }) => [title, current, notifies])).toEqual([["All", true, false], ["guri", false, true], ["claude", false, true], ["scout", false, false]]);
  expect(seen({ only: "claude" })).toEqual(["prices page: Which price?", "new header: Using bash"]);
  expect(seen({ only: "gone" })).toEqual(seen());
});

test("a person has their tab and their part as an agent does, and only what waits for who looks needs attention", () => {
  const all = [...places,
    place(10, "@ana/contract", { state: "todo", agent: "ana", on: "ana", step: "Waiting for ana" }),
    place(11, "@ana/menu", { state: "todo", agent: "emilia", on: "emilia", step: "ana asked you for this" }),
    place(12, "@ana/photos", { state: "needs", agent: "emilia", on: "ana", step: "Waiting for ana", needs: { text: "Which ones?" } }),
    place(13, "@ana/invoice", { state: "needs", agent: "ana", on: "emilia", step: "", needs: { text: "Which account?" } }),
    place(14, "@ana/keys", { state: "working", agent: "ana", step: "Started" }),
  ];
  const { tabs, rows } = workOf(all, agents.toSpliced(1, 0, { name: "ana", model: null }), { me: "emilia", isFolded: () => false });
  expect(tabs.map(({ title, notifies = false }) => [title, notifies])).toEqual([["All", false], ["emilia", true], ["ana", true], ["guri", true], ["claude", true], ["scout", false]]);
  const people = rows.filter(({ agent }) => ["ana", "emilia"].includes(agent)).map(({ title, part, text, live }) => [title, part, text, live]);
  expect(people).toEqual([["menu", "needs", "ana asked you for this", false], ["invoice", "needs", "Which account?", false], ["keys", "working", "Started", false], ["contract", "todo", "Waiting for ana", false], ["photos", "waiting", "Waiting for ana", false]]);
});

test("a conversation says its goal, and a chat where it was asked", () => {
  const all = [...places, { id: 10, name: "@guri/page", goal: "it\nis  out\n", progress: { state: "archived", result: "yes", from: 1 } }, { id: 11, name: "@guri/page/one", goal: "one", progress: { state: "archived", from: 99 } }];
  const app = (places, views = []) => ({ places: () => places, views: () => views, agents: () => agents.with(1, { ...agents[1], fullname: "Guri Luna" }) });
  expect(headOf(app(all), 10)).toEqual({ parts: [{ title: "Guri Luna" }, { title: "page", id: 10 }], goal: "Goal met, archived: it is out", asked: { id: 1, title: "Asked in #sales" } });
  expect(headOf(app(all), 11)).toMatchObject({ parts: [{ title: "Guri Luna" }, { title: "page", id: 10 }, { title: "one", id: 11 }], goal: "Archived: one", asked: undefined });
  expect([headOf(app(all), 1).goal, headOf(app(all), null).parts]).toEqual(["", []]);
  const pages = [{ id: 1, name: "#wiki" }, { id: 2, name: "#wiki/trip" }, { id: 3, name: "@guri/one", progress: { state: "working", from: 2 } }];
  const [page, chat] = [2, 3].map((id) => headOf(app(pages, [{ kind: "pages", channel: "wiki", path: "GET /wiki" }]), id));
  expect([page.parts, chat.asked.title]).toEqual([[{ title: "Wiki", view: "GET /wiki" }, { title: "Trip", id: 2 }], "Asked in Trip"]);
});

test("a clock has seconds, and then minutes", () => {
  expect([lasted(-5), lasted(59_999), lasted(65_000), lineOf({ state: "working" }), lineOf({ state: "todo", step: "" })]).toEqual(["0s", "59s", "1m 05s", "", "Not started"]);
});

test("what waits has the next one to start first, whatever the order of its channels, also with one agent", () => {
  const waiting = (id, name, waits) => place(id, name, { state: "waiting", waits });
  const chain = [waiting(24, "@guri/rubric", [23]), waiting(23, "@claude/draft", [22]), waiting(22, "@guri/outline", [21]), place(21, "@guri/research", { state: "working", waits: [] })];
  const titles = (shown) => workOf(chain, agents, { ...shown, isFolded: () => false }).rows.filter(({ part, header }) => part === "waiting" && !header).map(({ title }) => title);
  expect(titles()).toEqual(["outline", "draft", "rubric"]);
  expect(titles({ only: "guri" })).toEqual(["outline", "rubric"]);
});

test("what waits for a time says it in the clock of who looks, and the next one is first", () => {
  const until = (id, day) => place(id, `@guri/${id}`, { state: "waiting", step: "Waiting until", until: new Date(2040, 0, day, 9, 5).getTime() });
  expect(workOf([until(1, 31), until(2, 30)], agents, { isFolded: () => false }).rows.slice(1).map(({ text }) => text)).toEqual([expect.stringMatching(/^Waiting until 30 Jan.* 09:05$/), expect.stringMatching(/^Waiting until 31 Jan.* 09:05$/)]);
});

test("the subchannels with a goal are at the right, also without a chat, and no other one", () => {
  const all = [
    { id: 1, name: "@guri/emilia/ideas" }, { ...place(2, "@guri/emilia/chat", { state: "needs" }), goal: "" },
    { id: 3, name: "@guri/emilia/trip", goal: "all\nis booked" }, { id: 4, name: "#sales/campaign", goal: "it is live" }, { id: 5, name: "#sales", goal: "sell" },
  ];
  const { tabs, rows } = workOf(all, agents);
  expect(rows.map(({ title, part, text, agent }) => [title, part, text, agent])).toEqual([["trip", "goals", "all is booked", "guri"], ["campaign", "goals", "it is live", undefined]]);
  expect(tabs.some(({ notifies }) => notifies)).toBe(false);
  const inTab = (only) => workOf([...all, { id: 6, name: "@ana/lunch", goal: "it is booked" }], agents, { only }).rows.map(({ title }) => title);
  expect([inTab("guri"), inTab("claude")]).toEqual([["trip", "campaign", "lunch"], ["campaign", "lunch"]]); // the ones of no agent are in every tab
});
