/** The tasks that an agent offers, also to ask somebody who is not in its conversation. */
import { afterEach, expect, test } from "bun:test";
import { offerOf as lineOf } from "../../src/thread.js";
import { signed } from "../../src/who.js";
import { client, close, createGateway, provider, settle } from "../setup.js";

let guri;
afterEach(() => {
  guri.close();
  close(guri);
});

/** With emilia, ana and leo in their screens. */
async function enter() {
  guri = createGateway();
  guri.saveAgent({ name: "leo", model: null, password: guri.agent("ana").password });
  return { emilia: await client(guri).login("emilia"), ana: await client(guri).login("ana") };
}
const write = async (who, channel, text) => {
  const { id } = await who.ask("POST /messages", { channel, text });
  await settle(guri);
  return id;
};
const offerOf = (id) => guri.find("m.id = ?", id)[0].content.offer;
/** What a screen sends to accept the offer that it shows. */
const showing = (id) => ({ accept: true, to: offerOf(id)?.to, goal: offerOf(id)?.goal });

/** What an agent gets for each offer that it makes in one turn of the conversation of emilia with it. */
async function offers(emilia, ...inputs) {
  provider.at["guri/emilia"] = [inputs.map((input) => ["call", { path: "message/offer", input: JSON.stringify({ to: "ana", goal: "the contract is sent", ...input }) }]), "ok"];
  return write(emilia, "@guri", "ask them");
}

test("an agent offers to ask somebody outside of its conversation, and only learns if it was accepted", async () => {
  const { emilia, ana } = await enter();
  const before = Date.now();
  const id = await offers(emilia, { to: "@Ana", until: "2030-01-31T18:00" });
  expect(offerOf(id)).toEqual({ to: "ana", goal: "the contract is sent", until: Date.UTC(2030, 0, 31, 18), offered: "guri", at: expect.any(Number) });
  expect(offerOf(id).at).toBeGreaterThanOrEqual(before);
  const turns = provider.requests.length;
  await settle(guri);
  expect(provider.requests.length).toBe(turns);
  expect(guri.channels().filter((path) => path.startsWith("ana/"))).toEqual([]);
  await expect(ana.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 403 });

  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "emilia", on: "ana", offered: undefined });
  await settle(guri);
  expect(provider.requests.length).toBe(turns); // not even accepting it
  await write(ana, join, "the price is SECRET");
  provider.requests = [];
  provider.at["guri/emilia"] = [[["read", {}]], "ok"];
  await write(emilia, "@guri", "what did they say?");
  expect(JSON.stringify(provider.requests)).toContain("guri offered ana a task here: accepted");
  expect(JSON.stringify(provider.requests)).not.toContain("SECRET");
});

test("an agent offers outside only in a private conversation, and only to a person", async () => {
  const { emilia } = await enter();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveAgent({ name: "mia", model: null, password: guri.agent("ana").password });
  guri.sessions.remove("mia", "emilia");
  const other = await offers(emilia, ...["helper", "nobody", "mia"].map((to) => ({ to })));
  const said = JSON.stringify(provider.requests);
  for (const name of ["helper", "nobody", "mia"]) expect(said).toContain(`${name} is not in this conversation`);
  provider.at.terminal = [[["call", { path: "message/offer", input: JSON.stringify({ to: "leo", goal: "g" }) }]], "ok"];
  const common = await write(emilia, "terminal", "@guri ask leo");
  expect([offerOf(other), offerOf(common)]).toEqual([undefined, undefined]);
});

test("an agent offers to ask who has not come in yet", async () => {
  const { emilia } = await enter();
  guri.saveAgent({ name: "paul", model: null, password: null });
  const id = await offers(emilia, { to: "paul" });
  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "paul", by: "emilia", on: "paul" });
});

test("an agent goes on offering while the ones before wait for an answer", async () => {
  const { emilia } = await enter();
  for (let i = 0; i < 5; i++) expect(offerOf(await offers(emilia, {}))).toBeDefined();
});

test("nobody accepts the offer of an agent to ask who lost their access since", async () => {
  const { emilia } = await enter();
  const id = await offers(emilia, {});
  guri.sessions.remove("ana", "emilia");
  await expect(emilia.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 409 });
  expect(offerOf(id).answer).toBeUndefined();
});

test("the line of an offer says who suggests it and who is asked, until it is answered", () => {
  const line = (offer) => lineOf(signed({ agents: () => [] }, { author: "emilia", content: { offer: { goal: "it is sent", ...offer } } })).text;
  expect(line({ to: "ana", offered: "guri" })).toBe("guri suggests asking ana: it is sent");
  expect(["guri", "emilia"].map((to) => line({ to, offered: "guri" }))).toEqual(["guri suggests this for guri: it is sent", "guri suggests this for emilia: it is sent"]);
  expect(line({ to: "ana", plugin: "ears" })).toBe("ana: it is sent");
  expect(line({ to: "ana", offered: "guri", answer: { by: "emilia", accepted: true, channel: 1 } })).toBe("ana: it is sent");
});

test("a message that an agent changed gets no other offer, and what is accepted is what was seen", async () => {
  const { emilia } = await enter();
  const id = await offers(emilia, {});
  const before = showing(id);
  for (const other of [{ to: "leo" }, { goal: "the money is sent" }, { to: undefined, goal: undefined }]) await expect(emilia.ask(`PUT /messages/${id}/offer`, { ...before, ...other })).rejects.toMatchObject({ status: 409 });

  const change = ["call", { path: "PATCH /messages/:id", input: JSON.stringify({ id, text: "ask leo", from: 1 }) }];
  provider.at["guri/emilia"] = [[change], [["call", { path: "message/offer", input: JSON.stringify({ message: id, to: "leo", goal: "the money is sent" }) }]], "ok"];
  await write(emilia, "@guri", "go on");
  expect(guri.find("m.id = ?", id)[0].content.text).toBe("ask leo");
  expect(offerOf(id)).toBeUndefined();
  expect(JSON.stringify(provider.requests)).toContain("it gets no offer");
  await expect(emilia.ask(`PUT /messages/${id}/offer`, before)).rejects.toMatchObject({ status: 404 });
});

test("an agent does not offer to ask a guest", async () => {
  const { emilia } = await enter();
  const id = await offers(emilia, {});
  guri.people.give("ana", "guest", "emilia");
  await expect(emilia.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 409 });
  expect(offerOf(await offers(emilia, {}))).toBeUndefined();
});
