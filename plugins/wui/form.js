/** The dialogs of the settings: what an option asks for before its change. */
import { questionDialog } from "./dialog.js";

/** Asks before a change. @returns {Promise<boolean>} */
export const sureDialog = ({ title, confirm, label, danger }) => new Promise((done) => {
  const dialog = questionDialog([{ title: label, help: title, about: confirm, danger }, { title: "Cancel" }], (no) => {
    dialog.api.close();
    done(!no);
  });
});
