/** The login with Google, against one that is not Google, with everything that somebody could try. */
import { afterAll, beforeEach, expect, test } from "bun:test";
import { PASSWORD, client, createGateway, createGuri, close, newPort } from "../setup.js";
import { CLIENT, SECRET, createGoogle, dataWith } from "../google.js";

const google = createGoogle();
const KEY = { "google-client-secret": SECRET };
const WAY = "POST /logins/google";
const { sign } = google;
const guri = open();
const guest = client(guri);
const at = guri.url;

function open(more, config, port) {
  const gateway = createGateway(dataWith(google, more, config), port);
  gateway.keys = { ...KEY };
  return gateway;
}

/** What the page of the callback brings to the screen: what Google answered. */
async function comeBack(from, address) {
  const { pathname, search } = new URL(address);
  const html = await (await from.raw(`GET ${pathname}${search}`)).text();
  const place = html.match(/content="0;url=([^"]*)"/)?.[1].replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code));
  return { place, answer: place && decodeURIComponent(place.split("login=")[1]) };
}

/** The whole way, as a page does it. */
async function go(me, input = {}, to = at) {
  const { url, ticket } = await me.ask(WAY, { at: to, ...input });
  const { answer } = await comeBack(client(guri), google.choose(url));
  return me.ask(WAY, { ticket, answer });
}
const refuses = (work, status, message) => expect(work).rejects.toMatchObject({ status, message: expect.stringContaining(message) });

beforeEach(() => {
  Object.assign(google, { account: { sub: "1001", email: "emi@example.com" }, claims: {}, header: {}, denies: false, sign });
  guri.sessions.waits.clear();
});
afterAll(() => {
  guri.close();
  google.close();
});

test("without a client ID there is nothing of it, and without its secret it says so", async () => {
  const none = createGuri(dataWith(google, null));
  expect([...none.paths.values()].filter(({ plugin, by }) => plugin === "oauth-google" && by !== "owner")).toEqual([]);
  expect(none.logins.ways()).toEqual([]);
  close(none);
  guri.keys = {};
  await refuses(guest.ask(WAY, { at }), 409, "lacks its client ID or its client secret");
  guri.keys = { ...KEY };
});

test("an account that nobody linked does not come in, even with the email of somebody", async () => {
  google.account = { sub: "1", email: "emilia" };
  await refuses(go(guest), 403, "nobody here has linked that account");
  expect(guri.agents().filter(({ model }) => !model).map(({ name }) => name)).toEqual(["emilia", "ana"]);
});

test("a person links their account with their password, and then logs in with it", async () => {
  const emilia = await client(guri).login("emilia");
  await refuses(emilia.ask(WAY, { at }), 400, "write your password");
  await refuses(emilia.ask(WAY, { at, password: "another" }), 401, "Wrong");
  guri.sessions.waits.clear();
  expect((await go(emilia, { password: PASSWORD })).text).toContain("emi@example.com, of Google, can log in as you now");
  expect(guri.logins.of("emilia", "google").name).toBe("emi@example.com");

  const { token, person } = await go(client(guri), { device: "a page" });
  expect(person).toBe("emilia");
  expect((await client(guri, token).ask("GET /sessions")).at(-1).device).toBe("a page");

  const [asked, exchanged] = google.asked.slice(-2);
  expect(asked).toMatchObject({ client_id: CLIENT, response_type: "code", scope: "openid email", code_challenge_method: "S256", prompt: "select_account", redirect_uri: `${at}/logins/google/callback` });
  expect(exchanged).toMatchObject({ grant_type: "authorization_code", redirect_uri: asked.redirect_uri, client_secret: SECRET });
  expect(JSON.stringify(asked)).not.toContain(SECRET);
});

test("who comes in is who has the account and not the email, which can change", async () => {
  google.account = { sub: "2002", email: "emi@example.com" };
  await refuses(go(client(guri)), 403, "nobody here has linked");
  google.account = { sub: "1001", email: "another@example.com" };
  expect((await go(client(guri))).person).toBe("emilia");
  const ana = await client(guri).login("ana");
  await refuses(go(ana, { password: PASSWORD }), 409, "already linked to somebody else");
});

