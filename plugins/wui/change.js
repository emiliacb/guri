/** What a click does with an option of the settings: it asks for what the option needs, and then for its change. */
import { sureDialog } from "./form.js";

/**
 * @param {object} options
 * @param {any} options.panel what createPanel() gives
 * @param {(text: string) => void} options.say what happened
 */
export function createChanges({ panel, say }) {
  const save = ({ change }, given) => panel.change(change, given).catch(({ message }) => say(message));

  return {
    async switch(option) {
      const label = option.value ? "Turn it off" : "Turn it on";
      if (!option.confirm || await sureDialog({ ...option, label, danger: true })) await save(option, !option.value);
    },
  };
}
