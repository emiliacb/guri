/** The plugin github, against the one of tests/github.js. It never reaches GitHub, and git never reads the settings of who runs the tests. */
import { afterAll, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { PEM, goThrough, openGithub } from "../github.js";
import { client, createData, createGateway, createGuri, provider, say } from "../setup.js";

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

const optionsOf = async (who, agent) => (await who.ask("GET /settings?section=agents")).sections[0].groups[0].options[0].items.find(({ name }) => name === agent).options.filter(({ name }) => name.includes(".github."));
const connect = async (agent, input = {}) => (await emilia.ask(`POST /github/apps/${agent}`, input)).copy;

test("the owner connects an agent from the settings, with their browser", async () => {
  const [option] = await optionsOf(emilia, "guri");
  expect(option).toMatchObject({ name: "agent.guri.github.connect", type: "action", title: "Connect to GitHub", change: { path: "POST /github/apps/:agent", input: { agent: "guri" } } });
  const { text, copy } = await emilia.ask("POST /github/apps/guri", {});
  expect(text).toContain(`on the computer of the gateway:\n${copy}\n`);

  const page = await fetch(copy);
  expect(page.headers.get("content-security-policy")).toContain(`form-action ${github.url};`);
  expect(await page.text()).toContain("Connect @guri to GitHub");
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
  expect([end.status, text.includes("@other is not connected"), text.includes("broken")]).toEqual([502, true, false]);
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
  expect(option).toMatchObject({ type: "text", title: "Connect to GitHub", help: expect.stringContaining('Put "listen"') });
  await expect(alone.call("POST /github/apps/:agent", { agent: "guri" }, who)).rejects.toThrow('Put "listen"');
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

test("a connected agent never uses the login of the computer", async () => {
  github.repository("emilia-gh", "site");
  const [clone, ssh, token] = await uses([bash(`git clone ${github.url}/emilia-gh/site.git first`), bash(`git ls-remote ${github.url}/the-org/site.git`), bash("echo $GH_TOKEN")]);
  expect(clone).toContain("this agent has no token for GitHub");
  expect(clone).toMatch(/\[ended with code \d+\]$/);
  expect(ssh).toContain("ssh would use the key of the computer");
  expect(token).toBe("none");
  expect(await Bun.file(touched).exists()).toBe(false);
});
