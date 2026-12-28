/** The workspaces of the person, in the menu of their name. */
import { movesIn } from "guri/ui";

const SHORTCUTS = 9;

/**
 * @typedef {{ name: string, address: string, isFront: boolean, isAway: boolean, isNew: boolean, named: number }} Workspace `named` is how many of the new messages name the person
 * @param {{ form: any, person: () => string, workspaces: { list: () => Workspace[], go: (address: string) => void, add: (given: { text: string, person: string, password: string }) => Promise<string | void>, move: (step: 1 | -1) => void, leave: () => void } }} options
 */
export function createOwn({ form, person, workspaces }) {
  const add = () => form.open({ title: "Add a workspace", label: "Add", fields: [
    { name: "text", title: "Address", help: "Like https://guri.example.com, or the link of an invitation", type: "text" },
    { name: "person", title: "Username", help: "Your name there, which can be another one", type: "text", value: person() },
    { name: "password", title: "Password", help: "With an invitation, the new one that you choose", type: "secret" },
  ], save: workspaces.add });
  const leave = () => form.open({ title: "Leave this workspace?", help: "It closes your session there and goes away from this list. Your account stays, so you can add it again.", label: "Leave", danger: true, async save() { setTimeout(workspaces.leave); } });
  const others = () => workspaces.list().filter(({ isFront }) => !isFront);

  return {
    hasNews: () => others().some(({ isNew }) => isNew),
    groups() {
      const list = workspaces.list();
      if (list.length < 2) return [[{ title: "Add a workspace", image: "plus", run: add }]];
      return [
        list.map(({ name, address, isFront, isAway, isNew, named }, i) => ({ title: name, cut: true, checked: isFront, quiet: isAway, ...(!isFront && { news: isNew, named }), key: isAway ? "Does not answer" : i < SHORTCUTS ? `⌘${i + 1}` : "", run: () => workspaces.go(address) })),
        [{ title: "Add a workspace", image: "plus", run: add }, { title: "Move this workspace", image: "chevrons-up-down", inside: movesIn(list, list.findIndex(({ isFront }) => isFront), workspaces.move) }, { title: "Leave this workspace", image: "x", run: leave }],
      ];
    },
  };
}

/** The window as the screens of a workspace see it: it has the shortcuts of all of them, and its notifications say which one they are of. */
export function ofWorkspace(window, ticketOf) {
  const nths = Object.fromEntries(Array.from({ length: SHORTCUTS }, (_, i) => [`cmd+${i + 1}`, ["nth workspace", i]]));
  return Object.create(window, {
    send: { value: ({ keys, notify, ...line }) => window.send({ ...line, ...(keys && { keys: { ...nths, ...keys } }), ...(notify && { notify: { ...notify, id: ticketOf(Number(notify.id)) } }) }) },
  });
}
