/** The column of the workspaces, at the far left: a square for each one. With only one there is no column. */
import { CORNER, badge, col, iconButton, part, row, text } from "./elements.js";

export const RAIL = 56;
const TOP = 52; // the buttons of the window are over it
const SHORTCUTS = 9;

/** The first letter of its first two words. */
const lettersOf = (name) => name.split(/[\s.-]+/).filter(Boolean).slice(0, 2).map((word) => [...word][0].toUpperCase()).join("");

const squareOf = ({ name, address }, i, isFront, isNew) => row({ key: `workspace ${address}`, w: 36, h: 36, center: true, radius: CORNER.medium, sinks: true, role: "button", label: name, help: name, ...(i < SHORTCUTS && { helpkeys: `⌘${i + 1}` }), checked: isFront, do: ["workspace", address],
  ...(isFront ? { fill: "accent" } : { fill: "raised", border: "line", hover: "hover" }) }, text(lettersOf(name), { size: 13, weight: 600, color: isFront ? "onaccent" : "text" }), isNew && badge(-2, -2));

/** @param {(workspace: any) => boolean} hasNews */
export const railTree = (list, front, hasNews) => list.length < 2 ? col({}) : col({ key: "workspaces", w: RAIL, tall: true, pt: TOP, gap: 8, middle: true, fill: "back", sides: { right: "line" }, role: "navigation", label: "Workspaces" }, list.map((one, i) => squareOf(one, i, one.address === front, one.address !== front && hasNews(one))), iconButton("plus", "Add a workspace", ["newWorkspace"], { w: 36, h: 36, radius: CORNER.medium }));

/**
 * What a person does with their workspaces in the menu of their name.
 * @param {{ form: any, person: () => string, add: (given: { text: string, person: string, password: string }) => Promise<string | void>, leave: () => (() => void) | false }} options `leave` gives what leaves the one in front, while there is another one
 */
export function createOwn({ form, person, add, leave }) {
  const own = {
    add: () => form.open({ title: "Add a workspace", label: "Add", fields: [
      { name: "text", title: "Address", help: "Like https://guri.example.com, or the link of an invitation", type: "text" },
      { name: "person", title: "Username", help: "Your name there, which can be another one", type: "text", value: person() },
      { name: "password", title: "Password", help: "With an invitation, the new one that you choose", type: "secret" },
    ], save: add }),
    options: () => [{ title: "Add a workspace", image: "plus", run: own.add }, ...(leave() ? [{ title: "Leave this workspace", image: "x", run: () => form.open({ title: "Leave this workspace?", help: "It closes your session there and goes away from the column. Your account stays, so you can add it again.", label: "Leave", danger: true, async save() { setTimeout(leave()); } }) }] : [])],
  };
  return own;
}

/** The window as the screens of a workspace see it: what they show goes beside the column, and it has its shortcuts. */
export function besideRail(window, ticketOf, isSeen, addresses) {
  const keysOf = (keys) => ({ ...keys, ...Object.fromEntries(addresses().slice(0, SHORTCUTS).map((address, i) => [`cmd+${i + 1}`, ["workspace", address]])) });
  return Object.create(window, {
    width: { get: () => window.width - (isSeen() ? RAIL : 0) },
    show: { value: (name, tree) => window.show(name, name === "root" && tree && isSeen() ? row({ key: "beside", wide: true, tall: true, middle: false }, part("workspaces"), col({ grow: 1, basis: 0, tall: true, shrink: true }, tree)) : tree) },
    send: { value: ({ keys, notify, ...line }) => window.send({ ...line, ...(keys && { keys: isSeen() ? keysOf(keys) : keys }), ...(notify && { notify: { ...notify, id: ticketOf(Number(notify.id)) } }) }) },
  });
}
