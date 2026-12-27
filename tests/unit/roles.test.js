import { afterAll, expect, test } from "bun:test";
import { request } from "../../src/agent-api.js";
import { ROLES, allows } from "../../src/roles.js";
import { seenBy } from "../../src/rows.js";
import { search } from "../../src/search.js";
import { addPlugin, client, createData, createGateway, provider, say, settle, until } from "../setup.js";

const PEOPLE = { guest: "gus", member: "ana", admin: "bea", owner: "emilia" };

/** A gateway with somebody of each role, all of them in the terminal. */
async function open(dir = createData()) {
  const guri = createGateway(dir);
  for (const name of ["bea", "gus"]) {
    guri.saveAgent({ name, model: null, password: guri.agent("ana").password });
    guri.join("terminal", name);
  }
  guri.people.give("bea", "admin", "emilia");
  guri.people.give("gus", "guest", "emilia");
  return guri;
}
const open_ = [];
async function gateway(dir) {
  const guri = await open(dir);
  open_.push(guri);
  return guri;
}
afterAll(() => open_.forEach((guri) => guri.close()));
const asked = (author, channel = 1) => ({ channel, rows: [{ asks: true, person: true, author, starter: author, content: { text: "x" } }] });

test("every path says who can use it with the words that there are, also the ones of a plugin that is off", async () => {
  const guri = await gateway();
  for (const { path, by } of [...guri.paths.values(), ...guri.plugins.paths()]) {
    if (by === undefined) continue;
    const words = by.split(" ");
    expect(words.filter((word) => !["anyone", ...ROLES, "bot", "plugin"].includes(word)), path).toEqual([]);
    expect(words.filter((word) => ["anyone", ...ROLES].includes(word)).length, path).toBeLessThan(2);
  }
  for (const by of [undefined, "", "person", "member person", "Owner", "toString"]) for (const tool of [true, false]) expect(allows("owner", by, tool), String(by)).toBe(false);
});

test("each path is closed to who is below its role, from a screen, a /command, a tool, call and the API of a machine", async () => {
  const guri = await gateway();
  const names = { anyone: undefined, ...PEOPLE };
  const levels = Object.keys(names);
  const screens = {};
  for (const [role, name] of Object.entries(names)) screens[role] = name ? await client(guri).login(name) : client(guri);
  const call = guri.paths.get("path/call").run;
  for (const one of guri.paths.values()) if (one.path !== "path/call") Object.assign(one, { params: [], tool: undefined, run: () => "it ran" });

  const wrong = [];
  let tried = 0;
  for (const { path, by = "", slash, as } of guri.paths.values()) {
    const words = by.split(" ");
    const least = levels.findIndex((role) => words.includes(role));
    for (const [level, role] of levels.entries()) {
      const isBot = words.includes("bot") && level >= (least < 0 ? levels.indexOf("member") : least);
      const check = (door, got, wanted) => { tried++; if (got !== wanted) wrong.push(`${door} ${path} ${role}`); };
      if (path.includes(" ")) {
        const response = await screens[role].raw(path.replace(/:\w+/g, "x"));
        check("screen", response.ok && (await response.json()).text === "it ran", least >= 0 && level >= least);
      }
      if (role === "anyone" || path === "path/call") continue;
      if (slash) check("command", (await guri.run("person", slash, [], asked(names[role]), "guri")).text === "it ran", least >= 0 && level >= least);
      if (as) check("tool", (await guri.run("bot", as, {}, asked(names[role]), "guri")).text === "it ran", isBot);
      const who = { tool: true, bot: "guri", person: "helper", starter: names[role] }; // another bot gave it the work
      let ran;
      try { ran = call({ path }, who) === "it ran"; } catch { ran = false; }
      check("call", ran, isBot);
      const [method, at] = path.includes(" ") ? path.replace(/:\w+/g, "x").split(" ") : ["POST", `/${path}`];
      const { status } = await request(guri, { method, path: at, body: "{}" }, who);
      check("API", status === 200, isBot && path !== "bash/run");
    }
  }
  expect(wrong).toEqual([]);
  expect(tried).toBeGreaterThan(1_000);
});

