/** Writing by voice: its button beside the one that sends, and the line over the field that says how it goes. The plugin that says `voice` gives the file that listens, and nobody else knows its name. */
import { button, hide, say } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { withHint } from "./tooltip.js";

/**
 * @param {object} options
 * @param {HTMLElement} options.line its first child is what a screen reader says, each time that it changes
 * @param {HTMLElement} options.box of the field
 * @param {any} options.app
 * @param {() => void} options.redraw
 */
export function createVoice({ line, box, app, redraw }) {
  const press = button("voice", "icon-button voice", icon("microphone", { size: 17 }));
  const back = button("back", "button small-button", "Bring back what was heard");
  const hint = withHint(press, "Write by voice");
  const text = line.firstElementChild;
  let file; // the one that was asked for
  let listen; // what it gives, or nothing in a browser that cannot

  line.append(back);
  box.append(hint);
  return {
    /** As createDictation() takes it. */
    listener() {
      const { voice } = app.me();
      if (voice && voice.file !== file) {
        file = voice.file;
        import(file).then((one) => {
          listen = one.listen;
          redraw();
        }).catch((error) => app.failed("the microphone", error));
      }
      return voice && listen && ((heard) => listen({ ...heard, token: app.state.token }));
    },
    /** @param {any} dictation of createNavigation() */
    update(dictation) {
      const isOn = dictation.isOn();
      const { text: now = "", back: undo } = dictation.line() ?? {};
      press.onclick = dictation.toggle;
      back.onclick = undo;
      hide(press, !isOn && !dictation.can());
      hide(back, !undo);
      say(text, now);
      if (!isNew(press, "on", isOn)) return;
      press.ariaPressed = String(isOn);
      hint.payload = { text: isOn ? "Stop listening" : "Write by voice" };
    },
  };
}
