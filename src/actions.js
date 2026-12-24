/**
 * What a person can ask with a /command and a bot can use as a tool. guri.js runs them, and each one checks what who asks can do.
 */
import { userInfo } from "node:os";
import { join } from "node:path";
import { FIELDS } from "./db.js";
import { bash } from "./gateway.js";
import { askedIn, cut, label } from "./guri.js";

const COMPACT = `Resumí esta conversación. El resumen va a reemplazar los mensajes anteriores, así que incluí lo que haga falta para seguir: decisiones, datos, pendientes, nombres de archivos, y quién dijo qué, dónde y cuándo si importa. Si ya hay un resumen anterior, incorporalo. Respondé solo con el resumen, sin usar herramientas.`;

/** @typedef {import("./guri.js").Action} Action */

/** @returns {Action} */
const action = (name, by, help, params, run) => ({ name, by, help, params, run });

/** What can follow the name in /status. */
const CHANGES = {
  pin: () => ({ pinned: true }), unpin: () => ({ pinned: false }), collapse: () => ({ collapsed: true }), expand: () => ({ collapsed: false }),
  key: (key) => ({ key }), rename: (rename) => ({ rename }), delete: () => ({ remove: true }),
};

/**
 * @param {import("./guri.js").Guri} guri
 * @returns {Action[]}
 */
