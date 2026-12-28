import { test, expect } from "bun:test";
import { createGateway } from "../setup.js";

test("the first page gets another title and keeps its address, and an archived page is not saved", async () => {
  const guri = createGateway();
  const who = { person: "emilia" };
  await guri.call("POST /wiki/pages", { name: "handbook", text: "see [[team notes]]" }, who);
  const read = () => guri.call("GET /wiki", {}, who);
  const id = guri.channelId("wiki");
  await guri.call("PATCH /channels/:channel", { channel: id, name: "team notes" }, who);
  let view = await read();
  expect([view.page.title, view.pages[0].title, view.pages[0].also, view.page.body.text]).toEqual(["Team notes", "Team notes", ["team notes"], ""]);
  await guri.call("PATCH /wiki/pages", { channel: id, text: "hello", from: view.page.body.from }, who);
  view = await read();
  expect([view.page.title, view.page.body.text]).toEqual(["Team notes", "hello"]);
  await guri.call("PATCH /channels/:channel", { channel: id, name: "home base" }, who);
  expect([(await read()).page.title, guri.channelPath(id), guri.logOf("messages", view.page.body.id).flatMap(({ was }) => "title" in was ? was.title : [])]).toEqual(["Home base", "wiki", ["team notes"]]);
  expect((await guri.call("GET /wiki/search", { q: "home base" }, who))[0]).toMatchObject({ path: "wiki", title: "Home base" });
  await expect((async () => guri.call("PATCH /channels/:channel", { channel: id, name: "handbook" }, who))()).rejects.toThrow("already a page called handbook");
  await guri.call("POST /wiki/pages", { name: "Home base" }, who);
  expect(guri.exists("wiki/home base")).toBe(false);
  const other = guri.channelId("wiki/handbook");
  await expect((async () => guri.call("POST /wiki/pages", { name: "home base", inside: other }, who))()).rejects.toThrow("already a page called home base");
  await expect((async () => guri.call("PATCH /channels/:channel", { channel: other, name: "home base" }, who))()).rejects.toThrow("already a page called home base");
  const { page } = await guri.call("GET /wiki", { channel: other }, who);
  await guri.call("PATCH /channels/:channel", { channel: other, status: "archived" }, who);
  await expect((async () => guri.call("PATCH /wiki/pages", { channel: other, text: "more", from: page.body.from }, who))()).rejects.toThrow("is archived");
  await guri.close();
});

test("a page can be emptied, keeps its changes, and then says nothing about who verified it", async () => {
  const guri = createGateway();
  const who = { person: "emilia" };
  await guri.call("POST /wiki/pages", { name: "handbook", text: "x" }, who);
  const id = guri.channelId("wiki/handbook");
  const read = async () => (await guri.call("GET /wiki", { channel: id }, who)).page;
  const save = async (text) => guri.call("PATCH /wiki/pages", { channel: id, text, from: (await read()).body.from }, who);
  await save("");
  expect([(await read()).body.text, (await read()).verified]).toEqual(["", undefined]);
  await save("  ");
  expect((await read()).body.text).toBe("");
  await save("back");
  expect((await read()).body).toMatchObject({ text: "back", edited: true });
  await expect((async () => guri.call("PATCH /wiki/pages", { channel: id }, who))()).rejects.toThrow("text");
  await guri.call("PATCH /channels/:channel", { channel: guri.channelId("wiki"), name: "start" }, who);
  expect((await guri.call("GET /wiki", {}, who)).page.verified).toBeUndefined();
  await guri.close();
});