test("a plugin reaches for somebody only what their role lets them", async () => {
  const dir = createData();
  addPlugin(dir, "probe", `export const change = (input, { call }) => call("PATCH /config", { effort: "high" });
    export const role = (input, { call }) => call("PUT /agents/:name/role", { name: "gus", role: "member" });`, {
    "POST /probe/change": { function: "change", by: "guest bot", help: "changes" }, "POST /probe/role": { function: "role", by: "guest", help: "raises" },
    about: { title: "Probe", help: "tries", uses: ["PATCH /config", "PUT /agents/:name/role"] },
  });
  const guri = await gateway(dir);
  const status = async (role, path) => (await client(guri).login(PEOPLE[role])).status(path, {});
  expect([await status("guest", "POST /probe/change"), await status("member", "POST /probe/change"), await status("admin", "POST /probe/change")]).toEqual([403, 403, 200]);
  expect(await status("owner", "POST /probe/role")).toBe(403);
});

test("a picture of an agent is changed by an admin, who created it, or itself, and never for a guest", async () => {
  const guri = await gateway();
  guri.saveAgent({ name: "hers", model: "sonnet", password: null, creator: "ana" });
  const picture = (name, who) => guri.call("PATCH /agents/:name", { name, picture: "-" }, who).then(() => true, () => false);
  expect([await picture("guri", { person: "bea" }), await picture("guri", { person: "ana" }), await picture("hers", { person: "ana" })]).toEqual([true, false, true]);
  const by = (person) => ({ tool: true, bot: "guri", person, channel: 1 });
  expect([await picture("guri", by("ana")), await picture("hers", by("ana")), await picture("guri", by("gus"))]).toEqual([true, false, false]);
});

test("nobody gives a role that is not below theirs, or touches who is not below them", async () => {
  const guri = await gateway();
  const [owner, admin, member] = [await client(guri).login("emilia"), await client(guri).login("bea"), await client(guri).login("ana")];
  const give = (who, name, role) => who.status(`PUT /agents/${name}/role`, { role });
  expect([await give(member, "ana", "admin"), await give(admin, "bea", "owner"), await give(admin, "bea", "member"), await give(admin, "ana", "admin"), await give(admin, "emilia", "guest")]).toEqual([403, 400, 403, 403, 403]);
  expect([await give(owner, "emilia", "member"), await give(owner, "ana", "owner"), await give(owner, "ana", "king"), await give(owner, "guri", "guest")]).toEqual([403, 400, 400, 404]);
  expect([await admin.status("DELETE /agents/emilia/password"), await admin.status("DELETE /agents/bea/password"), await owner.status("DELETE /agents/emilia/password")]).toEqual([409, 403, 409]);
  expect([await admin.status("POST /invites", { name: "ana" }), await admin.status("POST /invites", { name: "emilia" }), await admin.status("POST /invites", { role: "admin" })]).toEqual([403, 403, 403]);
  expect(await give(admin, "ana", "guest")).toBe(200);
  expect(guri.logOf("agents", "ana").at(-1)).toMatchObject({ by: "bea", was: { role: "member" } });
  expect(guri.config.roles).toEqual({ bea: "admin", gus: "guest", ana: "guest" });
  expect(await give(admin, "ana", "member")).toBe(200);
  expect(guri.config.roles).toEqual({ bea: "admin", gus: "guest" });
});

