/**
 * The section of the settings with the computers of the agents. Each host says what it is like, and how loaded its computers are, with
 * `host/<name>/status`: `places`, each with `facts` in words, `to`, the section where it is changed, and `missing`, why it cannot be used,
 * and `loads`, only when it is asked for them, with what loadOf() gives of each one. A load is only asked for while somebody looks at the section.
 * A place can be of one `person`, with its `id`, its `name`, whether it is `away` and since when, `at`, and its own `options`.
 */
import { stateWord } from "./machines.js";
import { seenBy } from "./rows.js";
import { when } from "./thread.js";
import { askedIn } from "./turns.js";

const STATUS_MS = 4_000;
const HERE = "here";
/** How a screen colors each state. The ones that are not here are on their way. */
const TONES = { working: "good", on: "quiet", free: "quiet", asleep: "quiet", away: "quiet", full: "warn", "not ready": "bad", "did not start": "bad" };

async function statusOf(guri, name, load) {
  const path = `host/${name}/status`;
  if (!guri.paths.has(path)) return {};
  try {
    return await Promise.race([guri.call(path, { load }), Bun.sleep(load ? STATUS_MS : 1_000).then(() => { throw new Error("it did not answer"); })]);
  } catch (error) {
    console.error(`${path}: ${error.message}`);
    return { places: [{ error: error.message.split("\n")[0] }] };
  }
}

