/** The accounts that people connect for the bots that need one, sealed with a key that comes from the password of each person, as vault.js says. */
import { Fatal } from "./db.js";
import { keyOf, newSalt, seal, unseal } from "./vault.js";

const UNLOCK_MS = 15_000; // for the screens to connect again after the gateway opens

/** @param {import("./guri.js").Guri} guri */
export function createAccounts(guri) {
  return {
    /** Opens the accounts of a person, who has just logged in. */
    async unlock(person, password, isLost = () => false) {
      if (guri.unlocked.has(person)) return;
      const salt = guri.agent(person).salt ?? newSalt();
      guri.sql("UPDATE agents SET salt = ? WHERE name = ?", salt, person);
      await keyOf(password, salt).then((key) => isLost() || guri.open(person, key)); // or the keys that they held would be taken up again
    },

    /** Opens the accounts of a person with their key, which comes from their password or from a session of theirs. */
    open(person, key) {
      const accounts = {};
      for (const [model, sealed] of Object.entries(guri.agent(person).subscriptions)) {
        try { accounts[model] = unseal(key, `${guri.holderOf(person)}/${model}`, sealed); } catch {} // of another password: it has to be connected again
      }
      if (guri.sealed) guri.openLocks(person, key);
      guri.unlocked.set(person, { key, accounts });
    },

    openLocks(person, key) {
      guri.locks.unlock(person, key);
      guri.chats.load();
    },

    /** A new password is a new key. The accounts that are open are sealed again with it, and the ones that are not are lost: a plugin still waits for its secret. */
    async rekey(person, password, checkAccess = () => {}) {
      const { accounts = {} } = guri.unlocked.get(person) ?? {};
      const salt = newSalt();
      const key = await keyOf(password, salt).finally(checkAccess);
      const names = Object.keys(guri.agent(person).subscriptions).filter((name) => name in accounts || name.includes("/"));
      const sealed = Object.fromEntries(names.map((name) => [name, accounts[name] ? seal(key, `${guri.holderOf(person)}/${name}`, accounts[name]) : ""]));
      guri.sql("UPDATE agents SET salt = ?, subscriptions = ? WHERE name = ?", salt, JSON.stringify(sealed), person);
      if (guri.sealed && guri.unlocked.has(person)) guri.locks.repass(person, key);
      else if (guri.sealed) guri.openLocks(person, key);
      guri.unlocked.set(person, { key, accounts });
    },

    /** @param {string | null} secret what the person pasted, which the path `account` turns into what is saved, or null to remove it */
    async connect(person, model, secret) {
      const { account } = guri.models.find(({ name }) => name === model) ?? {};
      if (!account) throw new Fatal(`${model} does not use the account of anybody`);
      const opened = guri.unlocked.get(person) ?? null;
      const whole = secret === null ? null : opened && await guri.call(account.path, { text: String(secret) }, { person });
      if (secret !== null && guri.unlocked.get(person) !== opened) throw new Fatal("log in again to connect an account", 401); // or an old session would save it under a new key
      guri.keepAccount(person, model, whole);
      guri.onSettings();
    },

    /** @param {string | null} secret what is saved, sealed with the key of the person, or empty if they still have to write it, or null to forget it */
    keepAccount(person, name, secret) {
      const { [name]: _, ...others } = guri.agent(person).subscriptions;
      const { key, accounts = {} } = guri.unlocked.get(person) ?? {};
      if (secret) accounts[name] = secret;
      else delete accounts[name];
      if (secret !== null) others[name] = secret === "" ? "" : seal(key, `${guri.holderOf(person)}/${name}`, secret);
      guri.sql("UPDATE agents SET subscriptions = ? WHERE name = ?", JSON.stringify(others), person);
      guri.onChange();
    },

    /** The accounts that the bots use, and whether a person has connected each one. */
    accountsFor(person) {
      const opened = guri.unlocked.get(person)?.accounts ?? guri.agent(person).subscriptions;
      return guri.agents().flatMap(({ name, model }) => {
        const { account } = guri.modelOf(name) ?? {};
        return account ? { bot: name, model, title: account.title, command: account.command, connected: Boolean(opened[model]) } : [];
      });
    },

    /** Stops what a person is about to say if a bot needs an account that they have not connected. The `account` of the error is what their screen asks for. */
    needAccounts(person, bots) {
      const account = guri.accountsFor(person).find(({ bot, connected }) => !connected && bots.includes(bot));
      if (account) throw Object.assign(new Fatal(`connect your ${account.title} account first, in the accounts of your settings`), { account });
    },

    /** The account of a person for a model. When the gateway has just opened it waits for them to be connected again. */
    async accountOf(person, model, bot) {
      const isLocked = () => guri.agent(person).subscriptions[model] && !guri.unlocked.has(person);
      for (const end = Date.now() + UNLOCK_MS; isLocked() && Date.now() < end; await Bun.sleep(100)) {
        if (guri.stopped) throw new Error("the gateway is closing");
      }
      if (isLocked()) throw new Fatal(`the gateway opened again, and it can only use the account of ${person} after they log in with their password. ${person}, log in on a screen of guri and write this again`);
      const account = guri.unlocked.get(person)?.accounts[model];
      if (!account) throw new Fatal(`${person}, write to @${bot} again to connect your account`);
      return account;
    },
  };
}
