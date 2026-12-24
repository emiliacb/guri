/** What a click does with an option of the settings: it asks for what the option needs, and then for its change. */
import { sureDialog } from "./form.js";
import { openMenu } from "./menu.js";
import { textForm } from "./text.js";

/**
 * @param {object} options
 * @param {any} options.panel what createPanel() gives
 * @param {(text: string) => void} options.say what happened
 */
export function createChanges({ panel, say }) {
  /** @returns {Promise<string | undefined>} what is wrong */
  const send = (option, change, given) => panel.change(change, given).then(() => undefined, ({ message }) => message);

  /** For what has no field to say it next to. */
  async function save(option, change, given) {
    const wrong = await send(option, change, given);
    if (wrong) say(wrong);
  }

  return {
    async switch(option) {
      const label = option.value ? "Turn it off" : "Turn it on";
      if (!option.confirm || await sureDialog({ ...option, label, danger: true })) await save(option, option.change, !option.value);
    },
    pick: (option, { value }) => save(option, option.change, value),
    /** The choices are in a menu, below what opens it. */
    choose: (option, pressed) => new Promise((done) => {
      let picked;
      const inside = option.choices.map(({ title, value }) => ({ title, checked: value === option.value, run: () => { picked = save(option, option.change, value); } }));
      openMenu(option.title, [[{ inside, flat: true }]], pressed, { from: pressed, close: () => setTimeout(() => done(picked)) });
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