test("an invitation carries its role, works once, and ends with the admin who could have made it", async () => {
  const guri = await gateway();
  const [owner, admin, nobody] = [await client(guri).login("emilia"), await client(guri).login("bea"), client(guri)];
  const use = (name, code) => nobody.status(`PUT /agents/${name}/password`, { password: "long enough", code });
  const { code } = await admin.ask("POST /invites", { role: "guest" });
  expect(await use("carl", code.replace("guest-", "admin-"))).toBe(403);
  expect(await use("carl", code.replace("guest-", ""))).toBe(403);
  expect([await use("carl", code), await use("dora", code)]).toEqual([200, 403]);
  expect(guri.people.roleOf("carl")).toBe("guest");
  const [one, two] = [await owner.ask("POST /invites", { name: "eva", role: "admin" }), await owner.ask("POST /invites", { name: "eva" })];
  expect([await use("eva", one.code), await use("eva", two.code)]).toEqual([200, 403]);
  expect(guri.people.roleOf("eva")).toBe("admin");
  const left = await admin.ask("POST /invites", {});
  await owner.ask("PUT /agents/bea/role", { role: "member" });
  expect(await use("fred", left.code)).toBe(403);
});

test("a role counts at once: the screens connect again, and a turn that goes on cannot do what it could", async () => {
  const guri = await gateway();
  const admin = await client(guri).login("bea");
  await admin.listen();
  await until(() => admin.of("ready").length);
  expect(admin.of("hello").at(-1).role).toBe("admin");
  const work = asked("bea");
  expect((await guri.run("bot", "agent", { name: "one", model: "sonnet" }, work, "guri")).failed).toBeUndefined();
  guri.people.give("bea", "member", "emilia");
  expect(await guri.run("bot", "agent", { name: "two", model: "sonnet" }, work, "guri")).toMatchObject({ failed: true });
  expect(await admin.status("PATCH /config", { effort: "high" })).toBe(403); // with the same session
  admin.stop();
  guri.sessions.remove("bea", "emilia");
  expect(await guri.run("bot", "bash", { command: "echo hello" }, work, "guri")).toMatchObject({ failed: true });
});

test("a guest only sees the channels where they are, and who is there", async () => {
  const guri = await gateway();
  guri.create("secret-plans", "emilia");
  guri.saveAgent({ name: "zoe", model: null, password: null });
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  await say(guri, "the regatta is in may", "secret-plans");
  const gus = await client(guri).login("gus");
  const { rows } = seenBy(guri, "gus");
  expect(rows.channel.map(({ path }) => path)).toEqual(["terminal"]);
  expect(Object.keys(rows.channel[0].agents)).toEqual(guri.botsIn("terminal"));
  expect(rows.agent.map(({ name }) => name).toSorted()).toEqual(["ana", "bea", "emilia", "gus", ...guri.botsIn("terminal")].toSorted());
  expect(rows.view).toEqual([]);
  expect(await search(guri, "regatta", { person: "gus" })).toEqual([]);
  for (const channel of ["secret-plans", "nothing-there", "@guri", "@ana", String(guri.channelId("secret-plans"))]) {
    const response = await gus.raw("POST /messages", { channel, text: "hello" });
    expect([response.status, await response.json()], channel).toEqual([404, expect.objectContaining({ error: "that is not there, or you are not in it" })]);
  }
  expect((await gus.ask("GET /paths")).paths.filter(({ by }) => !allows("guest", by))).toEqual([]);
  expect((await gus.ask("GET /settings")).sections.map(({ name }) => name)).toEqual(["profile", "shortcuts", "sidebars"]);
});

test("where a guest is, no agent says what they cannot read, whoever asks", async () => {
  const guri = await gateway();
  guri.create("plans", "emilia");
  expect(guri.visible("guri", "terminal")).toEqual(["terminal"]);
  guri.join("plans", "gus");
  expect(guri.visible("guri", "terminal")).toContain("plans");
});

