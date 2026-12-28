/** The workspaces of the person, in the menu of their name. */
import { movesIn } from "guri/ui";

const SHORTCUTS = 9;

/**
 * @typedef {{ name: string, address: string, isFront: boolean, isAway: boolean, isOut: boolean, isNew: boolean, named: number }} Workspace `isOut` says that the person has to log in there, and `named` is how many of the new messages name the person
 * @param {{ form: any, person: () => string, workspaces: { list: () => Workspace[], go: (address: string) => void, add: (given: { text: string, person: string, password: string }) => Promise<string | void>, move: (address: string, step: 1 | -1) => void, leave: (address: string) => void } }} options
 */
export function createOwn({ form, person, workspaces }) {
  const add = () => form.open({ title: "Add a workspace", label: "Add", fields: [
    { name: "text", title: "Address", help: "Like https://guri.example.com, or the link of an invitation", type: "text" },
    { name: "person", title: "Username", help: "Your name there, which can be another one", type: "text", value: person() },
    { name: "password", title: "Password", help: "With an invitation, the new one that you choose", type: "secret" },
  ], save: workspaces.add });
  const leave = ({ name, address }) => form.open({ title: `Leave ${name}?`, help: "It closes your session there and goes away from this list. Your account stays, so you can add it again.", label: "Leave", danger: true, async save() { setTimeout(workspaces.leave, 0, address); } });
  const optionsOf = (one, i, list) => [[{ title: "Move", image: "chevrons-up-down", inside: movesIn(list, i, (step) => workspaces.move(one.address, step)) }, { title: "Leave", image: "x", run: () => leave(one) }]];

  return {
    hasNews: () => workspaces.list().some(({ isFront, isNew }) => !isFront && isNew),
    groups() {
      const list = workspaces.list();
      const adding = [{ title: "Add a workspace", image: "plus", run: add }];
      if (!list.some(({ isFront }) => !isFront)) return [adding];
      return [list.map((one, i) => ({ title: one.name, cut: true, checked: one.isFront, quiet: one.isAway || one.isOut, ...(!one.isFront && { news: one.isNew, named: one.named }), key: one.isAway ? "Does not answer" : one.isOut ? "Log in" : i < SHORTCUTS ? `⌘${i + 1}` : "", run: () => workspaces.go(one.address), more: () => optionsOf(one, i, list) })), adding];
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
