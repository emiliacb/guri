/** What the addresses of a page show in the window, with its program where it has the editor: without it a page has only links. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop, hasEditor } from "../desktop.js";
import { addPreviews, asked, at } from "../previews.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const isMac = process.platform === "darwin";
const desktop = createDesktop(guri, undefined, hasEditor ? ["1000", "900"] : undefined);
const { nodes, press, sees, shown } = desktop;
const mode = async (name) => {
  await press("channel options");
  await press(name);
};

beforeAll(async () => {
  addPreviews(guri);
  await guri.call("POST /wiki/pages", { name: "tomatoes", text: `${at("/card/wide.png")}\n\nBefore ![the pot](${at("/card/16-9.png")}) after\n\n![a photo](${at("/file/9-16.png")})\n\n![letters](${at("/file/letters.svg")})\n\n![the words](${at("/nowhere")})` }, { person: "emilia" });
  await desktop.open();
  await desktop.login();
  await press("Wiki");
  await press("Tomatoes");
  await sees("Before");
}, 60_000);
afterAll(() => desktop.stop());

test("a page that is read has its cards and its pictures, and what does not answer is a link", async () => {
  const pictures = [at("/file/9-16.png"), ...(isMac ? [at("/file/letters.svg")] : [])].map((address) => `preview ${address}`); // only a Mac has what makes one of an SVG
  await until(() => nodes().filter(({ t, name }) => t === "image" && name?.startsWith("preview ")).map(({ name }) => name).join() === pictures.join(), () => JSON.stringify(nodes().filter(({ t }) => t === "image").map(({ name }) => name)));
  if (!isMac) await sees("letters");
  await until(() => shown().includes("the words"), "the link");
  expect(nodes().filter(({ t }) => t === "card").map(({ words, target }) => [words, target])).toEqual([["the pot", at("/card/16-9.png")]]);
  const { runs } = nodes().find(({ runs }) => runs?.some(({ s }) => s === "the words"));
  expect(runs).toMatchObject([{ do: ["open", at("/nowhere")] }]);
  expect(nodes().find(({ runs }) => runs?.some(({ s }) => s === at("/card/wide.png"))).runs[0].do).toBeUndefined();
  expect(asked.some(({ path }) => path === "/card/wide.png")).toBe(false);
});

test.skipIf(!hasEditor)("the field asks for the same ones, and gets what is known already", async () => {
  await mode("Live preview");
  await until(() => desktop.state.window && desktop.sent.filter(({ answer }) => answer).length >= 3, "its answers");
  const answers = desktop.sent.filter(({ answer }) => answer).map(({ answer }) => answer.card);
  expect(answers).toContainEqual(expect.objectContaining({ title: "Tomatoes", text: "in a pot", picture: `preview ${at("/card/16-9.png")}` }));
  expect(answers).toContain(null);
  expect(asked.filter(({ path }) => path === "/card/16-9.png")).toHaveLength(1);
});

test.skipIf(!hasEditor)("a table that is all selected is deleted", async () => {
  await guri.call("POST /wiki/pages", { name: "seeds", text: "| Seed | Bed |\n| --- | --- |\n| Beans | North |" }, { person: "emilia" });
  await press("Wiki"); // the list of the pages is not beside one in a window as narrow as this
  await press("Seeds");
  await sees("Beans");
  await mode("Live preview");
  await until(() => nodes().some(({ t }) => t === "note"), "the field of the page");
  await desktop.ask({ do: "click", key: "note" });
  await desktop.key("main+a");
  await desktop.key("backspace");
  await until(() => Object.values(desktop.app.state.half ?? {})[0]?.written === "", () => `nothing is left: ${JSON.stringify(desktop.app.state.half)}`);
});