test("an answer and its ticket only count together, once, and for who began", async () => {
  const start = async (me = client(guri), input = {}) => {
    const { url, ticket } = await me.ask(WAY, { at, ...input });
    const address = google.choose(url);
    return { ticket, address, answer: (await comeBack(guest, address)).answer };
  };
  const [one, other] = [await start(), await start()];
  await refuses(guest.ask(WAY, { ticket: one.ticket, answer: other.answer }), 403, "of another login");
  await refuses(guest.ask(WAY, { ticket: one.ticket, answer: one.answer }), 403, "not valid anymore"); // it was tried already
  await refuses(guest.ask(WAY, { ticket: "nothing", answer: other.answer }), 403, "not valid anymore");
  await refuses(guest.ask(WAY, { ticket: other.ticket, answer: "code=x&state=nothing" }), 403, "of another login");

  const used = await start();
  expect((await guest.ask(WAY, used)).person).toBe("emilia");
  await refuses(guest.ask(WAY, used), 403, "not valid anymore");
  const again = await start();
  const code = new URLSearchParams(used.answer).get("code");
  await refuses(guest.ask(WAY, { ticket: again.ticket, answer: again.answer.replace(/code=[^&]*/, `code=${code}`) }), 403, "does not take that login anymore");

  // One that began to log in does not link, and one that began to link is only of that session.
  const [emilia, same, ana] = [await client(guri).login("emilia"), await client(guri).login("emilia"), await client(guri).login("ana")];
  await refuses(ana.ask(WAY, await start()), 403, "somebody else began");
  for (const me of [ana, same, guest]) await refuses(me.ask(WAY, await start(emilia, { password: PASSWORD })), 403, "somebody else began");
});

test("a login lasts ten minutes, and who does not choose an account is told", async () => {
  const { url, ticket } = await guest.ask(WAY, { at });
  const address = google.choose(url);
  const { answer } = await comeBack(guest, address);
  const real = Date.now;
  Date.now = () => real() + 11 * 60_000;
  try {
    expect((await comeBack(guest, address)).place).toBeUndefined();
    await refuses(guest.ask(WAY, { ticket, answer }), 403, "not valid anymore");
  } finally { Date.now = real; }
  google.denies = true;
  await refuses(go(guest), 403, "you did not choose");
});

test("the browser only comes back to an address of config.json, and from there to who began", async () => {
  for (const wrong of ["https://evil.example.com", `${at}/x`, `${at}@evil.example.com`, "", undefined]) await refuses(guest.ask(WAY, { at: wrong }), 409, "Google only comes back to");
  const { url } = await guest.ask(WAY, { at }, { "x-forwarded-host": "evil.example.com" });
  expect(new URL(url).searchParams.get("redirect_uri")).toBe(`${at}/logins/google/callback`);
  expect((await comeBack(guest, google.choose(url))).place).toStartWith("/#login=");
  const { url: terminal } = await guest.ask(WAY, { port: 5_000 });
  expect((await comeBack(guest, google.choose(terminal))).place).toStartWith("http://127.0.0.1:5000/?login=");
  for (const port of ["80@evil.example.com", 0, 70_000, "", 1.5]) await refuses(guest.ask(WAY, { port }), 400, "port is a number");

  const unknown = await guest.raw("GET /logins/google/callback?state=nothing&code=%3Cscript%3E");
  expect([unknown.status, await unknown.text()]).toEqual([403, expect.not.stringMatching(/script|refresh/)]);
  const page = await fetch(google.choose((await guest.ask(WAY, { at })).url).replace("code=", "code=%22%3E%3Cscript%3E"));
  expect(await page.text()).not.toMatch(/<script|">">/);
  expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
  expect(page.headers.get("referrer-policy")).toBe("no-referrer");
});