test("an agent talks with a guest, and runs nothing for them", async () => {
  const guri = await gateway();
  provider.answers = [[["bash", { command: "echo hello" }], ["call", { path: "POST /channels", input: '{"channel":"mine"}' }]], "done"];
  await say(guri, "@guri run it", "terminal", "gus");
  await settle(guri);
  const { tools, messages } = provider.requests.at(-1);
  expect(tools.map(({ name }) => name)).not.toContain("bash");
  expect(messages.at(-1).content.map(({ content }) => content)).toEqual([expect.stringContaining("does not exist"), expect.stringContaining("path can be")]);
  expect(() => guri.hosts.check("here", "gus")).toThrow("only a member");
  guri.paths.set("host/here/turn", { path: "host/here/turn", run() {} });
  expect([guri.hosts.turnOf({ person: "gus" }), guri.hosts.turnOf({ person: "helper", starter: "gus" }), guri.hosts.turnOf({ person: "emilia" })]).toEqual([undefined, undefined, "host/here/turn"]);
  guri.paths.delete("host/here/turn");
  await expect(guri.call("program/run", { command: ["true"], seconds: 1 }, { bot: "guri", person: "helper", starter: "gus", channel: 1 })).rejects.toThrow("only a member");
});

test("only the owner chooses where the agents run, or an admin would run commands as them", async () => {
  const guri = await gateway();
  guri.paths.set("host/far/run", { path: "host/far/run", run() {}, title: "Far" });
  const [admin, owner] = [await client(guri).login("bea"), await client(guri).login("emilia")];
  const has = async (who) => JSON.stringify(await who.ask("GET /settings?section=agents")).includes('"default.host"');
  expect(await admin.status("PATCH /config", { host: "here" })).toBe(403);
  expect(await admin.status("PATCH /config", { effort: "high" })).toBe(200);
  expect(await owner.status("PATCH /config", { host: "far" })).toBe(200);
  expect([await has(admin), await has(owner)]).toEqual([false, true]);
});

test("an admin puts a guest in a channel and takes them out, and says it in the settings", async () => {
  const guri = await gateway();
  guri.create("plans", "bea");
  guri.create("plans/hotel", "bea");
  const [admin, member] = [await client(guri).login("bea"), await client(guri).login("ana")];
  expect(await member.status("PUT /channels/plans/members/gus")).toBe(403);
  await admin.ask("PUT /channels/plans/members/gus");
  expect(guri.isIn("gus", "plans/hotel")).toBe(true);
  const [{ groups }] = (await admin.ask("GET /settings?section=people")).sections;
  const optionsOf = (name) => groups[1].options[0].items.find((one) => one.name === name).options.map((one) => one.title);
  expect(optionsOf("gus")).toEqual(["Role", "#plans", "#terminal", "Remove"]);
  expect(optionsOf("emilia")).toEqual(["Role"]);
  await admin.ask("DELETE /channels/plans/members/gus");
  expect(guri.isIn("gus", "plans/hotel")).toBe(false);
  expect(await member.status("GET /settings?section=people")).toBe(200);
});

test("what somebody left for later does not run once they are a guest", async () => {
  const guri = await gateway();
  await guri.call("POST /routines", { first: "09:00", every: "once", text: "@guri call the bank" }, { person: "ana" });
  const [{ id }] = guri.later.list("routines", {});
  guri.people.give("ana", "guest", "emilia");
  expect(guri.later.list("routines", {})).toEqual([]);
  expect(guri.later.again("routines", { id, name: "bank", since: 0 })).toBe(false);
});

test("a config.json from before has only members, and what it says wrong is a guest", async () => {
  const guri = await gateway();
  const { roles: _, ...config } = guri.config;
  guri.config = config;
  expect(Object.values(PEOPLE).map(guri.people.roleOf)).toEqual(["member", "member", "member", "owner"]);
  guri.config = { ...config, roles: { bea: "owner", ana: true, emilia: "guest" } };
  expect(Object.values(PEOPLE).map(guri.people.roleOf)).toEqual(["member", "guest", "guest", "owner"]);
});
