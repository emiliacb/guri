/** What can be done with a channel, as every screen shows it. */
import { expect, test } from "bun:test";
import { optionsHere } from "../../src/options.js";

const views = [{ kind: "pages", channel: "wiki" }];
const groups = [[{ is: "open" }], [{ is: "create" }, { is: "rename" }, { is: "changes" }]];
const here = (name) => optionsHere(groups, { name, views, rename() {} }).map((group) => group.map(({ is }) => is));

test("the channel on the screen gets another name there, but not the one that a view keeps", () => {
  expect(here("#sales")).toEqual([["create", "rename", "changes"]]);
  expect(here("@guri/prices")).toEqual([["create", "rename", "changes"]]);
  expect(here("@guri")).toEqual([["create", "changes"]]);
  expect(here("#wiki")).toEqual([["rename", "changes"]]); // the first page, whose title is another one
  expect(optionsHere(groups, { name: "#later", views: [{ kind: "list", channel: "later" }], rename() {} }).flat().map(({ is }) => is)).not.toContain("rename");
  expect(here("#wiki/food")).toEqual([["rename", "changes"]]);
});