test("a gateway that is far away needs https, and the one of a web on a server apart is in the settings", async () => {
  const far = open({ url: "https://web.example.com" }, { url: ["http://server:4821", "https://guri.example.com"] }, newPort());
  const redirectOf = async (input) => new URL((await client(far).ask(WAY, input)).url).searchParams.get("redirect_uri");
  expect(await redirectOf({ at: "https://web.example.com" })).toBe("https://web.example.com/logins/google/callback");
  expect(await redirectOf({ at: "https://guri.example.com" })).toBe("https://guri.example.com/logins/google/callback");
  await refuses(client(far).ask(WAY, { at: "http://server:4821" }), 409, "with https");
  expect(await redirectOf({ port: 5_000 })).toStartWith("https://");
  far.close();

  const near = open({}, { url: "http://server:4821", proxies: ["127.0.0.1"] }, newPort());
  const ask = (address) => client(`http://${near.config.server.listen}`).ask(WAY, { port: 5_000 }, { "x-forwarded-for": address });
  await refuses(ask("10.0.0.7"), 409, "with https"); // its browser would look for the gateway on its own computer
  expect((await ask("127.0.0.1")).ticket).toBeString();
  near.close();
});

test("only the accounts of a domain, by what Google signed", async () => {
  const work = open({ domain: ["Example.com", "example.org"] }, {}, newPort());
  const emilia = await client(work).login("emilia");
  const link = async () => {
    const { url, ticket } = await emilia.ask(WAY, { at: work.url, password: PASSWORD });
    return emilia.ask(WAY, { ticket, answer: (await comeBack(client(work), google.choose(url))).answer });
  };
  await refuses(link(), 403, "only the accounts of example.com, example.org");
  google.claims = { hd: "evil.com" };
  await refuses(link(), 403, "only the accounts of");
  google.claims = { hd: "example.com" };
  expect((await link()).text).toContain("can log in as you now");
  google.claims = {};
  const { url, ticket } = await client(work).ask(WAY, { at: work.url });
  await refuses(client(work).ask(WAY, { ticket, answer: (await comeBack(client(work), google.choose(url))).answer }), 403, "only the accounts of");
  work.close();
});

test("somebody who asks for many logins only loses their own", async () => {
  const from = (address) => (input) => guri.call(WAY, input, { address });
  const [mine, theirs] = [from("10.0.0.1"), from("10.0.0.2")];
  const { ticket } = await mine({ at });
  const first = await theirs({ at });
  for (let i = 0; i < 20; i++) await theirs({ at });
  await refuses(theirs({ ticket: first.ticket, answer: "" }), 403, "not valid anymore");
  await refuses(mine({ ticket, answer: "" }), 403, "of another login");
});

test("in the settings it is linked with the password and taken away, and the password goes on working", async () => {
  const emilia = await client(guri).login("emilia");
  const mine = async () => (await emilia.ask("GET /settings?section=accounts")).sections[0].groups.find(({ title }) => title === "Google").options;
  expect((await mine()).map(({ name }) => name)).toEqual(["login.google.who", "login.google.link", "login.google.end"]);
  const [who, link, end] = await mine();
  expect([who.value, link.change.path, link.fields[0].type]).toEqual([expect.stringContaining("@example.com"), WAY, "secret"]);
  await emilia.ask("DELETE /logins/google");
  expect(end.change).toEqual({ path: "DELETE /logins/:way", input: { way: "google" } });
  expect((await mine()).map(({ name }) => name)).toEqual(["login.google.link"]);
  await refuses(go(client(guri)), 403, "nobody here has linked");
  expect((await client(guri).login("emilia")).token).toBeString();
});

