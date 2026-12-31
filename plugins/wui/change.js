/** What a click does with an option of the settings: it asks for what the option needs, and then for its change. */
import { element } from "./element.js";
import { answerDialog, formDialog, sureDialog } from "./form.js";
import { imageData } from "./images.js";
import { openMenu } from "./menu.js";
import { createShades } from "./shades.js";
import { combinationOf } from "./shortcuts.js";
import { textForm } from "./text.js";

/**
 * @param {object} options
 * @param {any} options.panel what createPanel() gives
 * @param {(text: string) => void} options.say what happened
 * @param {(text: string) => Promise<boolean>} options.copy
 * @param {any} options.shortcuts what navigation.shortcuts has
 * @param {(colors?: any) => void} options.tries shows the whole page in some colors that are not saved yet, or in the ones of the person
 */
export function createChanges({ panel, say, copy, shortcuts, tries }) {
  let answered; // what a change gave to copy, until it is shown

  /** @returns {Promise<string | undefined>} what is wrong */
  async function send({ title, type }, change, given) {
    try {
      const { text, copy: shown } = await panel.change(change, given);
      if (shown) answered = () => answerDialog(title, text, shown, copy);
      else if (text && ["action", "secret", "keys"].includes(type)) say(text);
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
    return !wrong;
  }

  /** The colors are seen at once, and until they are saved. */
  async function paint(option, given) {
    tries(given);
    if (!await save(option, option.change, given)) tries();
  }

  const shadeFrom = createShades();

  const files = Object.assign(element("input"), { type: "file", accept: "image/*", hidden: true });
  files.addEventListener("change", async () => {
    const [file] = files.files;
    files.value = ""; // the same file again is a change too
    if (file) await save(files.option, files.option.change, await imageData(file));
  });

  return {
    /** What asks for a file, which has to be on the page. */
    files,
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
    async copy(option, pressed) {
      if (!await copy(option.copy)) return;
      pressed.replaceChildren("Copied");
      setTimeout(() => pressed.replaceChildren("Copy"), 2_000);
    },
    async action(option, pressed) {
      if (option.fields?.length) return formDialog(option, { copy, save: (given) => send(option, option.change, given) });
      if (option.confirm && !await sureDialog(option)) return;
      pressed.ariaDisabled = "true"; // some take a while
      await save(option, option.change, {});
      pressed.ariaDisabled = null;
    },
    picture: (option) => Object.assign(files, { option }).click(),
    secret: (option) => formDialog({ ...option, label: "Save" }, { copy, save: (given) => send(option, option.change, given) }),
    async remove({ title, type, remove }) {
      if (!remove.confirm || await sureDialog({ title, ...remove, danger: true })) await save({ title, type }, remove.change, {});
    },
    /** The button waits for a combination, until the keys go to another place. */
    keys: (option, pressed, node) => new Promise((done) => {
      const problem = node.querySelector(".problem");
      const about = element("p", "", "Press the new one. Escape leaves it as it was, and Backspace goes back to the usual one");
      problem.textContent = "";
      problem.before(about);
      pressed.replaceChildren("Press the keys…");
      pressed.classList.add("waits");
      pressed.focus();
      const end = pressed.onblur = () => {
        pressed.onkeydown = pressed.onblur = null;
        pressed.classList.remove("waits");
        pressed.replaceChildren(option.keys);
        about.remove();
        problem.textContent = "";
        done();
      };
      pressed.onkeydown = async (event) => {
        const keys = combinationOf(event);
        event.preventDefault();
        event.stopPropagation();
        if (keys && keys !== "escape") problem.textContent = await send(option, option.change, keys === "backspace" ? "" : shortcuts.kept(keys)) ?? "";
        if (keys === "escape" || (keys && !problem.textContent)) end();
      };
    }),
    pick: (option, { value }) => option.type === "palette" ? paint(option, value) : save(option, option.change, value),
    /** One of the three colors of the page, which is seen in it while it is chosen. */
    async part(option, pressed) {
      const { part, color: before } = pressed;
      const color = await shadeFrom({ color: before, from: pressed, sees: (color) => tries({ [part]: color }) });
      if (color && color !== before) await paint(option, { [part]: color });
      else tries();
    },
    async shade(option, pressed) {
      const color = await shadeFrom({ who: option.who, color: pressed.color, from: pressed });
      if (color && color !== option.value) await save(option, option.change, color);
    },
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