export function createActions(guri) {
  const checkScreen = (work) => { if (!guri.screensOf(work).length) throw new Error("they are not looking at this channel"); };

  /** The channel that a bot named, or the one where it answers. It has to be one that it can use there. */
  const choose = (named, channel, bot) => {
    const here = guri.channelPath(channel);
    const path = named.replace(/^#/, "") || here;
    if (!guri.visible(bot, here).includes(path)) throw new Error(`acá no podés usar ${path}`);
    return guri.channelId(path);
  };
  const show = (channel, person) => {
    const row = guri.channelsOf(person).find(({ id }) => id === channel);
    return FIELDS.map((field) => `${field}: ${row[field] ?? "-"}`).join("\n");
  };
  const listStatuses = () => guri.statuses().map(({ name, key, pinned, collapsed }) => [name, key && `key ${key}`, pinned && "pinned", collapsed && "collapsed"].filter(Boolean).join(", ")).join("\n") || "There are no statuses. Create one with /status name";

  /** A target as the person names it, so @guri/trip is the same for both. It has to be one that the bot can use from here. */
  const reach = (target, { channel, rows }, bot) => {
    const here = guri.channelPath(channel);
    const path = target ? guri.pathOf(target, askedIn(rows).author) : here;
    if (!`${path}/`.startsWith(`${here}/`) && !guri.visible(bot, here).includes(path)) throw new Error(`acá no podés usar ${path}`);
    return path;
  };
  const existing = (target, work, bot) => guri.enter(reach(target, work, bot), askedIn(work.rows).author);

  /** What `call` can do, by the same paths as the screens. */
  const PATHS = {
    "message/send": {
      help: "{channel, text}: escribe en otro canal. En una charla privada (también sus subcanales) el bot de ahí, aunque seas vos, lo toma como tarea y contesta ahí; en los demás, solo si lo nombrás con @. Para ver la respuesta usá read.",
      run: ({ channel, text }, work, bot) => {
        const path = reach(channel, work, bot);
        const id = existing(channel, work, bot);
        const { author, person } = askedIn(work.rows);
        if (!String(text ?? "").trim()) throw new Error("text is missing");
        if (id === work.channel) throw new Error("para este canal respondé normalmente");
        if (!person && author === bot) throw new Error("una tarea no puede mandar otra");
        guri.dispatch({ channel: id, author: bot, content: { text: String(text), sent: true } });
        guri.pump();
        return `Sent to ${path}.`;
      },
    },
    "channel/create": {
      help: "{target, move?}: crea un canal como terminal/viaje o @guri/viaje, a tu nombre. Con move true lleva la pantalla de la persona.",
      run: ({ target, move }, work, bot) => {
        const { author } = askedIn(work.rows);
        if (move) checkScreen(work);
        const id = guri.create(target, author, bot);
        return { text: `Created ${guri.channelPath(id)}.`, join: move ? id : undefined };
      },
    },
    "channel/join": {
      help: "{target}: mete a la persona en un canal y lleva su pantalla.",
      run: ({ target }, work) => {
        checkScreen(work);
        const id = guri.join(target, askedIn(work.rows).author);
        return { text: `Moving to ${guri.channelPath(id)}.`, join: id };
      },
    },
    "channel/edit": {
      help: `{target?, ${FIELDS.join(", ")}}: cambia lo que mandes del canal; "" lo borra. deadline va como 2027-01-31 o 2027-01-31 18:00.`,
      run: ({ target, ...changes }, work, bot) => {
        const id = existing(target, work, bot);
        const { author } = askedIn(work.rows);
        guri.editChannel(id, Object.fromEntries(FIELDS.filter((field) => changes[field] !== undefined).map((field) => [field, changes[field]])), author);
        return show(id, author);
      },
    },
    "channel/list": {
      help: "{}: los canales con lo que tienen, y los estados.",
      run: (_, { channel, rows }, bot) => JSON.stringify({ statuses: listStatuses(), channels: guri.channelsOf(askedIn(rows).author).filter(({ path }) => guri.visible(bot, guri.channelPath(channel)).includes(path)) }),
    },
    "channel/rename": {
      help: "{target?, name}: cambia el último nombre de un canal. Usalo siempre para esto, nunca SQL.",
      run: ({ target, name }, work, bot) => `Ahora es ${guri.channelPath(guri.rename(existing(target, work, bot), String(name)))}.`,
    },
    "status/edit": {
      help: "{name, pinned?, collapsed?, key?, rename?, remove?}: crea o cambia un estado.",
      run: ({ name, ...changes }) => {
        if (!name) throw new Error("name is missing");
        guri.editStatus(name, changes);
        return listStatuses();
      },
    },
  };

  return [
    action("help", "both", "this list", [], () => {
      const commands = guri.usable("person").map(({ name, params, help }) => `/${[name, ...params].join(" ")}  ${help}`);
      return ["@name  go to your private conversation with that agent", "#channel  go to a channel you are in", "/join channel  get into a channel", "/create channel  create a channel, or one inside another like terminal/trip or @guri/trip", ...commands, "/quit  exit"].join("\n");
    }),

    action("agent", "both", "create a bot, or a person if there is no model", ["name", "model?"], ({ name, model }) => {
      if (guri.agent(name)) throw new Error("that name already exists");
      guri.saveAgent({ name, model: model || null, password: null });
      return `Created ${name}. Write @${name} alone to talk to it in private${model ? ", or add it to the bots of a channel in config.json" : ""}.`;
    }),

    action("clear", "both", "make the bot forget a private conversation, without deleting anything", [], (_, { channel }, bot) => {
      if (!guri.pair(guri.channelPath(channel))) return `In a channel ${bot} only gets the messages that name it, so it has nothing to forget.`;
      return { text: `${bot} starts fresh. The messages are still saved.`, start: "" };
    }),

    action("compact", "both", "make the bot summarize a private conversation and continue from there, without deleting anything", [], async (_, { channel, rows }, bot) => {
      if (!guri.states.get(bot).places[channel]?.past.length) return "There is nothing to compact.";
      const { stop, text } = await guri.ask(bot, channel, [{ ...rows.findLast((row) => row.asks), content: { text: COMPACT } }]);

      if (stop !== "end_turn" || !text) throw new Error(`${bot} did not finish the summary (${stop}). Nothing changed`);
      return { text: `Done. From now on ${bot} sees this summary instead of the earlier messages, which are still saved:\n\n${text}`, start: text };
    }),

    action("model", "both", `see or change the model of the bot: ${guri.models.map(({ name }) => name).join(", ")}`, ["model?"], ({ model }, _, bot) => {
      if (model) guri.saveAgent({ ...guri.agent(bot), model });
      return `Model: ${guri.agent(bot).model}`;
    }),

    action("color", "both", "choose the color of your own name, like orange or #ff8800", ["color"], ({ color }, { type, rows }, bot) => {
      const name = type === "command" ? askedIn(rows).author : bot;
      const hex = Bun.color(color, "hex");

      if (!hex) throw new Error(`I do not know the color "${color}". Write it in English or as #rrggbb`);
      guri.sql("UPDATE agents SET color = ? WHERE name = ?", hex, name);
      return `${name} is now ${hex}.`;
    }),

    action("config", "both", "see the settings, the channels, the agents and where everything is; edit config.json to change them", [], (_, { channel }, bot) => {
      const visible = guri.visible(bot, guri.channelPath(channel));
      const channels = Object.entries(guri.config.channels).filter(([path]) => path === "/" || visible.includes(path));
      return [
        JSON.stringify({ ...guri.config, channels: Object.fromEntries(channels) }, null, 2),
        `channels: ${visible.join(", ")}`,
        `agents: ${guri.agents().map(({ name, model }) => `${name} (${model ?? "person"})`).join(", ")}`,
        `code: ${guri.plugins.packed ? process.execPath : import.meta.dir}, data: ${guri.dir}, plugins: ${guri.plugins.names().map(guri.plugins.folderOf, guri.plugins).join(", ")}`,
        `API keys: ${Object.entries(guri.keys).map(([plugin, key]) => `${plugin} ${key ? "saved" : "missing"}`).join(", ")}`,
        `commands: as ${userInfo().username}, in ${join(guri.dir, "workspace")}`,
      ].join("\n");
    }),


    action("quit", "model", "close the screen of the person. The bots keep working", [], (_, work) => {
      checkScreen(work);
      return { text: "Closing the screen.", quit: true };
    }),

    action("call", "model", `Usa la app por sus paths, con input como JSON. Actuás vos, no la persona. ${Object.entries(PATHS).map(([path, { help }]) => `${path} ${help}`).join(" ")}`, ["path", "input?"], ({ path, input }, work, bot) => {
      if (!Object.hasOwn(PATHS, path)) throw new Error(`path can be ${Object.keys(PATHS).join(", ")}`);
      return PATHS[path].run(JSON.parse(input || "{}"), work, bot);
    }),

    action("recall", "model", "Busca por palabras en los mensajes viejos que se pueden usar acá, también los de antes de un resumen.", ["palabras"], ({ palabras }, { channel, rows }, bot) => {
      const visible = guri.visible(bot, guri.channelPath(channel));
      const words = palabras.toLowerCase().split(/\s+/).filter(Boolean);
      const found = guri.find("m.id < ? AND m.content ->> '$.text' <> ''", rows[0].id)
        .filter((row) => visible.includes(row.path))
        .filter((row) => words.some((word) => row.content.text.toLowerCase().includes(word)));

      return found.slice(-20).map((row) => cut(label(row), 500)).join("\n") || "Nada.";
    }),

    action("read", "model", "Lee los últimos mensajes de un canal, como terminal/viaje, o del canal donde estás si no decís cuál.", ["canal?"], ({ canal }, { channel, rows }, bot) => guri.recent(choose(canal, channel, bot), rows[0].id) || "Nada."),

    action("bash", "model", `Corre un comando de bash en la máquina y devuelve su salida. Cada llamada empieza de cero en la misma carpeta: un cd no dura hasta la próxima. Se corta a los segundos que diga bash_seconds en la configuración; lo que tenga que seguir corriendo va en segundo plano, con la salida a un archivo.`, ["comando"], ({ comando }, { channel }) =>
      bash(comando, join(guri.dir, "workspace"), guri.setting("bash_seconds", guri.channelPath(channel)), guri.setting("bash_chars", guri.channelPath(channel)), guri.plugins.secrets())),

    action("channel", "person", `see what this channel has, or change it: ${FIELDS.join(", ")}. Without a value it is removed. In a private conversation the status is the one of the agent`, ["field?", "value?"], ({ field, value }, { channel, rows }) => {
      const { author } = askedIn(rows);
      if (field && !FIELDS.includes(field)) throw new Error(`it can be ${FIELDS.join(", ")}`);
      if (field) guri.editChannel(channel, { [field]: value }, author);
      return show(channel, author);
    }),
    action("rename", "person", "change the name of this channel, like /rename trip. What is inside goes with it", ["name"], ({ name }, { channel }) => `This is ${guri.channelPath(guri.rename(channel, name))} now.`),
    action("status", "person", `see the statuses for the channels and the agents, create one, or change it: ${Object.keys(CHANGES).join(", ")}, like /status doing key d`, ["name?", "change?"], ({ name, change }) => {
      const [what, ...rest] = change.split(/\s+/);
      if (change && !Object.hasOwn(CHANGES, what)) throw new Error(`it can be ${Object.keys(CHANGES).join(", ")}`);
      if (name) guri.editStatus(name, change ? CHANGES[what](rest.join(" ")) : {});
      return listStatuses();
    }),
  ];
}