const keyOf = ({ bot, channel, person }) => `${bot}/${channel}/${person}`;
const idOf = (machine) => `${machine.host}/${machine.place ?? ""}/${keyOf(machine)}`; // an agent can have one in two places
const size = (bytes) => bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${Number((bytes / 1e9).toFixed(1))} GB`;

function metersOf({ cpu, memory, disk } = {}) {
  const of = (title, pair) => pair && { title, value: Math.min(1, pair[0] / pair[1]), text: `${size(pair[0]).replace(size(pair[1]).slice(-3), "")} of ${size(pair[1])}` };
  return [cpu !== undefined && { title: "Processor", value: cpu, text: `${Math.round(cpu * 100)}%` }, of("Memory", memory), of("Disk", disk)].filter(Boolean);
}

/** What the agent of a machine does now for its person, by the name of the tool only. */
function doing(guri, { bot, channel, person }) {
  const turn = guri.turns.get(`${bot} ${channel}`);
  const asked = turn && askedIn(turn.work.rows);
  if (!asked || (asked.starter ?? asked.author) !== person) return undefined;
  return turn.work.open ? `running ${turn.work.open.call.name}` : "working";
}

const rankOf = (guri, one) => doing(guri, one) ? 0 : one.state === "asleep" ? 2 : 1;

function stops(until) {
  const minutes = Math.ceil((until - Date.now()) / 60_000);
  return until && minutes > 0 ? `stops in ${minutes} min if idle` : undefined;
}

export async function overview(guri, { person }, wanted) {
  const isOwner = person === guri.owner();
  const names = new Map(seenBy(guri, person).rows.channel.map(({ id, name }) => [id, name]));
  const machines = guri.machines.filter((one) => isOwner || one.person === person);
  const hosts = (isOwner ? guri.hosts.all() : guri.hosts.of(person)).filter(({ name }) => name === HERE || guri.paths.has(`host/${name}/list`));
  const statuses = await Promise.all(hosts.map(({ name }) => statusOf(guri, name, Boolean(wanted))));
  const channelOf = ({ channel }) => names.get(channel) ?? "a channel that you are not in";
  const isOther = (one) => Boolean(one.person) && one.person !== person;
  const called = (one) => channelOf(one) === `@${one.bot}` ? `@${one.bot}, ${isOther(one) ? `direct messages of @${one.person}` : "your direct messages"}` : `@${one.bot} in ${channelOf(one)}`;
  const taken = new Set();

  const pieceOf = (one, load) => {
    const does = doing(guri, one);
    const state = does ? "working" : one.state === "failed" ? "did not start" : one.state;
    const since = one.state === "asleep" && one.at ? `since ${when(one.at)}` : undefined;
    const help = [isOther(one) && `for @${one.person}`, since ?? stateWord(one), does ?? (one.state === "on" && stops(one.until))].filter(Boolean).join(" · ");
    const name = `machines.${idOf(one)}`;
    const facts = one.state === "asleep"
      ? { name: `${name}.facts`, type: "text", title: "Asleep", help: [help, "It wakes with the next message"].join(" · "), value: "" }
      : { name: `${name}.facts`, type: "meters", title: called(one), help, meters: metersOf(load) };
    return { name, title: called(one), state, tone: TONES[state] ?? "warn", help: does ?? "", options: [facts] };
  };
  const piecesOf = (its, loads) => its.toSorted((a, b) => rankOf(guri, a) - rankOf(guri, b)).map((one) => pieceOf(one, loads?.get(keyOf(one))));

  const computers = hosts.flatMap((host, i) => {
    const { places = [{}], loads = [] } = statuses[i];
    const load = new Map(loads.map((one) => [keyOf(one), one]));
    const all = machines.filter((one) => one.host === host.name);
    const whole = guri.paths.has(`host/${host.name}/turn`);
    const runs = host.name === HERE ? "commands run as who opened guri, only for its owner" : whole && guri.setting("in_machine", "/") === "agent" ? "all of an agent runs in its computer" : "only the commands of an agent run in its computer";
    const { turns } = (isOwner && guri.hosts.rooms[host.name]) || {};
    const isFull = turns !== undefined && all.filter(({ state }) => ["on", "starting", "waking"].includes(state)).length >= turns;
    return places.filter((place) => isOwner || !place.person || place.person === person).map((place) => {
      const its = all.filter((one) => !place.id || one.place === place.id);
      for (const one of its) taken.add(one);
      const said = place.away ? `Away since ${when(place.at)}` : place.id ? "Connected" : "Ready";
      const missing = host.missing ?? place.missing ?? (place.error && "Does not answer");
      const state = missing ? "not ready" : place.away ? "away" : isFull ? "full" : "free";
      const facts = [runs, ...(place.facts ?? [])].join(" · ");
      const id = `${host.name}.${place.id ?? ""}`;
      return {
        name: `machines.place.${id}`, title: place.name ? `${place.name}${place.person === person ? "" : ` of @${place.person}`}` : host.title, state, tone: TONES[state], help: missing ?? "",
        options: [
          { name: `machines.facts.${id}`, type: "text", title: missing ?? said, help: place.error ?? (missing ? undefined : facts[0].toUpperCase() + facts.slice(1)), value: "", to: isOwner ? place.to : undefined },
          ...(place.options ?? []).map((one) => ({ ...one, name: `machines.${id}.${one.name}` })),
        ],
        items: piecesOf(its, load),
      };
    });
  });
  const others = machines.filter((one) => !taken.has(one));
  if (others.length) computers.push({ name: "machines.elsewhere", title: "Elsewhere", state: "away", tone: TONES.away, help: "", options: [], items: piecesOf(others) });

  const on = machines.filter(({ state }) => state === "on").length;
  const limits = isOwner ? hosts.flatMap(({ name, title }) => {
    const { turns, starts } = guri.hosts.rooms[name] ?? {};
    return [turns && `${title} takes ${turns} at once`, starts !== undefined && `${Math.max(0, starts)} starts left today in ${title} for agents on their own`].filter(Boolean);
  }) : [];

  const alone = hosts.every(({ name }, i) => name === HERE || statuses[i].places?.length === 0); // a computer is still to be added
  const empty = alone ? { help: "The agents run in the gateway computer. A plugin can give each one a computer of its own", to: isOwner ? "plugins" : undefined } : { help: "An agent gets one with its first command" };
  const summary = machines.length ? `${on} ${on === 1 ? "environment" : "environments"} on` : "No agent has a computer yet";
  const gateway = { name: "machines.gateway", title: "Gateway", help: summary, options: [{ name: "machines.now", type: "text", title: summary, value: "", ...(machines.length ? { help: limits.join(" · ") } : empty) }], items: computers };
  return [{ options: [{ name: "machines.map", type: "map", title: "Computers", items: [gateway] }] }];
}
