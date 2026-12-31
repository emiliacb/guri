/**
 * The other ways to log in, besides the password: an account of another service, which a plugin asks for in the path POST /logins/<way>.
 * The plugin only says which account it is. Who comes in with it is decided here: a person who linked it before, while they were logged in
 * and with their password. Nobody is created or found by what their account says of them.
 *
 * The accounts are links of bridges.json, as the ones of the bridges, with login/<way> as their `bridge`: so nothing arrives from there.
 */
import { Fatal } from "./db.js";
import { nameOf } from "./named.js";
import { waysOf } from "./secrets.js";

export class Logins {
  /** @param {import("./guri.js").Guri} guri */
  constructor(guri) { this.guri = guri; }

  /** The ones that the plugins bring now. */
  ways = () => waysOf([...this.guri.paths.values()]);
  titleOf = (way) => this.ways().find(({ name }) => name === way)?.title ?? way;

  /** The account of a person, with its `name` only to show it. */
  of = (person, way) => this.guri.bridges.read().links.find((link) => link.person === person && link.bridge === `login/${way}`);

  /** Each person has one account of each service. Another one takes the place of the one before, and closes the other sessions as unlink() does. All their screens say so, in case it was not them. */
  link({ person, screen }, { way, account, label = "" }) {
    const link = { bridge: `login/${way}`, from: String(account), name: label, person, at: Date.now() };
    const before = this.of(person, way);
    if (this.guri.bridges.read().links.some((one) => one.bridge === link.bridge && one.from === link.from && one.person !== person)) throw new Fatal(`that account of ${this.titleOf(way)} is already linked to somebody else in this guri. Choose another one`, 409);
    this.guri.bridges.replaceLinks((one) => one.bridge === link.bridge && one.person === person, link); // nothing waited since it was looked for, so two people cannot link one account
    if (before && before.from !== link.from) this.guri.sessions.close(person, { keep: screen?.id });
    const text = `${label || "That account"}, of ${this.titleOf(way)}, can log in as you now. If it was not you, take it away in Accounts of the settings and change your password`;
    this.guri.onNotice(undefined, text, person);
    return text;
  }

  /** Takes away the account of a person, or all that they log in with. */
  forget(person, way = "") {
    this.guri.bridges.replaceLinks((one) => one.person === person && (way ? one.bridge === `login/${way}` : one.bridge.startsWith("login/")));
  }

  /** Closes the other sessions too, because any of them can have begun with that account. */
  unlink({ person, screen }, way) {
    const title = this.titleOf(way);
    if (!this.of(person, way)) throw new Fatal(`you do not log in with ${title}`, 404);
    this.forget(person, way);
    this.guri.sessions.close(person, { keep: screen?.id });
    return `Done. That account of ${title} cannot log in as you anymore, and your other sessions were closed. Your password works as always.`;
  }

  /** A session of the person who linked that account. It opens without the key of what they connected, which only their password gives. */
  open({ way, account, device }) {
    const title = this.titleOf(way);
    const link = this.guri.bridges.linkOf(`login/${way}`, String(account));
    if (!link) throw new Fatal(`nobody here has linked that account of ${title} yet. Log in with your username and your password, and then link it in Accounts of the settings. From then on you can log in with ${title}`, 403);
    return this.guri.sessions.begin(link.person, device);
  }
}

function needWay(guri, { way }, { plugin }) {
  if (plugin && guri.plugins.ownerOf(`POST /logins/${way}`) !== plugin) throw new Fatal(`the plugin ${plugin} does not log in with ${way}`, 403);
}

/** The paths that createPaths() adds to the others. The ones of a "plugin" are for the one of a way, and only for its own. */
export const loginPaths = (guri) => ({
  "POST /invites/read": {
    by: "anyone", params: ["code"], help: "what the code of an invitation is for: first says that the gateway has no owner yet, and who uses it will be",
    run: ({ code }) => ({ first: Boolean(guri.sessions.invited(code)) && !guri.owner() }),
  },
  "DELETE /logins/:way": {
    by: "guest", params: ["way"], help: "stop logging in with an account of another service. Your other sessions are closed, and your password works as always",
    run: ({ way }, who) => ({ text: guri.logins.unlink(who, way) }),
  },
  "login/check": { by: "plugin", params: ["password"], help: "make sure of the password of who asks, before a new way to log in", run: ({ password }, who) => guri.sessions.verify(who.person, password, who) },
  "login/link": { by: "plugin", params: ["way", "account", "label?"], help: "let an account of another service log in as who asks", run(login, who) {
    needWay(guri, login, who);
    const { person, screen } = who;
    if (screen && !guri.sessions.list(person).some(({ id }) => id === screen.id)) throw new Fatal("that session was closed. Log in and start again", 401); // while the service answered
    return { text: guri.logins.link(who, login) };
  } },
  "login/open": { by: "plugin", params: ["way", "account", "device?"], help: "log in the person who linked an account of another service", run(login, who) {
    needWay(guri, login, who);
    return guri.logins.open(login);
  } },
  "login/grant": { by: "plugin", params: ["name", "password", "device"], help: "let a program act as somebody who gives their password, with a token that only reaches the paths of that plugin", async run({ name, password, device }, { plugin, address }) {
    const { person, token } = await guri.sessions.open({ name: nameOf(name), password, device }, address, plugin);
    guri.onNotice(undefined, `${device} can act as you now. If it was not you, log it out in Open sessions of the settings and change your password`, person);
    return { token };
  } },
  "person/access": { by: "plugin", params: ["name?", "holder?"], help: "whether a person can log in, their role, since when, and when the name was last taken from somebody, so what a plugin let them have before that ends. They are said by their name, or by their holder, which is what a plugin keeps of them", run: ({ holder, name = guri.heldBy(holder) }) => {
    const access = name === guri.owner() || Boolean(guri.agent(name)?.password);
    return { access, holder: guri.holderOf(name), role: guri.people.roleOf(name), since: access ? guri.accessSince(name) : 0, removed: guri.sessions.accessOf(name).removed };
  } },
  "person/removed": { help: "what ends when a person loses their access, gets a new password or becomes a guest. A plugin that replaces it adds its own to what `before` does", run: () => {} },
});
