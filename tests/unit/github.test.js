/** The plugin github, against the one of tests/github.js. It never reaches GitHub, and git never reads the settings of who runs the tests. */
import { afterAll, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoat } from "../boat.js";
import { newFolder } from "../folders.js";
import { PEM, goThrough, openGithub } from "../github.js";
import { client, createData, createGateway, createGuri, provider, say, settle } from "../setup.js";

const github = openGithub();
/** What this computer has of its person, which an agent must never use: each part of it leaves a mark in `touched`. */
const home = newFolder();
const touched = join(home, "touched");
writeFileSync(join(home, ".gitconfig"), `[user]
  name = Emilia
  email = emilia@example.com
[commit]
  gpgSign = true
[gpg]
  program = "echo gpg >> ${touched}; false"
[core]
  sshCommand = "echo ssh >> ${touched}; false"
[credential]
  helper = "!f() { echo helper >> ${touched}; echo username=emilia; echo password=HERS; }; f"
[url "git@127.0.0.1:"]
  insteadOf = ${github.url}/
  pushInsteadOf = ${github.url}/
`);
writeFileSync(join(home, ".netrc"), "machine 127.0.0.1 login emilia password HERS\n", { mode: 0o600 });
const before = { HOME: process.env.HOME, GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM };
Object.assign(process.env, { HOME: home, GIT_CONFIG_NOSYSTEM: "1" });
const dir = createData();
writeFileSync(join(dir, "github.json"), JSON.stringify(github.places));
const guri = createGateway(dir);
for (const name of ["helper", "other"]) guri.saveAgent({ name, model: "sonnet", password: null });
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
afterAll(() => {
  for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  github.close();
  guri.close();
});

const optionsOf = async (who, agent) => (await who.ask(`GET /settings?section=@${agent}`)).sections[0].groups.flatMap(({ options }) => options).filter(({ name }) => name.includes(".github."));
const connect = async (agent, input = {}) => (await emilia.ask(`POST /github/apps/${agent}`, input)).copy;

test("the owner connects an agent from the settings, with their browser", async () => {
  const [option] = await optionsOf(emilia, "guri");
  expect(option).toMatchObject({ name: "agent.guri.github.connect", type: "action", title: "Connect to GitHub", change: { path: "POST /github/apps/:agent", input: { agent: "guri" } } });
  const { text, copy } = await emilia.ask("POST /github/apps/guri", {});
  expect(text).toContain(`on the computer of the gateway:\n${copy}\n`);

  const page = await fetch(copy);
  expect(page.headers.get("content-security-policy")).toContain(`form-action ${github.url};`);
  expect(await page.text()).toContain("Connect @Guri to GitHub");
  const end = await goThrough(copy);
  expect([end.status, end.headers.get("location")]).toEqual([302, `${github.url}/apps/guri-emilia/installations/new`]);
  expect(github.apps[0].manifest).toEqual({
    name: "guri-emilia", url: "https://github.com/emiliacb/guri", description: "The agent guri of guri", public: false, redirect_url: `${guri.url}/github/callback`, setup_url: `${guri.url}/github/installed`,
    default_permissions: { contents: "write", issues: "write", pull_requests: "write", metadata: "read" },
  });
  expect((await optionsOf(emilia, "guri")).map(({ value }) => value).slice(0, 2)).toEqual(["guri-emilia[bot]", `${github.url}/apps/guri-emilia/installations/new`]);
  expect((await optionsOf(emilia, "helper"))[0].type).toBe("action");
  expect((await fetch(`${guri.url}/github/installed?installation_id=1`)).status).toBe(200);
});

test("the key is only kept encrypted, and what else GitHub gives is not kept", async () => {
  expect(statSync(join(dir, "github.json")).mode & 0o777).toBe(0o600);
  const secrets = [PEM, PEM.split("\n")[3], "WEBHOOK-SECRET", "CLIENT-SECRET"];
  for (const file of readdirSync(dir).filter((name) => /\.db|\.json/.test(name))) for (const secret of secrets) expect(readFileSync(join(dir, file)).includes(secret), file).toBe(false);
  const seen = JSON.stringify([await emilia.ask("GET /settings"), await emilia.ask("GET /agents")]);
  for (const secret of secrets) expect(seen).not.toContain(JSON.stringify(secret).slice(1, -1));
  expect(await guri.call("secret/read", { name: "github/guri" }, { person: "emilia" })).toBe(PEM);
});

