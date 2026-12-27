import { expect, test } from "bun:test";
import { close, createGuri } from "../setup.js";

test("a chat between two people needs a goal too, and a thread there has its first answer", () => {
  const guri = createGuri();
  const goalOf = (id) => guri.channelRows().find((row) => row.id === id).goal;
  expect(() => guri.create("@ana/trip", "emilia")).toThrow("needs a goal");
  expect(guri.exists("ana/emilia/trip")).toBe(false);
  const trip = guri.create("@ana/trip", "emilia", "emilia", " the hotel is booked ");
  expect([guri.channelPath(trip), goalOf(trip), guri.tasks.has(trip)]).toEqual(["ana/emilia/trip", "the hotel is booked", false]);
  expect(() => guri.editChannel(trip, { goal: "" }, "emilia")).toThrow("needs a goal");
  guri.editChannel(trip, { goal: "the train is booked" }, "emilia");
  expect(goalOf(trip)).toBe("the train is booked");

  const thread = (channel) => guri.quotes.thread("the one of the north", { channel: guri.channelId(channel), author: "emilia", quote: guri.send("which beach?", { channel, author: "ana" }).id });
  expect(goalOf(thread("ana/emilia"))).toBe("the one of the north");
  expect(goalOf(thread("terminal"))).toBeUndefined();
  close(guri);
});
