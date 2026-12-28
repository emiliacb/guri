/**
 * The section of the settings with the computers of the agents. Each host says what it is like, and how loaded its computers are, with
 * `host/<name>/status`: `places`, each with `facts` in words, `to`, the section where it is changed, and `missing`, why it cannot be used,
 * and `loads`, only when it is asked for them, with what loadOf() gives of each one. A load is only asked for while somebody looks at the section.
 */
import { stateWord } from "./machines.js";
import { seenBy } from "./rows.js";
import { when } from "./thread.js";
import { askedIn } from "./turns.js";

const STATUS_MS = 4_000;
const HERE = "here";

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
const idOf = (machine) => `${machine.host}/${keyOf(machine)}`; // an agent can have one in two places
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

function stops(until) {
  const minutes = Math.ceil((until - Date.now()) / 60_000);
  return until && minutes > 0 ? `stops in ${minutes} min if idle` : undefined;
}

export async function overview(guri, { person }, wanted) {
  const isOwner = person === guri.owner();
  const names = new Map(seenBy(guri, person).rows.channel.map(({ id, name }) => [id, name]));
  const machines = guri.machines.filter((one) => isOwner || one.person === person);
  const hosts = guri.hosts.of(person).filter(({ name }) => name === HERE || guri.paths.has(`host/${name}/list`));
  const statuses = await Promise.all(hosts.map(({ name }) => statusOf(guri, name, Boolean(wanted))));
  const channelOf = ({ channel }) => names.get(channel) ?? "a channel that you are not in";
  const titleOf = new Map(); // of each place, by the key of its machine

  const groups = hosts.map((host, i) => {
    const { places = [{}], loads = [] } = statuses[i];
    const load = new Map(loads.map((one) => [keyOf(one), one]));
    const all = machines.filter((one) => one.host === host.name);
    const whole = guri.paths.has(`host/${host.name}/turn`);
    const warned = all.filter((one) => one.warning);
    const runs = host.name === HERE ? "commands run as who opened guri, only for its owner" : whole && guri.setting("in_machine", "/") === "agent" ? "all of an agent runs in its computer" : "only the commands of an agent run in its computer";
    return places.map((place) => {
      for (const one of all) titleOf.set(idOf(one), host.title);
      const missing = host.missing ?? place.missing ?? (place.error && "Does not answer");
      const facts = [runs, ...(place.facts ?? [])].join(" · ");
      return { title: host.title, options: [
        { name: `machines.place.${host.name}`, type: "text", title: missing ?? "Ready", help: place.error ?? (missing ? undefined : facts[0].toUpperCase() + facts.slice(1)), value: "", to: isOwner ? place.to : undefined },
        ...[...new Set(warned.map(({ warning }) => warning))].map((warning) => ({ name: `machines.warning.${host.name}`, type: "text", title: `${warned.map((one) => `@${one.bot} in ${channelOf(one)}`).join(", ")}: ${warning}`, value: "" })),
        ...all.filter(({ state }) => state !== "asleep").map((one) => ({
          name: `machines.${host.name}.${keyOf(one)}`, type: "meters", title: `@${one.bot} in ${channelOf(one)}`,
          help: [one.person !== person && `for @${one.person}`, stateWord(one), doing(guri, one) ?? (one.state === "on" && stops(one.until))].filter(Boolean).join(" · "),
          meters: metersOf(load.get(keyOf(one))),
        })),
      ] };
    });
  }).flat();

  const asleep = machines.filter(({ state }) => state === "asleep");
  const on = machines.filter(({ state }) => state === "on").length;
  const limits = isOwner ? hosts.flatMap(({ name, title }) => {
    const { turns, starts } = guri.hosts.rooms[name] ?? {};
    return [turns && `${title} takes ${turns} at once`, starts !== undefined && `${Math.max(0, starts)} starts left today in ${title} for agents on their own`].filter(Boolean);
  }) : [];

  const alone = hosts.every(({ name }) => name === HERE);
  const empty = alone ? { help: "The agents run in the gateway computer. A plugin can give each one a computer of its own", to: isOwner ? "plugins" : undefined } : { help: "An agent gets one with its first command" };
  return [
    { options: [{ name: "machines.now", type: "text", title: machines.length ? `${on} ${on === 1 ? "computer" : "computers"} on` : "No agent has a computer yet", value: "", ...(machines.length ? { help: limits.join(" · ") } : empty) }] },
    ...groups,
    ...(asleep.length ? [{ options: [{ name: "machines.asleep", type: "list", title: "Asleep", value: undefined, items: [{ name: "all", title: `${asleep.length} ${asleep.length === 1 ? "computer" : "computers"}`, help: "they wake up when they have to run something", options: asleep.map((one) => ({
      name: `machines.asleep.${idOf(one)}`, type: "text", title: `@${one.bot} in ${channelOf(one)}`, value: titleOf.get(idOf(one)) ?? "", help: [one.person !== person && `for @${one.person}`, one.at && `since ${when(one.at)}`].filter(Boolean).join(" · "),
    })) }] }] }] : []),
  ];
}