test("a link works once, and one that nobody asked for gives nothing", async () => {
  const first = await connect("helper");
  const link = await connect("helper", { organization: "the-org" });
  expect((await fetch(first)).status).toBe(410); // the last one is the good one
  expect((await fetch(`${guri.url}/github/callback?code=x&state=y`)).status).toBe(410);
  expect((await fetch(`${guri.url}/github/callback`)).status).toBe(410);
  guri.people.handOver("ana");
  expect((await fetch(link)).status).toBe(410); // it was of another owner
  guri.people.handOver("emilia");
  expect((await goThrough(link)).status).toBe(302);
  expect(github.apps.at(-1).owner.login).toBe("the-org");
  expect((await fetch(link)).status).toBe(410);
  await expect(emilia.ask("POST /github/apps/helper", {})).rejects.toMatchObject({ status: 409 });
});

test("when GitHub does not give the app, the agent is not connected and the page says it", async () => {
  github.fail = () => Response.json({ message: "<b>broken</b>" }, { status: 500 });
  const end = await goThrough(await connect("other"));
  github.fail = () => undefined;
  const text = await end.text();
  expect([end.status, text.includes("@Other is not connected"), text.includes("broken")]).toEqual([502, true, false]);
  expect((await optionsOf(emilia, "other"))[0].type).toBe("action");
});

test("only the owner connects an agent, and only one that is there", async () => {
  expect(await optionsOf(ana, "guri")).toEqual([]);
  for (const route of ["GET /github/apps/guri", "POST /github/apps/other"]) await expect(ana.ask(route)).rejects.toMatchObject({ status: 403 });
  for (const [agent, status] of [["nobody", 404], ["ana", 404], ["guri", 409]]) await expect(emilia.ask(`POST /github/apps/${agent}`, {})).rejects.toMatchObject({ status });
  await expect(emilia.ask("POST /github/apps/other", { organization: "../x" })).rejects.toMatchObject({ status: 400 });
});

test("a gateway without an address for a browser says what is missing", async () => {
  const alone = createGuri();
  const who = { person: "emilia" };
  const [option] = (await alone.call("GET /github/apps/:agent", { agent: "guri" }, who)).options;
  expect(option).toMatchObject({ type: "text", title: "Connect to GitHub", help: expect.stringContaining("Advanced of the settings") });
  await expect(alone.call("POST /github/apps/:agent", { agent: "guri" }, who)).rejects.toThrow("Advanced of the settings");
  alone.db.close();
  alone.lock.close();
});

/** What a bot gets from some tools, asked by a person. */
async function uses(calls, { bot = "guri", channel = "terminal", person = "emilia", to = guri } = {}) {
  provider.answers = [calls, "done"];
  await say(to, `@${bot} do it`, channel, person);
  return provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
}
const bash = (command) => ["bash", { command }];
const call = (path, input = {}) => ["call", { path, input: JSON.stringify(input) }];
const needs = (...repositories) => call("PUT /github/repositories", { repositories });

test("without repositories, or before it says which ones it needs, git fails with the reason and never uses the login of the computer", async () => {
  guri.config.defaults.bots = ["guri", "helper", "other"];
  guri.saveConfig(guri.config);
  github.repository("emilia-gh", "site");
  const [first, status, clone] = await uses([needs("site"), call("GET /github"), bash(`git clone ${github.url}/emilia-gh/site.git first`)]);
  for (const text of [first, status]) expect(text).toContain(`has no repositories yet. emilia chooses them in ${github.url}/apps/guri-emilia/installations/new`);
  expect(clone).toContain("say first which repositories you need here");
  expect(clone).toMatch(/\[ended with code \d+\]$/);
  expect(await Bun.file(touched).exists()).toBe(false);
});

test("git works as the agent, in the repositories that it needs and in no other", async () => {
  github.repository("emilia-gh", "notes");
  github.apps[0].repositories = ["site", "notes"];
  expect((await uses([call("GET /github")]))[0]).toBe("You are guri-emilia[bot] in GitHub. The repositories that you can use are emilia-gh/site, emilia-gh/notes. Here you have not said yet which ones you need, with PUT /github/repositories.");
  const [chosen, pushed, log, other, ssh] = await uses([
    needs("emilia-gh/site"),
    bash(`git clone -q ${github.url}/emilia-gh/site.git && cd site && echo hi > note && git add . && git commit -q -m first && git push -q origin HEAD:main && echo pushed`),
    bash("cd site && git log --format='%an <%ae> %cn <%ce>'"),
    bash(`git clone -q ${github.url}/emilia-gh/notes.git`),
    bash("git ls-remote git@127.0.0.1:emilia-gh/site.git && git ls-remote ssh://git@127.0.0.1/emilia-gh/site.git && cd site && git push origin HEAD:other"),
  ]);
  expect(chosen).toBe("git and gh work now in emilia-gh/site, in this channel, as guri-emilia[bot].");
  expect(pushed).toEndWith("pushed");
  const bot = "guri-emilia[bot] <1001+guri-emilia[bot]@users.noreply.github.com>";
  expect(log).toBe(`${bot} ${bot}`);
  expect(other).toMatch(/\[ended with code \d+\]$/);
  expect(ssh.match(/refs\/heads\/main/g)).toHaveLength(2);
  expect(ssh).toContain("HEAD -> other");
  const [far] = await uses([bash(`git ls-remote ${github.url}/the-org/site.git`)]);
  expect(far).toContain("ssh would use the key of the computer");
  expect([...github.users]).toEqual(["x-access-token"]);
  expect([...github.tokens.values()].at(-1)).toMatchObject({ repositories: ["site"], permissions: { contents: "write", issues: "write", pull_requests: "write", metadata: "read" } });
  expect(await Bun.file(touched).exists()).toBe(false);
});

