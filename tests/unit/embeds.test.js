import { expect, test } from "bun:test";
import { embedsOf, embedsVersion } from "../../src/embeds.js";
import { linkOf, sectionOf } from "../../src/links.js";

/** The words of a text with what it shows in its place, as { title: text }. */
function shown(embeds, text) {
  return text.replace(/!\[\[([^\]]+)\]\]/g, (_, inside) => {
    const link = embeds.own(linkOf(inside));
    const found = embeds.find(link);
    return found.isLink ? `<${link.to}>` : found.isMissing ? "?" : found.text === undefined ? "…" : `{${found.title}: ${shown(found.inside, found.text)}}`;
  });
}

function wiki(texts, open = 1) {
  const app = { state: { channel: open }, asked: [], fails: undefined, changes: 0, onChange() { app.changes++; }, texts };
  const list = () => Object.keys(texts).map((title, i) => ({ title, channel: i + 1, link: title.toLowerCase(), version: texts[title], also: title === "A" ? ["old"] : [], where: "" }));
  app.change = () => { app.pages = [...list(), { title: "Secret", channel: 99, link: "secret", also: [], where: "" }]; };
  app.change();
  Object.assign(app, { views: () => [{ kind: "pages", path: "GET /wiki", paths: { list: "GET /wiki/pages" } }], view: () => ({ pages: app.pages }), async call(_, { of }) {
    app.asked.push(of);
    if (of === 99 || app.fails) throw Object.assign(new Error("it could not be read"), app.fails ?? { status: 404 });
    return { text: Object.values(texts)[of - 1], images: {} };
  } });
  return app;
}

/** Each round can ask for the ones that the last one showed. */
async function reads(app, text, where) {
  for (let i = 0; i < 6; i++) {
    shown(embedsOf(app, where), text);
    await Bun.sleep(0);
  }
  return shown(embedsOf(app, where), text);
}

test("a part of a page goes from its heading to the next one that is as high", () => {
  const text = "intro\n# One\na\n## In\n\n```\n# no\n```\n# Two\r\nb\n# one\nc\n";
  expect([sectionOf(text, "one"), sectionOf(text, "in"), sectionOf(text, "two")]).toEqual([{ at: "heading 0", text: "# One\na\n## In\n\n```\n# no\n```" }, { at: "heading 1", text: "## In\n\n```\n# no\n```" }, { at: "heading 2", text: "# Two\r\nb" }]);
  expect(sectionOf(text, "no")).toBeUndefined();
  expect(sectionOf("# Only", "only")).toEqual({ at: "heading 0", text: "# Only" });
});

test("a page is shown whole or in part, and one that is not there, or that who reads cannot see, was not found", async () => {
  const app = wiki({ A: "a ![[B]] ![[B#In]] ![[none]] ![[B#none]] ![[Secret]]", B: "b\n# In\nin", C: "- one\n- two ^t2\n  - three ^t3\n\n> said\n\n^q" });
  expect(shown(embedsOf(app), "![[B]]")).toBe("…");
  expect(await reads(app, "![[A]]")).toBe("{A: a {B: b\n# In\nin} {: # In\nin} ? ? ?}");
  expect(app.asked.toSorted()).toEqual([1, 2, 99]); // each one once
  expect(await reads(app, "![[C#^t2]] ![[C#^q]] ![[C#^no]] ![[C]]")).toBe("{: - two\n  - three} {: > said} ? {C: - one\n- two\n  - three\n\n> said\n\n}");
});

test("one that is inside of itself is a link, by any of its names and through others", async () => {
  const app = wiki({ A: "a ![[old]] ![[B]] ![[#Two]]\n# Two\n![[#Two]]", B: "b ![[a]] ![[#x]]\n# x\nx" });
  expect(await reads(app, app.texts.A, { inPage: true })).toBe("a <old> {B: b <a> {: # x\nx}\n# x\nx} {: # Two\n<a#Two>}\n# Two\n{: # Two\n<a#Two>}");
  expect(await reads(app, "![[A#Two]]")).toBe("{: # Two\n<a#Two>}");
});

test("many that show each other have an end", async () => {
  const names = Array.from({ length: 9 }, (_, i) => `P${i}`);
  const app = wiki(Object.fromEntries(names.map((name) => [name, names.map((one) => `![[${one}]]`).join(" ")])));
  expect((await reads(app, "![[P0]]")).match(/\{/g).length).toBe(100);
});

test("only a page that changed is asked for again, and one that is gone is not there", async () => {
  const app = wiki({ A: "a", B: "b" });
  expect(await reads(app, "![[A]] ![[B]]")).toBe("{A: a} {B: b}");
  app.change();
  expect([embedsVersion(app), await reads(app, "![[A]] ![[B]]"), app.asked]).toEqual([2, "{A: a} {B: b}", [1, 2]]);
  app.texts.B = "c";
  app.change();
  expect([embedsVersion(app), shown(embedsOf(app), "![[B]]")]).toEqual([2, "{B: b}"]); // until the other one arrives
  await Bun.sleep(0);
  expect([app.changes, embedsVersion(app), shown(embedsOf(app), "![[B]]"), app.asked]).toEqual([3, 3, "{B: c}", [1, 2, 2]]); // only asking for the version is enough
  app.pages = app.pages.filter(({ title }) => title !== "B");
  expect([embedsVersion(app), shown(embedsOf(app), "![[B]]")]).toEqual([4, "?"]);
  app.views = () => [];
  expect(shown(embedsOf(app), "![[B]]")).toBe("<B>");
});

test("one that could not arrive is asked for again, and does not say that it was not found", async () => {
  const app = wiki({ A: "a" });
  for (const fails of [{}, { status: 500 }]) { // without a status the network was cut
    app.fails = fails;
    shown(embedsOf(app), "![[A]]");
    await Bun.sleep(0);
    expect([shown(embedsOf(app), "![[A]]"), app.changes]).toEqual(["…", 0]);
    await Bun.sleep(0);
  }
  app.fails = undefined;
  embedsVersion(app);
  await Bun.sleep(0);
  expect(shown(embedsOf(app), "![[A]]")).toBe("{A: a}");
});
