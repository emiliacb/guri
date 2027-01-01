/** The microphone, which is of the program that draws, and what listens to it, which is of a plugin. */
import { dirname, join } from "node:path";

/**
 * Only a plugin that comes with the guri of this computer listens, with the file that it says in `listens`. The one that a gateway names is never run: here it would have all that the person has.
 * @param {{ window: any, plugins: any }} options
 */
export async function createMicrophone({ window, plugins }) {
  const { plugin, listens } = plugins?.paths().find((one) => one.listens && plugins.comesWithGuri(one.plugin)) ?? {};
  const { listen } = listens ? await import(join(plugins.folderOf(plugin), listens)) : {};
  let now; // who hears it

  function close() {
    if (!now) return;
    window.send({ hear: false });
    now.fails(new Error("The microphone was closed")); // if it was still opening
    now = undefined;
  }

  /** Each tenth of a second goes to `sound`, and `ended` gets what to do if the microphone is taken away. @returns {Promise<() => void>} what closes it, once it is open */
  const open = ({ sound, ended }) => new Promise((opened, fails) => {
    now = { sound, ended, opened, fails, isOpen: false };
    window.send({ hear: true });
  });

  return {
    close,
    /** As createDictation() takes it. */
    listenerOf: (app) => listen && ((heard) => listen({ ...heard, microphone: open, ask: app.ask, folder: join(dirname(plugins.own), plugin), languages: window.languages })),
    /** @returns {boolean} whether what the program said is of it */
    hear({ hears, heard, deaf }) {
      if (hears && now) {
        now.isOpen = true;
        now.opened(close);
      } else if (heard) now?.sound(new Float32Array(Uint8Array.fromBase64(heard).buffer));
      else if (deaf && now) {
        const { isOpen, ended, fails } = now;
        now = undefined;
        (isOpen ? ended : fails)(new Error(deaf));
      }
      return Boolean(hears || heard || deaf);
    },
  };
}
