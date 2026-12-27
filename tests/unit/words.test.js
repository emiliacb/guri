import { expect, test } from "bun:test";
import { linksFor } from "../../src/words.js";

test("the page of a link is completed where the cursor is, but not inside a link that is finished", () => {
  const options = [{ title: "Lisbon trip", text: "Wiki", insert: "Lisbon trip" }, { title: "Hotels", text: "Wiki / Rome", insert: "rome/hotels" }];
  const asked = [];
  const fits = (text) => linksFor((words) => { asked.push(words); return options; }, text.replace("|", ""), text.indexOf("|")).items.map(({ word }) => word);
  expect([fits("go [[LIS|"), fits("[[hot| and more"), fits("[[lisbon|]] x"), fits("lis|")]).toEqual([["[[Lisbon trip]]", "[[rome/hotels]]"], ["[[Lisbon trip]]", "[[rome/hotels]]"], [], []]);
  expect(asked).toEqual(["LIS", "hot"]);
  expect(linksFor(() => options, "[[hot", 5).items[1]).toMatchObject({ title: "Hotels", help: "Wiki / Rome" });
});