test("the settings say each step to the owner, with its link and the exact addresses, and what is missing", async () => {
  const ID = "123-abc.apps.googleusercontent.com";
  const none = createGateway(dataWith(google, null), newPort());
  none.opened = none.config;
  const [emilia, ana] = [await client(none).login("emilia"), await client(none).login("ana")];
  const optionsOf = async () => {
    const { sections } = await emilia.ask("GET /settings?section=plugins");
    return Object.fromEntries(sections[0].groups.flatMap(({ options }) => options).find(({ name }) => name === "oauth-google.setup").items[0].options.map((one) => [one.name.split(".").at(-1), one]));
  };
  const first = await optionsOf();
  expect(first.missing).toMatchObject({ value: "2 things", help: expect.stringContaining("The client ID (step 5), and the client secret (step 6)") });
  expect(first.address.help).toContain(`${none.url}/logins/google/callback.`);
  expect(await emilia.ask("GET /logins/google/setup/address")).toMatchObject({ copy: `${none.url}/logins/google/callback` });
  for (const name of ["project", "app", "client"]) {
    const { text, copy } = await emilia.ask(`GET /logins/google/setup/${name}`);
    expect(copy).toStartWith("https://console.cloud.google.com/");
    expect(text).toEndWith(copy); // the terminal only shows the text
  }
  await refuses(emilia.ask("GET /logins/google/setup/address9"), 404, "no step");

  await refuses(emilia.ask("PUT /logins/google/client", { id: "GOCSPX-SECRET" }), 400, "that is the client secret");
  await refuses(emilia.ask("PUT /logins/google/client", { id: "abc" }), 400, "ends in");
  await emilia.ask("PUT /logins/google/client", { id: ` ${ID} ` });
  expect(none.config.plugins["oauth-google"]).toMatchObject({ client_id: ID });
  expect((await optionsOf()).missing.help).toBe("The client secret (step 6)");
  expect(none.logins.ways()).toEqual([]); // until the gateway opens again

  none.opened = none.config;
  none.readPaths();
  expect((await optionsOf()).secret.value).toBe("Missing");
  none.keys = { ...KEY };
  const last = await optionsOf();
  expect([last.missing.value, last.secret.value]).toEqual(["Nothing", "guri has it"]);
  expect(JSON.stringify([last, await emilia.ask("GET /paths")])).not.toContain(SECRET);
  none.origins = ["http://server:4821", "https://192.168.1.7", "https://guri.local"];
  expect((await optionsOf()).missing.help).toContain("An address that Google takes");

  expect((await ana.ask("GET /settings")).sections.map(({ name }) => name)).not.toContain("plugins");
  for (const [route, body] of [["GET /logins/google/setup"], ["GET /logins/google/setup/client"], ["PUT /logins/google/client", { id: "" }]]) await refuses(ana.ask(route, body), 403, "");
  none.close();
});

test("who loses their access while Google is asked who they are neither comes in nor links their account", async () => {
  const other = open({}, {}, newPort());
  const [emilia, ana] = [await client(other).login("emilia"), await client(other).login("ana")];
  /** A login whose person loses their access while Google answers. */
  const losing = async (me, input) => {
    const { url, ticket } = await me.ask(WAY, { at: other.url, ...input });
    const { answer } = await comeBack(client(other), google.choose(url));
    google.sign = (text) => {
      other.sessions.remove("ana", "emilia");
      google.sign = sign;
      return sign(text);
    };
    return me.ask(WAY, { ticket, answer });
  };
  await refuses(losing(ana, { password: PASSWORD }), 401, "closed");
  expect(other.logins.of("ana", "google")).toBeUndefined();

  const { code } = await emilia.ask("POST /invites", { name: "ana" });
  await client(other).ask("PUT /agents/ana/password", { code, password: "a long password" });
  const again = await client(other).login("ana", "a long password");
  const { url, ticket } = await again.ask(WAY, { at: other.url, password: "a long password" });
  await again.ask(WAY, { ticket, answer: (await comeBack(client(other), google.choose(url))).answer });
  await refuses(losing(client(other), {}), 403, "nobody here has linked");
  expect(other.sql("SELECT id FROM sessions WHERE agent = 'ana'")).toEqual([]);
  other.close();
});
