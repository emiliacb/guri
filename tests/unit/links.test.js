import { expect, test } from "bun:test";
import { completeLink, createLinkWords, headingAt, headingsOf, linksIn, splitEmbeds, splitLinks, withoutLinks } from "../../src/links.js";

test("a link says its page, its heading and the words that are seen, and one in a code is not a link", () => {
  expect(linksIn("[[Rome]] [[ rome/Hotels # Near the river |the hotels ]] [[#Food]] `[[no]]`\n```\n[[no]]\n```\n[[ ]")).toEqual([
    { to: "Rome", name: "Rome", heading: "", words: "Rome" },
    { to: "rome/Hotels # Near the river", name: "rome/Hotels", heading: "Near the river", words: "the hotels" },
    { to: "#Food", name: "", heading: "Food", words: "#Food" },
  ]);
  expect(splitLinks("a [[B|c]] d").map((part) => part.words ?? part)).toEqual(["a ", "c", " d"]);
  expect(withoutLinks("to [[Rome#Food|eat]] and [[Rome]]")).toBe("to eat and Rome");
  expect([withoutLinks("a ![[Rome|b]]"), splitLinks("a ![[B]]!").map((part) => part.words ?? part), splitEmbeds("[[a]] ![[B]]").map((part) => part.words ?? part)]).toEqual(["a b", ["a ", "B", "!"], ["[[a]] ", "B"]]);
});

test("a heading is found without its capitals, accents or signs, the first one of two that are the same, and never in a code", () => {
  const text = "# Plan\n```\n# Not one\n```\n## **Mañana** [[Rome|there]]\n## A | B #1\n# plan";
  expect(headingsOf(text).map(({ title }) => title)).toEqual(["Plan", "Mañana there", "A | B #1", "plan"]);
  expect(["PLAN", "manana there", "A B 1", "Not one", ""].map((heading) => headingAt(text, heading))).toEqual([0, 1, 2, -1, -1]);
});

test("a link is completed with the pages, the headings of one after its #, and nothing to choose after the |", async () => {
  const pages = [
    { name: "Wiki", title: "Wiki", channel: 1, link: "wiki", also: [], where: "" },
    { name: "Hotels", title: "Hotels", channel: 2, link: "hotels", also: ["inns"], where: "Wiki" },
    { name: "Hotels", title: "Hotels", channel: 3, link: "rome/hotels", also: [], where: "Wiki / Rome" },
    { name: "Mañana", title: "Mañana", channel: 4, link: "mañana", also: [], where: "Wiki" },
  ];
  const texts = { 1: "# Home", 2: "# Near\n# A | B\n# Far", 3: "", 4: "" };
  const app = { state: { channel: 1 }, views: () => [{ kind: "pages", path: "GET /wiki", paths: { list: "GET /wiki/pages" } }], view: () => ({ loaded: true, pages }), call: async (_, { of }) => ({ text: texts[of] }) };
  const inserts = async (words) => (await completeLink(app, words)).options.map(({ insert }) => insert);
  expect((await completeLink(app, "hot")).options).toEqual([{ title: "Hotels", text: "Wiki", insert: "Hotels" }, { title: "Hotels", text: "Wiki / Rome", insert: "rome/hotels" }]);
  expect(await inserts("")).toEqual(["Wiki", "Hotels", "rome/hotels", "Mañana"]);
  expect(await inserts("manan")).toEqual(["Mañana"]);
  expect(await inserts("inns#")).toEqual(["inns#Near", "inns#A B", "inns#Far"]);
  expect(await inserts("Hotels#fa")).toEqual(["Hotels#Far"]);
  expect(await inserts("#")).toEqual(["#Home"]);
  const [quiet, noisy] = (await completeLink({ ...app, call: async () => ({ text: "A quiet one ^q1\n\nA [[noisy]] one" }) }, "Rome/hotels#^one")).options;
  expect([quiet, noisy.title, noisy.insert]).toEqual([{ title: "A quiet one", text: "Hotels", insert: "Rome/hotels#^q1" }, "A noisy one", expect.stringMatching(/^Rome\/hotels#\^[a-z\d]{6}$/)]);
  expect(JSON.parse(decodeURIComponent(noisy.post.split("=")[1]))).toEqual({ channel: 3, source: "A [[noisy]] one", nth: 0, id: noisy.insert.split("^")[1] });
  const long = { ...app, call: async () => ({ text: `${"a".repeat(99)}🙂 and more` }) };
  expect((await completeLink(long, "Rome/hotels#^")).options[0].title).toBe(`${"a".repeat(99)}🙂…`); // half of a letter would break the list of the window
  expect(await completeLink(app, "Hotels#Far|the f")).toEqual({ title: "Text shown", text: "Hotels" });
  expect([await inserts("Mañana#"), await inserts("none#"), await inserts("none|x")]).toEqual([[], [], []]);
  expect(await completeLink({ ...app, views: () => [] }, "hot")).toEqual({ options: [] });
});

test("the options of a link that ended, or of another page, are not the ones of the next", async () => {
  let pages = [{ title: "One", channel: 1, link: "one", also: [], where: "" }, { title: "Two", channel: 2, link: "two", also: [], where: "" }];
  const app = { state: { channel: 1 }, views: () => [{ kind: "pages", path: "GET /wiki", paths: { list: "GET /wiki/pages" } }], view: () => ({ pages }), call: async (_, { of }) => ({ text: `# of ${of}` }) };
  const optionsFor = createLinkWords(app, () => {});
  const titles = async (words) => {
    const before = optionsFor(words).map(({ title }) => title);
    await Bun.sleep(0);
    return [before, optionsFor(words).map(({ title }) => title)];
  };
  expect(await titles("#")).toEqual([[], ["of 1"]]);
  app.state.channel = 2;
  expect(await titles("#")).toEqual([[], ["of 2"]]);
  expect(await titles("o")).toEqual([["of 2"], ["One", "Two"]]);
  optionsFor(undefined);
  pages = pages.slice(1);
  expect(await titles("o")).toEqual([[], ["Two"]]);
});
