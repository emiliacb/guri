/**
 * The section of the settings with the computers of the agents. Each host says what it is like, and how loaded its computers are, with
 * `host/<name>/status`: `places`, each with `facts` in words, `to`, the section where it is changed, and `missing`, why it cannot be used,
 * and `loads`, only when it is asked for them, with what loadOf() gives of each one. A load is only asked for while somebody looks at the section.
 * A place can be of one `person`, with its `id`, its `name`, whether it is `away` and since when, `at`, its own `options`, and with `load`, the one of
 * the whole of it. A place is `here` if it is in the computer of the gateway, so the map draws its agents there. The map has all that there is to say
 * of each one.
 */
import { computerKey } from "./hosts.js";
import { loadHere } from "./load.js";
import { stateWord } from "./machines.js";
import { placeTitle, seenBy } from "./rows.js";
import { when } from "./thread.js";
import { askedIn } from "./turns.js";
import { shownName } from "./who.js";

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

export async function overview(guri, who, wanted) {
  const { person } = who;
  const isAdmin = guri.can(who, "admin");
  const isOwner = guri.can(who, "owner");
  const names = new Map(seenBy(guri, person).rows.channel.map(({ id, name }) => [id, name]));
  const machines = guri.machines.filter((one) => guri.hosts.isTheirs(one) ? isAdmin || one.person === person : isOwner); // one of somebody who was removed can still cost money
  const hosts = (isAdmin ? guri.hosts.all() : guri.hosts.of(person)).filter(({ name }) => name === HERE || guri.paths.has(`host/${name}/list`));
  const statuses = await Promise.all(hosts.map(({ name }) => statusOf(guri, name, Boolean(wanted))));
  const channelOf = ({ channel }) => names.has(channel) ? placeTitle(guri, guri.channelPath(channel), person) : "a channel that you are not in";
  const isOther = (one) => Boolean(one.person) && one.person !== person;
  const forWhom = (one) => isOther(one) && `for ${shownName(guri, one.person)}${guri.hosts.isTheirs(one) ? "" : ", who was removed"}`;
  const called = (one) => `${shownName(guri, one.bot)}${names.get(one.channel) === `@${one.bot}` ? `, ${isOther(one) ? `direct messages of ${shownName(guri, one.person)}` : "your direct messages"}` : ` in ${channelOf(one)}`}`;
  const map = { middle: undefined, around: [] };
  const inside = []; // the places that are in the computer of the gateway

  hosts.forEach((host, i) => {
    const { places = [{}], loads = [] } = statuses[i];
    const load = new Map(loads.map((one) => [computerKey(one), one]));
    const all = machines.filter((one) => one.host === host.name);
    const whole = guri.paths.has(`host/${host.name}/turn`);
    const runs = host.name === HERE ? "commands run as who opened guri, only for its owner" : whole && guri.setting("in_machine", "/") === "agent" ? "all of an agent runs in its computer" : "only the commands of an agent run in its computer";
    for (const place of places.filter((one) => isAdmin || !one.person || one.person === person)) {
      const title = place.name ? `${place.name}${place.person === person ? "" : ` of ${shownName(guri, place.person)}`}` : host.title;
      const its = all.filter((one) => !place.id || one.place === place.id);
      const warned = its.filter((one) => one.warning);
      const state = place.away ? `Away since ${when(place.at)}` : place.id ? "Connected" : "Ready";
      const missing = host.missing ?? place.missing ?? (place.error && "Does not answer");
      const facts = [runs, ...(place.facts ?? [])].join(" · ");
      const sleeping = its.filter((one) => one.state === "asleep").length;
      const warnings = [...new Set(warned.map(({ warning }) => warning))].map((warning) => `${warned.filter((one) => one.warning === warning).map(called).join(", ")}: ${warning}`);
      const about = [place.error ?? (missing ? undefined : facts[0].toUpperCase() + facts.slice(1)), ...warnings].filter(Boolean);
      const isTheirs = isOther(place); // how loaded it is is only for its person
      const own = (place.person === person || isOwner ? place.options ?? [] : []).map((one) => ({ ...one, name: `machines.${host.name}.${place.id}.${one.name}` }));
      const id = `${host.name}.${place.id ?? ""}`;
      const helpOf = (one) => [forWhom(one), stateWord(one), (guri.hosts.isTheirs(one) && doing(guri, one)) || (one.state === "on" && stops(one.until))].filter(Boolean).join(" · ");
      const drawn = { name: id, title, state: missing ?? state, sleeping, missing, off: Boolean(missing || place.away),
        load: isTheirs ? [] : metersOf(place.load), about,
        agents: its.map((one) => (one.state === "asleep"
          ? { title: called(one), asleep: true, load: [], help: [forWhom(one), `asleep${one.at ? ` since ${when(one.at)}` : ""}, woken to run something`].filter(Boolean).join(" · ") }
          : { title: called(one), load: isTheirs ? [] : metersOf(load.get(computerKey(one))), help: helpOf(one) })),
        options: [...own, ...(isAdmin && place.to ? [{ name: `machines.to.${id}`, type: "text", title: "Its settings", value: "", to: place.to }] : [])] };
      if (host.name === HERE) map.middle = drawn;
      else (place.here ? inside : map.around).push(drawn);
    }
  });

  // The computer of the gateway is only of the owner, and the others still hang from it.
  const middle = map.middle ?? { name: HERE, title: guri.hosts.titleOf(HERE), state: "", off: false, sleeping: 0, load: [], about: [], agents: [], options: [] };
  for (const one of inside) {
    middle.sleeping += one.sleeping;
    middle.agents.push(...one.agents);
    middle.options.push(...one.options);
    middle.about.push(`${one.title}: ${one.missing ?? one.about.join(" · ")}`);
    if (one.missing) middle.state = [middle.state, `${one.title} cannot be used`].join(" · ");
  }
  map.middle = middle;
  if (isOwner && wanted) middle.load = metersOf(await loadHere());
  for (const box of [middle, ...map.around]) box.state = [box.state, box.sleeping && `${box.sleeping} asleep`].filter(Boolean).join(" · ");

  const on = machines.filter(({ state }) => state === "on").length;
  const limits = isAdmin ? hosts.flatMap(({ name, title }) => {
    const { turns, starts } = guri.hosts.rooms[name] ?? {};
    return [turns && `${title} takes ${turns} at once`, starts !== undefined && `${Math.max(0, starts)} starts left today in ${title} for agents on their own`].filter(Boolean);
  }) : [];

  const alone = hosts.every(({ name }, i) => name === HERE || statuses[i].places?.length === 0); // a computer is still to be added
  const empty = alone ? { help: "The agents run in the gateway computer. A plugin can give each one a computer of its own", to: isAdmin ? "plugins" : undefined } : { help: "An agent gets one with its first command" };
  return [
    machines.length
      ? { help: [`${on} ${on === 1 ? "environment" : "environments"} on`, ...limits].join(" · "), options: [] } // said under the title
      : { options: [{ name: "machines.now", type: "text", title: "No agent has a computer yet", value: "", ...empty }] },
    { options: [{ name: "machines.map", type: "map", title: "Computers", value: "", ...map }] },
  ];
}
