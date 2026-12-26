import { expect, test } from "bun:test";
import { linksFor } from "../../src/words.js";

test("the name of a page is completed where the cursor is, but not inside a link that is finished", () => {
  const pages = [{ title: "Lisbon trip", link: "lisbon trip" }, { title: "Hotels", link: "rome/hotels" }];
  const fits = (text) => linksFor(pages, text.replace("|", ""), text.indexOf("|")).items.map(({ word }) => word);
  expect([fits("go [[LIS|"), fits("[[hot| and more"), fits("[[|"), fits("[[lisbon|]] x"), fits("[[none|"), fits("lis|")]).toEqual([["[[Lisbon trip]]"], ["[[rome/hotels]]"], ["[[Lisbon trip]]", "[[rome/hotels]]"], [], [], []]);
});
