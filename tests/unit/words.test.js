import { expect, test } from "bun:test";
import { linksFor } from "../../src/words.js";

test("the name of a page is completed where the cursor is, but not inside a link that is finished", () => {
  const pages = [{ title: "Lisbon trip", link: "lisbon trip" }, { title: "Hotels", link: "rome/hotels" }, { title: "Mañana", link: "mañana" }];
  const fits = (text) => linksFor(pages, text.replace("|", ""), text.indexOf("|")).items.map(({ word }) => word);
  expect([fits("go [[LIS|"), fits("[[hot| and more"), fits("[[|"), fits("[[lisbon|]] x"), fits("[[none|"), fits("lis|"), fits("[[manan|")]).toEqual([["[[Lisbon trip]]"], ["[[rome/hotels]]"], ["[[Lisbon trip]]", "[[rome/hotels]]", "[[Mañana]]"], [], [], [], ["[[Mañana]]"]]);
});

test("two pages with the same last name are offered with the name that tells them apart", () => {
  const pages = [{ title: "Hotels", link: "hotels" }, { title: "Hotels", link: "rome/hotels" }];
  expect(linksFor(pages, "[[hot", 5).items.map(({ title, word }) => [title, word])).toEqual([["Hotels", "[[Hotels]]"], ["rome/hotels", "[[rome/hotels]]"]]);
});
