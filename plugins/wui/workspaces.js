/** The other guris of the person, as links at the far left. Each one is its own origin and has its own session, so a page knows of the others only the name and the address, and never asks them for anything. */
import { formDialog } from "./form.js";
import { element } from "./element.js";
import { keep } from "./keep.js";
import { phone } from "./phone.js";

const KEPT = "guri workspaces";

/** @returns {{ name: string, address: string }[]} */
function read() {
  try { return JSON.parse(localStorage.getItem(KEPT) ?? "[]").filter(({ address }) => originOf(address) === address); } catch { return []; }
}

/** The origin of an address that a browser can open safely, or nothing. */
function originOf(text) {
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  const isHere = url && /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname);
  return url && (url.protocol === "https:" || isHere) ? url.origin : undefined;
}

/** The first letter of its first two words. */
const lettersOf = (name) => name.split(/[\s.-]+/).filter(Boolean).slice(0, 2).map((word) => [...word][0].toUpperCase()).join("");

/** @param {{ call: Function, copy: (text: string) => Promise<boolean> }} options */
export function createWorkspaces({ call, copy }) {
  const node = document.getElementById("workspaces");
  const list = element("div", "squares");
  const plus = Object.assign(element("button", "square add", "+"), { type: "button", title: "Add a workspace" });
  let mine = location.host;
  /** This one first, and the others in the order in which they were added. */
  const all = () => [{ name: mine, address: location.origin }, ...read().filter(({ address }) => address !== location.origin)];

  function draw() {
    node.hidden = all().length < 2;
    document.documentElement.toggleAttribute("data-workspaces", !node.hidden);
    keep(list, all(), {
      key: ({ address }) => address,
      make: ({ address }) => Object.assign(element("a", "square"), { href: address, rel: "noreferrer" }),
      update(square, { name, address }) {
        square.textContent = lettersOf(name);
        square.title = name;
        square.setAttribute("aria-label", name);
        if (address === location.origin) square.setAttribute("aria-current", "page");
      },
    });
  }

  function add() {
    formDialog({ title: "Add a workspace", label: "Add", fields: [
      { name: "address", title: "Address", help: "Like https://guri.example.com, or the link of an invitation", type: "write" },
      { name: "name", title: "Name", help: "Without one it is its address", type: "write", optional: true },
    ] }, { copy, async save({ address = "", name }) {
      const [link] = address.match(/https?:\/\/\S+#invite=[\w-]+/i) ?? [];
      const origin = originOf(link ?? address.trim());
      if (!origin) return "Write an address with https, like https://guri.example.com";
      if (origin === location.origin) return "This is the one that is open";
      localStorage.setItem(KEPT, JSON.stringify([...read().filter((one) => one.address !== origin), { name: name?.trim() || new URL(origin).host, address: origin }]));
      draw();
      if (link) location.assign(link);
    } });
  }

  plus.onclick = add;
  node.replaceChildren(list, plus);
  call("GET /health").then(({ name }) => {
    if (name) mine = name;
    draw();
  }, () => {});
  addEventListener("storage", ({ key }) => { if (key === KEPT) draw(); });
  draw();
  const items = () => all().length < 2 ? [] : all().map(({ name, address }) => ({ title: name, checked: address === location.origin, run() { if (address !== location.origin) location.assign(address); } }));
  /** The groups of the menu of the person: the workspaces where there is no room for the column, and to add one. That waits until the menu has given back the keys. */
  return { options: () => [...(phone.matches && items().length ? [items()] : []), [{ title: "Add a workspace", image: "plus", run: () => setTimeout(add) }]] };
}
