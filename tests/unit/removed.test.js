/** What the bots do for a person who loses their access. Their name can be of somebody else later, who did not ask for it. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { attendRoutines, close, createGuri, provider, settle, until } from "../setup.js";

let guri;
afterEach(() => {
  setSystemTime();
  close(guri);
});
const texts = (path) => guri.find("c.path = ?", path).map(({ content }) => content.text);
const write = (text, channel, author) => guri.send(text, { channel, author });
const join = (name) => guri.sessions.setPassword(name, { password: "another one", code: guri.sessions.invite(name).code }, {});

test("their turns that run or wait stop, and the ones of others go on", async () => {
  guri = createGuri();
  guri.create("trip", "emilia");
  guri.join("trip", "ana");
  provider.at = { trip: [new Promise(() => {}), "for emilia"] };
  write("@guri first", "trip", "ana");
  await until(() => guri.turns.size === 1);
  write("@guri of emilia", "trip", "emilia");
  write("@guri second", "trip", "ana");
  await Bun.sleep(5); // its time has to be before
  guri.sessions.remove("ana", "emilia");
  await join("ana");
  await settle(guri);
  expect(texts("trip").filter(Boolean)).toEqual(["@guri first", "@guri of emilia", "@guri second", "emilia stopped guri.", "for emilia", "emilia stopped guri."]);

  provider.at = { trip: ["for the new one"] };
  write("@guri hello", "trip", "ana");
  await settle(guri);
  expect(texts("trip").at(-1)).toBe("for the new one");
});

test("their routines do not run, and somebody new with their name does not see them", async () => {
  guri = createGuri();
  setSystemTime(new Date("2030-01-01T08:00Z"));
  const routine = (text, person) => guri.call("POST /routines", { first: "09:00", every: "1d", text }, { person });
  const mine = async (person) => (await guri.call("GET /routines", {}, { person })).rows.filter(({ status }) => status === "Active").map(({ title }) => title);
  await routine("read the mail of ana", "ana");
  await routine("water the plants", "emilia");
  setSystemTime(new Date("2030-01-01T08:10Z"));
  guri.sessions.remove("ana", "emilia");
  for (const [day, joins] of [["01", false], ["02", true]]) {
    if (joins) await join("ana");
    setSystemTime(new Date(`2030-01-${day}T09:01Z`));
    await attendRoutines(guri);
    await settle(guri);
  }
  expect(guri.find("json_type(m.content, '$.asked') = 'integer'").map(({ author }) => author)).toEqual(["emilia", "emilia"]);
  expect([await mine("ana"), await mine("emilia")]).toEqual([[], ["water the plants"]]);
  await routine("hers", "ana");
  expect(await mine("ana")).toEqual(["hers"]);
});
