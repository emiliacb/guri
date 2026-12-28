/** In the window: the column with the places around what is open and the one with the titles of a page, beside the text with room, and over it without. */
import { expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

setDefaultTimeout(30_000);
test.skipIf(!findProgram())("the columns of the window have their buttons, an edge that the mouse takes, and popups without room", async () => {
  const guri = createGateway();
  for (const [name, text] of [["lisbon trip", "We leave on Friday.\n\n# Flights\n\nEarly.\n\n# Hotels\n\nNear the river."], ["recipes", "Bread."]]) await guri.call("POST /wiki/pages", { name, text }, { person: "emilia" });
  const window = createDesktop(guri, undefined, ["1728", "800"]);
  const node = (key) => window.nodes().find((one) => one.key === key);
  const wants = (key, is = true) => until(() => Boolean(node(key)) === is, `${key} ${is ? "is" : "is not"} there`);
  await window.open();
  await window.login();
  await window.press("Wiki");
  await window.press("Lisbon trip");
  await wants("titles");
  expect(node("column").w).toBe(248);
  await window.press("titles name");
  await wants("titles", false);
  expect(window.saved.titlesClosed).toBe(true);
  await window.press("on this page");
  await wants("titles");
  await window.press("listing");
  await wants("column", false);
  await window.press("Wiki"); // where no page is open the button is there too
  await wants("titles", false);
  await window.press("listing");
  await wants("column");
  await window.press("Lisbon trip");
  await wants("titles");
  await Bun.sleep(600); // or it would be the second click of the last one
  await window.ask({ do: "move", x: 496, y: 400 });
  await window.ask({ do: "down", x: 496, y: 400 });
  await window.ask({ do: "move", x: 548, y: 400 });
  await window.ask({});
  await window.ask({ do: "up", x: 548, y: 400 });
  await until(() => node("column").w === 300, () => `${node("column").w} wide`);
  expect(window.saved.widths.column).toBe(300);
  await window.ask({ do: "size", x: 1200, y: 800 });
  await wants("column", false);
  await window.press("listing");
  await wants("listing menu");
  await window.key("escape");
  await wants("listing menu", false);
  await window.press("listing");
  await window.press("Recipes");
  await window.sees("Bread.");
  await wants("listing menu", false);
  await window.press("listing");
  await wants("listing menu");
  await window.ask({ do: "size", x: 1728, y: 800 });
  await wants("column");
  expect(node("column").w).toBe(300);
  window.stop();
  window.close();
  guri.close();
});