test("a token is in the environment of the commands, and not in the messages, in a file or in another agent", async () => {
  const made = github.tokens.size;
  const [own] = await uses([bash('echo "it is $GH_TOKEN"; echo ${#GH_TOKEN}')]);
  expect(own).toMatch(/^it is \[a secret\]\n\d{3}$/);
  expect(github.tokens.size).toBe(made); // the same one until it ends
  for (const from of [{ bot: "helper" }, { bot: "other" }, { channel: "guri/emilia" }]) expect((await uses([bash("echo $GH_TOKEN")], from))[0]).toBe(from.bot === "other" ? "(no output)" : "none");
  const all = [JSON.stringify(guri.find("TRUE")), JSON.stringify(provider.requests)];
  for (const path of new Bun.Glob("**/*").scanSync({ cwd: dir, dot: true })) all.push(readFileSync(join(dir, path), "latin1"));
  for (const token of github.tokens.keys()) expect(all.some((text) => text.includes(token))).toBe(false);
});

test("a token that ends soon is changed for another one, and when GitHub fails the other commands still run", async () => {
  github.hours = 0.1;
  await uses([needs("notes")]);
  const made = github.tokens.size;
  await uses([bash("true")]);
  expect(github.tokens.size).toBe(made + 1);
  const last = [...github.tokens.keys()].at(-1);
  await uses([needs("notes")]);
  expect(github.tokens.has(last)).toBe(false); // the one of before is not needed anymore
  github.fail = () => Response.json({ message: "broken" }, { status: 500 });
  const [failed, asked, clone] = await uses([bash("echo fine; echo $GH_TOKEN"), call("GET /github"), bash(`git clone ${github.url}/emilia-gh/notes.git`)]);
  Object.assign(github, { hours: 1, fail: () => undefined });
  expect(failed).toBe("fine\nnone");
  expect(asked).toContain("GitHub answered 500: broken");
  expect(clone).toContain("GitHub answered 500: broken");
});

test("what an agent asks for has to be of its app", async () => {
  const [none, wrong, account, missing] = await uses([needs(" "), needs("../x"), needs("the-org/site"), needs("site", "secret-plans")]);
  expect(none).toContain("say which repositories you need");
  expect(wrong).toContain("../x is not the name of a repository");
  expect(account).toContain("only for the repositories of emilia-gh");
  expect(missing).toContain("you cannot use all of them");
  expect((await uses([call("GET /github")], { bot: "other" }))[0]).toContain("other is not connected to GitHub. emilia can connect it");
});

/** The one that the last command got in its machine. */
const tokenIn = ({ commands }) => commands.map(({ env, stdin }) => env?.GH_TOKEN ?? (stdin?.includes("GH_TOKEN") && JSON.parse(stdin).next.program.env.GH_TOKEN)).findLast(Boolean);

/** The same data, with a machine for each agent. */
async function withMachines(work) {
  const boat = openBoat();
  guri.saveConfig(guri.config = { ...guri.config, plugins: { boat: { url: boat.url } } });
  guri.keys["boat-api-key"] = "boat_test";
  guri.readPaths();
  await guri.call("PATCH /config", { host: "boat" }, { person: "emilia" });
  try { await work(boat); } finally {
    await settle(guri);
    const { plugins: _, ...config } = guri.config;
    guri.saveConfig(guri.config = config);
    guri.readPaths();
    await guri.call("PATCH /config", { host: "near" }, { person: "emilia" }); // without choosing it nothing would run there
    boat.close();
  }
}

