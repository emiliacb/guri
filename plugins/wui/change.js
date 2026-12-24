/** What a click does with an option of the settings: it asks for what the option needs, and then for its change. */
import { answerDialog, formDialog, sureDialog } from "./form.js";
import { openMenu } from "./menu.js";
import { textForm } from "./text.js";

/**
 * @param {object} options
 * @param {any} options.panel what createPanel() gives
 * @param {(text: string) => void} options.say what happened
 * @param {(text: string) => Promise<boolean>} options.copy
 */
export function createChanges({ panel, say, copy }) {
  let answered; // what a change gave to copy, until it is shown

  /** @returns {Promise<string | undefined>} what is wrong */
  async function send({ title, type }, change, given) {
    try {
      const { text, copy: shown } = await panel.change(change, given);
      if (shown) answered = () => answerDialog(title, text, shown, copy);
      else if (text && ["action", "secret"].includes(type)) say(text);
    } catch ({ message, account }) {
      if (!account?.locked) return message;
      return await unlock(message) ? send({ title, type }, change, given) : message;
    }
  }

  /** A session that began with another service does not have the key of the accounts, which only the password gives. */
  async function unlock(help) {
    let opened = false;
    await formDialog({ title: "Write your password", help, label: "Go on", fields: [{ name: "password", title: "Your password", type: "secret" }] }, { copy, async save(given) {
      try {
        await panel.change({ path: "PUT /sessions/current/password" }, given);
        opened = true;
      } catch ({ message }) { return message; }
    } });
    return opened;
  }

  /** For what has no field to say it next to. */
  async function save(option, change, given) {
    const wrong = await send(option, change, given);
    if (wrong) say(wrong);
  }

  const other = (option) => formDialog({ title: option.title, label: "Save", fields: [{ name: "other", title: `Write ${option.other}`, type: "write" }] }, { copy, save: ({ other: given }) => send(option, option.change, given) });

  return {
    /** Shows what the last change gave, once what asked for it is closed. */
    async show() {
      const last = answered;
      answered = undefined;
      await last?.();
    },
    async switch(option) {
      const label = option.value ? "Turn it off" : "Turn it on";
      if (!option.confirm || await sureDialog({ ...option, label, danger: true })) await save(option, option.change, !option.value);
    },
    async action(option) {
      if (option.fields?.length) return formDialog(option, { copy, save: (given) => send(option, option.change, given) });
      if (!option.confirm || await sureDialog(option)) await save(option, option.change, {});
    },
    secret: (option) => formDialog({ ...option, label: "Save" }, { copy, save: (given) => send(option, option.change, given) }),
    async remove({ title, type, remove }) {
      if (!remove.confirm || await sureDialog({ title, ...remove, danger: true })) await save({ title, type }, remove.change, {});
    },
    pick: (option, { value }) => save(option, option.change, value),
    other,
    /** The choices are in a menu, below what opens it. */
    choose: (option, pressed) => new Promise((done) => {
      let picked;
      const inside = option.choices.map(({ title, value }) => ({ title, checked: value === option.value, run: () => { picked = save(option, option.change, value); } }));
      const others = option.other ? [[{ title: "Another one…", run: () => { picked = other(option); } }]] : [];
      openMenu(option.title, [[{ inside, flat: true }], ...others], pressed, { from: pressed, close: () => setTimeout(() => done(picked)) });
    }),
    /** A long text is written in its place. */
    write: (option, pressed, node) => new Promise((done) => {
      const form = textForm({ text: option.value ?? "", label: option.title, save: (text) => send(option, option.change, text), close() {
        form.remove();
        node.classList.remove("writing");
        done();
      } });
      node.classList.add("writing");
      node.append(form);
      form.start();
    }),
    /** A short one is always a field, which says what is wrong below its title. */
    async line(option, input, node) {
      const problem = node.querySelector(".problem");
      problem.textContent = await send(option, option.change, input.value) ?? "";
      if (problem.textContent) return input.select();
      input.start = input.value;
      input.dispatchEvent(new Event("input"));
    },
  };
}
