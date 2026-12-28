/** The other guris of the person, in the menu of their name. Each one is its own origin and has its own session, so a page knows of the others only the address, and never asks them for anything: each one says its name in its own page. */
import { movesIn, nameFor, ownName, tellApart } from "/ui.js";
import { formDialog, sureDialog } from "./form.js";

const KEPT = "guri workspaces";

/** The origin of an address that a browser can open safely, or nothing. */
function originOf(text) {
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  const isHere = url && /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname);
  return url && (url.protocol === "https:" || isHere) ? url.origin : undefined;
}

/** @param {{ app: any, copy: (text: string) => Promise<boolean> }} options */
export function createWorkspaces({ app, copy }) {
  const here = { get name() { return app.name ?? nameFor(location.origin); }, address: location.origin };
  const placeOf = () => `${KEPT} ${app.state.person}`; // another person can use this browser
  /** @returns {{ name: string, address: string }[]} */
  function read() {
    try { return JSON.parse(localStorage.getItem(placeOf()) ?? "[]").filter(({ address }) => originOf(address) === address).map(({ address }) => ({ name: nameFor(address), address })); } catch { return []; }
  }
  let next; // where the page goes once its session is closed
  const isHere = ({ address }) => address === here.address;
  /** In the order of the person. This one is always there. */
  const all = () => read().some(isHere) ? read().map((one) => isHere(one) ? here : one) : [here, ...read()];
  const name = () => tellApart(all()).find(isHere).name;
  const save = (list) => localStorage.setItem(placeOf(), JSON.stringify(list.map(({ address }) => ({ address }))));

  const add = () => formDialog({ title: "Add a workspace", label: "Add", fields: [
    { name: "address", title: "Address", help: "Like https://guri.example.com, or the link of an invitation", type: "write" },
  ] }, { copy, async save({ address = "" }) {
    const [link] = address.match(/https?:\/\/\S+#invite=[\w-]+/i) ?? [];
    const origin = originOf(link ?? address.trim());
    if (!origin) return "Write an address with https, like https://guri.example.com";
    if (origin === here.address) return "This is the one that is open";
    save([...all().filter((one) => one.address !== origin), { address: origin }]);
    if (link) location.assign(link);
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

  const optionsOf = (one, i, list) => [[
    { title: "Move", image: "chevrons-up-down", inside: movesIn(list, i, (step) => move(one.address, step)) },
    isHere(one) ? { title: "Leave", image: "x", run: () => setTimeout(leave) } : { title: "Take out of the list", image: "hide", run: () => save(all().filter(({ address }) => address !== one.address)) },
  ]];

  const asked = app.call("GET /health").then(({ name }) => { app.name = ownName(name); }, () => {});
  return {
    name,
    /** Ends when the gateway said its name, for the door: with a session the stream says it. */
    asked,
    /** Goes to another one, if this one was left. */
    goOn() {
      if (next) location.assign(next);
      return Boolean(next);
    },
    /** The groups of the menu of the person. A dialog waits until the menu has given back the keys. */
    options() {
      const list = tellApart(all());
      const adding = [{ title: "Add a workspace", image: "plus", run: () => setTimeout(add) }];
      if (list.length < 2) return [adding];
      return [list.map((one, i) => ({ title: one.name, checked: isHere(one), run() { if (!isHere(one)) location.assign(one.address); }, more: () => optionsOf(one, i, list) })), adding];
    },
  };
}