test("in a machine of its own it is the same, only for the owner, also when another agent gives the chat", async () => {
  await withMachines(async (boat) => {
    const print = bash('git config --get-all credential.$0.helper; echo "$GH_TOKEN" | cut -c1-5; echo "$GITHUB_PROBLEM"'.replace("$0", github.url));
    const [, mine] = await uses([needs("site"), print]);
    expect(mine).toContain("ghs_1");
    const token = tokenIn(boat);
    expect(github.tokens.has(token)).toBe(true);
    boat.program("gh", '#!/bin/bash\necho "gh got ${GH_TOKEN:0:5}"');
    expect((await uses([bash("gh pr list")]))[0]).toBe("gh got ghs_1");
    for (const { command } of boat.commands) expect(command).not.toContain(token);

    const [asked, hers] = await uses([needs("site"), print], { person: "ana" });
    expect(asked).toContain("emilia does not let ana make guri use GitHub");
    expect(hers).toContain("none\nemilia does not let ana make guri use GitHub");
    provider.answers = ["@guri do it", [needs("site"), print], "done"];
    await say(guri, "@helper ask guri", "terminal", "ana");
    expect(JSON.stringify(provider.requests.at(-1).messages)).toContain("none\\nemilia does not let ana make guri use GitHub");
  });
}, 20_000);

test("the owner lets another person make an agent use it, and takes it back", async () => {
  const route = "PUT /github/apps/guri/people/ana";
  for (const [who, body, status] of [[ana, { on: true }, 403], [emilia, { on: "yes" }, 400]]) await expect(who.ask(route, body)).rejects.toMatchObject({ status });
  await expect(emilia.ask("PUT /github/apps/guri/people/helper", { on: true })).rejects.toMatchObject({ status: 404 });
  const share = async () => (await optionsOf(emilia, "guri")).find(({ name }) => name.endsWith("people.ana"));
  expect(await share()).toMatchObject({ type: "switch", value: false, confirm: expect.stringContaining("ana will be able") });
  await emilia.ask(route, { on: true });
  expect(await share()).toMatchObject({ value: true });

  await withMachines(async (boat) => {
    const print = bash("echo $GH_TOKEN | cut -c1-5");
    expect((await uses([needs("site"), print], { person: "ana" }))[1]).toBe("ghs_1");
    const token = tokenIn(boat);
    expect((await uses([needs("site")], { bot: "helper", person: "ana" }))[0]).toContain("does not let ana make helper use GitHub"); // only that agent
    await uses([print]);
    const mine = tokenIn(boat);
    await emilia.ask(route, { on: false });
    expect([github.tokens.has(token), github.tokens.has(mine)]).toEqual([false, true]);
    expect((await uses([print], { person: "ana" }))[0]).toBe("none");
  });
}, 20_000);

test("disconnecting ends its tokens and forgets the key, and it can be connected again", async () => {
  await uses([needs("site")]);
  const token = [...github.tokens.keys()].at(-1);
  const options = await optionsOf(emilia, "guri");
  expect(options.at(-1)).toMatchObject({ title: "Disconnect from GitHub", danger: true, change: { path: "DELETE /github/apps/:agent" } });
  await expect(ana.ask("DELETE /github/apps/guri")).rejects.toMatchObject({ status: 403 });
  expect((await emilia.ask("DELETE /github/apps/guri")).text).toContain("The app guri-emilia is still there");
  expect(github.tokens.has(token)).toBe(false);
  expect(guri.agent("emilia").subscriptions).not.toHaveProperty("github/guri");
  expect((await uses([call("GET /github"), bash("echo $GIT_AUTHOR_NAME")]))).toEqual([expect.stringContaining("guri is not connected to GitHub"), "(no output)"]);
  expect((await goThrough(await connect("guri"))).status).toBe(302);
});

test("an agent that is not connected is as it was: what these tests look at does get touched", async () => {
  await uses([bash(`git ls-remote ${github.url}/emilia-gh/site.git; printf 'protocol=http\\nhost=x\\n\\n' | git credential fill`)], { bot: "other" });
  expect([...new Set(readFileSync(touched, "utf8").trim().split("\n"))]).toEqual(["ssh", "helper"]);
});

test("who gets the name of a person who was removed has to be let again", async () => {
  await emilia.ask("PUT /github/apps/guri/people/ana", { on: true });
  const asks = () => guri.call("GET /github", {}, { bot: "guri", tool: true, starter: "ana", channel: guri.enter("terminal", "emilia") });
  const isLet = async () => (await optionsOf(emilia, "guri")).find(({ name }) => name.endsWith("people.ana")).value;
  guri.sessions.remove("ana", "emilia");
  await guri.sessions.setPassword("ana", { password: "another one", code: guri.sessions.invite("ana").code }, {});
  await expect(asks()).rejects.toThrow("emilia does not let ana make guri use GitHub");
  expect(await isLet()).toBe(false);
  await emilia.ask("PUT /github/apps/guri/people/ana", { on: true });
  expect(await isLet()).toBe(true);
  await expect(asks()).rejects.not.toThrow("does not let");
});
