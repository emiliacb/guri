/** The other guris of the person, in the menu of their name. Each one is its own origin and has its own session, so a page knows of the others only the address, and asks them only for their name, which any page can read. */
import { movesIn, nameFor, ownName, tellApart } from "/ui.js";
import { formDialog, sureDialog } from "./form.js";

const KEPT = "guri workspaces";
const ASK_MS = 5_000;
const COOKIE_S = 400 * 24 * 3600; // the most that a browser keeps one

/** The origin of an address that a browser can open safely, or nothing. */
function originOf(text) {
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  const isHere = url && /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname);
  return url && (url.protocol === "https:" || isHere) ? url.origin : undefined;
}

/** @param {{ app: any, copy: (text: string) => Promise<boolean> }} options */
export function createWorkspaces({ app, copy }) {
  const here = { get name() { return app.name; }, address: location.origin };
  const placeOf = () => `${KEPT} ${app.state.person}`; // another person can use this browser
  /** With the last name that each one said, if it has one. @returns {{ name?: string, address: string }[]} */
  function read() {
    try { return JSON.parse(localStorage.getItem(placeOf()) ?? "[]").filter(({ address }) => originOf(address) === address).map(({ address, name }) => ({ address, name: ownName(name) })); } catch { return []; }
  }
  let next; // where the page goes once its session is closed
  const isHere = ({ address }) => address === here.address;
  /** In the order of the person. This one is always there. */
  const all = () => read().some(isHere) ? read().map((one) => isHere(one) ? here : one) : [here, ...read()];
  /** With the names as they are read. */
  const named = () => tellApart(all().map(({ address, name = nameFor(address) }) => ({ address, name })));
  const name = () => named().find(isHere).name;
  /** Says to the gateway which origins this page can ask for their name, the next time that it is loaded. With strict the cookie would not go when the person comes from another workspace. */
  function allow() {
    const others = all().filter((one) => !isHere(one)).map(({ address }) => address);
    document.cookie = [`guri-workspaces-${location.port}=${others.join("|")}`, "path=/", "samesite=lax", `max-age=${others.length ? COOKIE_S : 0}`, ...(location.protocol === "https:" ? ["secure"] : [])].join("; ");
  }
  function save(list) {
    localStorage.setItem(placeOf(), JSON.stringify(list));
    allow();
  }

  /** Asks another one for its name. One that does not answer keeps the last that it said. */
  async function ask(address) {
    try {
      const response = await fetch(`${address}/name`, { credentials: "omit", signal: AbortSignal.timeout(ASK_MS) });
      if (!response.ok) return;
      const name = ownName((await response.json()).name);
      if (all().some((one) => one.address === address && one.name !== name)) save(all().map((one) => one.address === address ? { address, name } : one)); // it can have been taken out meanwhile
    } catch {}
  }

  const add = () => formDialog({ title: "Add a workspace", label: "Add", fields: [
    { name: "address", title: "Address", help: "Like https://guri.example.com, or the link of an invitation", type: "write" },
  ] }, { copy, async save({ address = "" }) {
    const [link] = address.match(/https?:\/\/\S+#invite=[\w-]+/i) ?? [];
    const origin = originOf(link ?? address.trim());
    if (!origin) return "Write an address with https, like https://guri.example.com";
    if (origin === here.address) return "This is the one that is open";
    save([...all().filter((one) => one.address !== origin), { address: origin }]);
    if (link) location.assign(link);
    else location.reload(); // or it could not ask the new one for its name
  } });

  async function leave() {
    if (!await sureDialog({ title: `Leave ${name()}?`, confirm: "It closes your session here and goes to the next one. Your account stays.", label: "Leave", danger: true })) return;
    next = all().find((one) => !isHere(one)).address;
    await app.quit();
  }

  function move(address, step) {
    const list = all();
    const at = list.findIndex((one) => one.address === address);
    save(list.with(at, list[at + step]).with(at + step, list[at]));
  }

  function optionsOf(address) {
    const list = named();
    return [[
      { title: "Move", image: "chevrons-up-down", inside: movesIn(list, list.findIndex((one) => one.address === address), (step) => move(address, step)) },
      isHere({ address }) ? { title: "Leave", image: "x", run: () => setTimeout(leave) } : { title: "Take out of the list", image: "hide", run: () => save(all().filter((one) => one.address !== address)) },
    ]];
  }

  const asked = app.call("GET /health").then(({ name }) => { app.name = ownName(name); }, () => {});
  return {
    name,
    allow,
    /** Ends when the gateway said its name, for the door: with a session the stream says it. */
    asked,
    /** Goes to another one, if this one was left. */
    goOn() {
      if (next) location.assign(next);
      return Boolean(next);
    },
    /** The groups of the menu of the person. A dialog waits until the menu has given back the keys. */
    options() {
      const list = named();
      const adding = [{ title: "Add a workspace", image: "plus", run: () => setTimeout(add) }];
      if (list.length < 2) return [adding];
      const says = new Map(); // by address, how to change what the menu says
      const change = () => named().forEach(({ address, name }) => says.get(address)?.(name));
      for (const one of list) if (!isHere(one)) void ask(one.address).then(change);
      return [list.map((one) => ({ title: one.name, checked: isHere(one), follow: (say) => says.set(one.address, say), run() { if (!isHere(one)) location.assign(one.address); }, more: () => optionsOf(one.address) })), adding];
    },
  };
}
