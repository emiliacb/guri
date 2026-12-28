/** What a plugin declares that it needs, in "about.options" and in the "key" of its paths: the same page for all of them, also while the plugin is off. */
import { needsKey, ownOf, pluginsOf, setOwnField } from "./config.js";
import { Fatal } from "./db.js";
import { change, secret, write } from "./setting.js";

const keysIn = (guri, name) => [...new Map(guri.plugins.paths().flatMap(({ plugin, key }) => plugin === name && key ? [[key.name, key]] : [])).values()];

const find = (list, name, what) => {
  const found = list.find((one) => one.name === name);
  if (!found) throw new Fatal(`there is no ${what} called ${name}`, 404);
  return found;
};

const titleOf = (key) => key.title.split(",")[0];

/** The titles of the keys that a plugin asks for and are not there. */
export async function missingKeys(guri, name) {
  const asked = guri.plugins.paths().filter((path) => path.plugin === name && needsKey(path, guri.config));
  const keys = [...new Map(asked.map(({ key }) => [key.name, key])).values()];
  const there = await Promise.all(keys.map((key) => guri.hasKey(key)));
  return keys.filter((_, i) => !there[i]).map(titleOf);
}

/** The options of the page of a plugin that are not said by its own code. */
export async function declaredGroups(guri, name) {
  const { options = [], needs = [] } = guri.plugins.about(name);
  const own = ownOf(name, guri.config) ?? {};
  const fields = options.map((one) => write(`config.${name}.${one.name}`, one.title, needs.includes(one.name) ? one.help ?? "Needed to turn it on" : one.help, {
    kind: "line", value: [own[one.name] ?? ""].flat().join(", "), change: change("PATCH /plugins/:name/config", { name, field: one.name }, "value"),
  }));
  const keys = await Promise.all(keysIn(guri, name).map(async (key) => {
    const has = await guri.hasKey(key);
    const title = titleOf(key).replace(/^./, (first) => first.toUpperCase());
    return secret(`key.${name}.${key.name}`, title, "Kept in the keychain of this computer", {
      value: has, change: change("PUT /plugins/:name/keys/:key", { name, key: key.name }),
      fields: [{ name: "secret", title, help: `Get it at ${key.url}`, type: "secret" }],
      remove: has ? { label: "Forget it", change: change("DELETE /plugins/:name/keys/:key", { name, key: key.name }) } : undefined,
    });
  }));
  return [{ options: [...fields, ...keys] }];
}

export const pluginSettingsPaths = (guri) => ({
  "PATCH /plugins/:name/config": {
    by: "owner", params: ["name", "field", "value?"], help: "write an option that a plugin needs. Empty takes it away",
    run({ name, field, value = "" }) {
      const plugin = find(pluginsOf(guri), name, "plugin");
      find(guri.plugins.about(name).options ?? [], field, "option");
      setOwnField(guri, plugin, field, String(value).trim());
      return { text: "Saved. It is used when the gateway opens again." };
    },
  },
  "PUT /plugins/:name/keys/:key": {
    by: "owner", params: ["name", "key", "secret"], help: "keep the key that a plugin asks for in the keychain",
    async run({ name, key, secret: written }) {
      const wanted = find(keysIn(guri, name), key, "key");
      const value = String(written).replace(/^\s+|\s+$/g, "");
      if (!value) throw new Fatal("write the key", 400);
      if (!await guri.setKey(wanted, value)) throw new Fatal(`there is no keychain on this computer: open the gateway with it in ${wanted.env}`, 409);
      return { text: "Saved. It is used when the gateway opens again." };
    },
  },
  "DELETE /plugins/:name/keys/:key": {
    by: "owner", params: ["name", "key"], help: "forget the key of a plugin",
    async run({ name, key }) {
      const wanted = find(keysIn(guri, name), key, "key");
      await guri.setKey(wanted, "");
      return { text: wanted.env && process.env[wanted.env] ? `Forgotten, but ${wanted.env} still gives it.` : "Forgotten." };
    },
  },
});
